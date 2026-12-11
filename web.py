import base64
import os
import re
import shutil
import tempfile
import time
import uuid
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Lock

import cv2
import imageio_ffmpeg
import numpy as np
from flask import Flask, jsonify, request, send_file
from PIL import Image, ImageOps, UnidentifiedImageError
from ultralytics import YOLO

# ---------------- Settings ----------------
WEIGHTS = Path(__file__).resolve().parent / "best.pt"
CONF = 0.15         # lower = more detections, higher = only very confident ones
IMGSZ = 640
PHOTO_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
VIDEO_EXTENSIONS = {".mp4", ".mov", ".avi", ".webm", ".mkv"}
MAX_PHOTO_MB = 10
MAX_PHOTOS = 10
MAX_TOTAL_PHOTO_MB = 60
MAX_VIDEO_MB = 100
MAX_SECONDS = 60        # longest video accepted
DETECT_FPS = 5          # frames analyzed per second of video (higher = smoother but slower)
MAX_PENDING = 3         # videos waiting or processing at once
KEEP_SECONDS = 3600     # how long results stay available

# Which websites may call this API from a browser. "*" = any site.
# Once your frontend is published, set CORS_ORIGINS on Render to its address.
CORS_ORIGINS = os.environ.get("CORS_ORIGINS", "*")

# Keys must match the model's class names exactly (including the "Teraffic Barrel" spelling).
CLASS_INFO = {
    "Bike": ("Bike", "A bicycle or similar two-wheeled pedal vehicle."),
    "Building": ("Building", "A building or part of a structure."),
    "Car": ("Car", "A passenger car or similar light vehicle."),
    "Person": ("Person", "A pedestrian or other person in the scene."),
    "Stairs": ("Stairs", "A set of steps or a staircase."),
    "Traffic sign": ("Traffic sign", "A road sign giving instructions or warnings."),
    "Electrical Pole": ("Electrical pole", "A pole carrying power or utility lines."),
    "Road": ("Road", "A paved road surface."),
    "Motorcycle": ("Motorcycle", "A motorcycle or motorized two-wheeler."),
    "Dustbin": ("Dustbin", "A trash can or waste bin."),
    "Dog": ("Dog", "A dog in the scene."),
    "Manhole": ("Manhole", "A manhole cover or utility access hatch."),
    "Tree": ("Tree", "A tree growing along or near the street."),
    "Guard rail": ("Guard rail", "A barrier along a road or walkway."),
    "Pedestrian crosswalk": ("Pedestrian crosswalk", "A marked crossing for pedestrians."),
    "Truck": ("Truck", "A truck or other heavy goods vehicle."),
    "Bus": ("Bus", "A bus or large passenger vehicle."),
    "Bench": ("Bench", "A public bench or seating."),
    "Traffic Cone": ("Traffic cone", "A cone used to mark hazards or redirect traffic."),
    "Fire hydrant": ("Fire hydrant", "A hydrant for firefighting water supply."),
    "Traffic Barrel": ("Traffic barrel", "A barrel used to mark work zones or hazards."),
    "Teraffic Barrel": ("Traffic barrel", "A barrel used to mark work zones or hazards."),
    "Plant Pot": ("Plant pot", "A pot or planter holding plants."),
    "Electrical Box": ("Electrical box", "A utility or electrical cabinet."),
    "Chair": ("Chair", "A chair or similar seat."),
    "Bicycle Rack": ("Bicycle rack", "A rack for parking bicycles."),
    "Broken Road Sign": ("Broken road sign", "A damaged, tilted, or obstructed road sign."),
    "Fallen Tree": ("Fallen tree", "A fallen tree or large branch blocking the path."),
    "Garbage on Public Place": ("Garbage on public place", "Scattered trash or waste debris obstructing the walkway."),
    "Sidewalk Vendor": ("Sidewalk vendor", "A vendor or stall selling goods on the sidewalk."),
}
# ------------------------------------------

if not WEIGHTS.exists():
    raise FileNotFoundError(f"Model weights not found: {WEIGHTS.resolve()}")

app = Flask(__name__)
# A little extra room for the multipart wrapper around the file
app.config["MAX_CONTENT_LENGTH"] = (MAX_VIDEO_MB + 1) * 1024 * 1024


@app.after_request
def add_cors_headers(resp):
    """Lets your frontend call this API from the browser."""
    resp.headers["Access-Control-Allow-Origin"] = CORS_ORIGINS
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Accept, Range"
    return resp


model = YOLO(str(WEIGHTS))   # loaded once at startup
model_lock = Lock()

print("Classes:", model.names)
missing = [n for n in model.names.values() if n not in CLASS_INFO]
if missing:
    print("No friendly name/explanation yet for:", missing, "(add them to CLASS_INFO)")

# Jobs are kept in memory, so run gunicorn with ONE worker process.
jobs = {}
jobs_lock = Lock()
executor = ThreadPoolExecutor(max_workers=1)   # one video at a time


def friendly(name):
    if name in CLASS_INFO:
        return CLASS_INFO[name]
    return re.sub(r"[_\-]+", " ", name).strip().title(), ""


def describe_position(cx, cy):
    col = "left" if cx < 1 / 3 else "right" if cx > 2 / 3 else "center"
    row = "top" if cy < 1 / 3 else "bottom" if cy > 2 / 3 else "middle"
    return "center" if (row, col) == ("middle", "center") else f"{row}-{col}"


def describe_size(area_fraction):
    if area_fraction < 0.02:
        return "small"
    if area_fraction < 0.15:
        return "medium"
    return "large"


def load_image(file_stream):
    """Fix phone rotation, then fit a photo into IMGSZ x IMGSZ with black edges."""
    image = ImageOps.exif_transpose(Image.open(file_stream)).convert("RGB")

    scale = IMGSZ / max(image.size)
    new_w = max(1, round(image.width * scale))
    new_h = max(1, round(image.height * scale))
    image = image.resize((new_w, new_h), Image.BILINEAR)

    off_x = (IMGSZ - new_w) // 2
    off_y = (IMGSZ - new_h) // 2
    canvas = Image.new("RGB", (IMGSZ, IMGSZ), (0, 0, 0))
    canvas.paste(image, (off_x, off_y))
    return canvas, (off_x, off_y, new_w, new_h)


def run_detection(canvas, content):
    off_x, off_y, new_w, new_h = content

    with model_lock:
        result = model.predict(source=canvas, conf=CONF, imgsz=IMGSZ, verbose=False)[0]

    objects = []
    for box in sorted(result.boxes, key=lambda item: -float(item.conf[0])):
        x1, y1, x2, y2 = box.xyxy[0].tolist()
        cx = min(max(((x1 + x2) / 2 - off_x) / new_w, 0), 1)
        cy = min(max(((y1 + y2) / 2 - off_y) / new_h, 0), 1)
        area_fraction = ((x2 - x1) * (y2 - y1)) / (new_w * new_h)
        name, about = friendly(result.names[int(box.cls[0])])
        confidence = float(box.conf[0])
        objects.append({
            "name": name,
            "about": about,
            "percent": round(confidence * 100),
            "confidence": round(confidence, 4),
            "box": [
                round(min(max((x1 - off_x) / new_w, 0), 1), 4),
                round(min(max((y1 - off_y) / new_h, 0), 1), 4),
                round(min(max((x2 - off_x) / new_w, 0), 1), 4),
                round(min(max((y2 - off_y) / new_h, 0), 1), 4),
            ],
            "size": describe_size(area_fraction),
            "position": describe_position(cx, cy),
        })

    counts = Counter(item["name"] for item in objects)
    summary = ", ".join(f"{count} {name}" for name, count in counts.most_common())
    annotated = result.plot(line_width=3)[off_y:off_y + new_h, off_x:off_x + new_w]
    ok, buffer = cv2.imencode(".jpg", annotated)
    if not ok:
        raise RuntimeError("Could not encode the result image")
    return objects, summary, base64.b64encode(buffer).decode()


def letterbox(frame):
    """Fit a frame into IMGSZ x IMGSZ with black edges.

    Returns the padded square and the box (x, y, w, h) where the real frame sits inside it.
    """
    h, w = frame.shape[:2]
    scale = IMGSZ / max(w, h)
    # Even sizes are required by the H.264 video format
    new_w = max(2, round(w * scale / 2) * 2)
    new_h = max(2, round(h * scale / 2) * 2)
    resized = cv2.resize(frame, (new_w, new_h), interpolation=cv2.INTER_LINEAR)

    off_x = (IMGSZ - new_w) // 2
    off_y = (IMGSZ - new_h) // 2
    canvas = np.zeros((IMGSZ, IMGSZ, 3), dtype=np.uint8)
    canvas[off_y:off_y + new_h, off_x:off_x + new_w] = resized
    return canvas, (off_x, off_y, new_w, new_h)


def detect_frame(frame):
    """Returns the detections in one frame and the annotated frame."""
    canvas, (off_x, off_y, new_w, new_h) = letterbox(frame)
    with model_lock:
        r = model.predict(source=canvas, conf=CONF, imgsz=IMGSZ, verbose=False)[0]

    detections = []
    for box in r.boxes:
        x1, y1, x2, y2 = box.xyxy[0].tolist()

        # Normalized coordinates (0..1) relative to the real frame (excluding black padding)
        coords = [
            round(min(max((x1 - off_x) / new_w, 0.0), 1.0), 4),
            round(min(max((y1 - off_y) / new_h, 0.0), 1.0), 4),
            round(min(max((x2 - off_x) / new_w, 0.0), 1.0), 4),
            round(min(max((y2 - off_y) / new_h, 0.0), 1.0), 4),
        ]
        detections.append((r.names[int(box.cls[0])], float(box.conf[0]), coords))

    annotated = r.plot(line_width=3)[off_y:off_y + new_h, off_x:off_x + new_w]
    return detections, np.ascontiguousarray(annotated)


def process_video(job, source, output):
    cap = cv2.VideoCapture(str(source))
    writer = None
    try:
        if not cap.isOpened():
            raise ValueError("could not be read as a video")

        fps = cap.get(cv2.CAP_PROP_FPS)
        if not 0 < fps <= 240:      # some files report nonsense
            fps = 30
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        if total / fps > MAX_SECONDS + 1:
            raise ValueError(f"video is longer than {MAX_SECONDS} seconds")

        step = max(1, round(fps / DETECT_FPS))
        out_fps = fps / step        # keeps the original playback speed
        objects = {}
        max_at_once = Counter()
        index = analyzed = 0

        while index < fps * MAX_SECONDS and cap.grab():
            if index % step == 0:
                ok, frame = cap.retrieve()
                if not ok:
                    break
                detections, annotated = detect_frame(frame)
                seconds = round(index / fps, 2)

                if writer is None:
                    h, w = annotated.shape[:2]
                    writer = imageio_ffmpeg.write_frames(
                        str(output), (w, h), fps=out_fps, codec="libx264",
                        pix_fmt_in="bgr24", pix_fmt_out="yuv420p", macro_block_size=1,
                    )
                    writer.send(None)       # start the encoder
                writer.send(annotated)
                analyzed += 1

                frame_counts = Counter()
                for raw_name, conf, (x1, y1, x2, y2) in detections:
                    name, about = friendly(raw_name)
                    frame_counts[name] += 1
                    obj = objects.setdefault(name, {
                        "name": name, "about": about, "confidence": 0.0,
                        "first_seen": seconds, "frames": set(),
                    })
                    obj["last_seen"] = seconds
                    obj["frames"].add(index)
                    if conf > obj["confidence"]:     # remember the clearest sighting
                        obj.update(
                            confidence=round(conf, 4),
                            percent=round(conf * 100),
                            best_time=seconds,
                            box=[x1, y1, x2, y2],
                            size=describe_size((x2 - x1) * (y2 - y1)),
                            position=describe_position((x1 + x2) / 2, (y1 + y2) / 2),
                        )
                for name, n in frame_counts.items():
                    max_at_once[name] = max(max_at_once[name], n)

                if total > 0:
                    job["progress"] = min(99, round(index / total * 100))
            index += 1

        if analyzed == 0:
            raise ValueError("no frames could be read from the video")
    finally:
        cap.release()
        if writer is not None:
            writer.close()

    found = sorted(objects.values(), key=lambda o: -o["confidence"])
    for obj in found:
        obj["max_at_once"] = max_at_once[obj["name"]]
        obj["frames_seen"] = len(obj.pop("frames"))

    return {
        "summary": ", ".join(f"{n} {name}" for name, n in max_at_once.most_common()),
        "count": len(found),            # number of different object types
        "objects": found,
        "duration": round(index / fps, 2),
        "frames_analyzed": analyzed,
    }


def run_job(job_id, source):
    job = jobs[job_id]
    job["status"] = "processing"
    try:
        result = process_video(job, source, job["dir"] / "result.mp4")
        result["video_url"] = f"/jobs/{job_id}/video"
        job.update(status="done", progress=100, result=result)
    except ValueError as e:
        job.update(status="failed", error=str(e))
    except Exception:
        app.logger.exception("Detection failed for job %s", job_id)
        job.update(status="failed", error="detection failed")
    finally:
        source.unlink(missing_ok=True)      # the upload is no longer needed
        job["finished"] = time.time()


def remove_old_jobs():
    """Call while holding jobs_lock."""
    now = time.time()
    for job_id, job in list(jobs.items()):
        if job.get("finished") and now - job["finished"] > KEEP_SECONDS:
            shutil.rmtree(job["dir"], ignore_errors=True)
            del jobs[job_id]


@app.route("/", methods=["GET"])
def health():
    return jsonify(status="ok", classes=list(model.names.values()))


@app.route("/analyze", methods=["POST", "OPTIONS"])
def analyze():
    """Analyze photos synchronously, or queue a video sent in the 'video' field."""
    if request.method == "OPTIONS":   # browser preflight check
        return "", 204
    if request.files.get("video"):
        return queue_video()

    files = [file for file in request.files.getlist("image") if file and file.filename]
    if not files:
        return jsonify(error="No image or video received. Send photos as 'image' fields or a video as 'video'."), 400

    if len(files) > MAX_PHOTOS:
        return jsonify(error=f"Send no more than {MAX_PHOTOS} photos at a time."), 400

    total_size = 0
    results = []
    for file in files:
        filename = file.filename
        if Path(filename).suffix.lower() not in PHOTO_EXTENSIONS:
            results.append({"filename": filename, "error": "unsupported file type"})
            continue
        file.stream.seek(0, 2)
        size = file.stream.tell()
        file.stream.seek(0)
        if size > MAX_PHOTO_MB * 1024 * 1024:
            results.append({"filename": filename, "error": f"larger than {MAX_PHOTO_MB} MB"})
            continue
        total_size += size
        if total_size > MAX_TOTAL_PHOTO_MB * 1024 * 1024:
            return jsonify(error=f"Photos are larger than the {MAX_TOTAL_PHOTO_MB} MB total limit."), 413
        try:
            canvas, content = load_image(file.stream)
        except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
            results.append({"filename": filename, "error": "could not be read as an image"})
            continue
        try:
            objects, summary, annotated = run_detection(canvas, content)
        except Exception:
            app.logger.exception("Detection failed for %s", filename)
            results.append({"filename": filename, "error": "detection failed"})
            continue
        results.append({
            "filename": filename,
            "summary": summary,
            "count": len(objects),
            "objects": objects,
            "annotated_image": "data:image/jpeg;base64," + annotated,
        })
    return jsonify(results=results)


def queue_video():
    file = request.files.get("video")
    if not file or not file.filename:
        return jsonify(error="No video received. Send it as a 'video' field."), 400
    suffix = Path(file.filename).suffix.lower()
    if suffix not in VIDEO_EXTENSIONS:
        return jsonify(error="Unsupported file type."), 400

    job_id = uuid.uuid4().hex
    with jobs_lock:
        remove_old_jobs()
        if sum(not j.get("finished") for j in jobs.values()) >= MAX_PENDING:
            return jsonify(error="Server is busy. Try again in a few minutes."), 429
        job = {"status": "queued", "progress": 0, "filename": file.filename,
               "dir": Path(tempfile.mkdtemp(prefix="detect_"))}
        jobs[job_id] = job

    source = job["dir"] / f"input{suffix}"
    try:
        file.save(source)
        if source.stat().st_size > MAX_VIDEO_MB * 1024 * 1024:
            raise ValueError
        executor.submit(run_job, job_id, source)
    except Exception as e:
        with jobs_lock:
            jobs.pop(job_id, None)
        shutil.rmtree(job["dir"], ignore_errors=True)
        if isinstance(e, ValueError):
            return jsonify(error=f"Video is larger than {MAX_VIDEO_MB} MB."), 413
        raise

    return jsonify(job_id=job_id, status_url=f"/jobs/{job_id}"), 202


@app.route("/analyze-video", methods=["POST", "OPTIONS"])
def analyze_video():
    if request.method == "OPTIONS":
        return "", 204
    return queue_video()


@app.route("/jobs/<job_id>", methods=["GET"])
def job_status(job_id):
    job = jobs.get(job_id)
    if not job:
        return jsonify(error="Job not found or expired."), 404
    keys = ("status", "progress", "filename", "result", "error")
    return jsonify({k: job[k] for k in keys if k in job})


@app.route("/jobs/<job_id>/video", methods=["GET"])
def job_video(job_id):
    job = jobs.get(job_id)
    if not job or job["status"] != "done":
        return jsonify(error="Video not available."), 404
    return send_file(job["dir"] / "result.mp4", mimetype="video/mp4", conditional=True)


@app.errorhandler(413)
def too_large(_):
    return jsonify(error=f"Upload too large. Max {MAX_VIDEO_MB} MB per video or {MAX_TOTAL_PHOTO_MB} MB of photos."), 413


if __name__ == "__main__":
    # Local testing only. On Render, gunicorn starts the app instead.
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)))