import base64
import json
import math
import os
import re
import shutil
import tempfile
import time
import uuid
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event, Lock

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


def env_int(name, default, minimum, maximum):
    try:
        value = int(os.environ.get(name, default))
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer") from exc
    if not minimum <= value <= maximum:
        raise ValueError(f"{name} must be between {minimum} and {maximum}")
    return value


MAX_PHOTO_MB = env_int("MAX_PHOTO_MB", 10, 1, 100)
MAX_PHOTOS = env_int("MAX_PHOTOS", 10, 1, 50)
MAX_TOTAL_PHOTO_MB = env_int("MAX_TOTAL_PHOTO_MB", 60, 1, 500)
MAX_VIDEO_MB = env_int("MAX_VIDEO_MB", 100, 1, 1000)
MAX_SECONDS = env_int("MAX_VIDEO_SECONDS", 60, 1, 600)
MAX_PENDING = env_int("MAX_PENDING_VIDEO_JOBS", 3, 1, 20)
KEEP_SECONDS = env_int("VIDEO_JOB_RETENTION_SECONDS", 3600, 60, 604800)
try:
    DETECT_FPS = float(os.environ.get("DETECT_FPS", "5"))
except ValueError as exc:
    raise ValueError("DETECT_FPS must be a number") from exc
if not math.isfinite(DETECT_FPS) or not 0.1 <= DETECT_FPS <= 60:
    raise ValueError("DETECT_FPS must be between 0.1 and 60")


class VideoInputError(ValueError):
    pass


class VideoCancelled(Exception):
    pass


VIDEO_JOB_ROOT = Path(
    os.environ.get(
        "VIDEO_JOB_DIR",
        str(Path(tempfile.gettempdir()) / "kopal-kopal-video-jobs"),
    )
).expanduser().resolve()
VIDEO_JOB_ROOT.mkdir(parents=True, exist_ok=True)

CORS_ALLOWED_ORIGINS = {
    origin.strip().rstrip("/")
    for origin in os.environ.get(
        "CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
}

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
    "Damaged Electric Wires/Poles": ("Damaged electric wires/poles", "Damaged electrical lines or a leaning utility pole."),
    "Pothole": ("Pothole", "A depression or damaged section in the roadway."),
    "Tricycle": ("Tricycle", "A three-wheeled vehicle that may occupy pedestrian space."),
}
# ------------------------------------------

if not WEIGHTS.exists():
    raise FileNotFoundError(f"Model weights not found: {WEIGHTS.resolve()}")

app = Flask(__name__)
# A little extra room for the multipart wrapper around the file
app.config["MAX_CONTENT_LENGTH"] = (max(MAX_VIDEO_MB, MAX_TOTAL_PHOTO_MB) + 1) * 1024 * 1024


@app.after_request
def add_cors_headers(resp):
    origin = request.headers.get("Origin")
    if origin:
        normalized_origin = origin.rstrip("/")
        if "*" in CORS_ALLOWED_ORIGINS:
            resp.headers["Access-Control-Allow-Origin"] = "*"
        elif normalized_origin in CORS_ALLOWED_ORIGINS:
            resp.headers["Access-Control-Allow-Origin"] = normalized_origin
        resp.vary.add("Origin")
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Accept, Range"
    return resp


model = YOLO(str(WEIGHTS))   # loaded once at startup
model_lock = Lock()

print("Classes:", model.names)
missing = [n for n in model.names.values() if n not in CLASS_INFO]
if missing:
    print("No friendly name/explanation yet for:", missing, "(add them to CLASS_INFO)")

# Job state is persisted locally; run gunicorn with ONE worker process for this queue.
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
    image = Image.open(file_stream)
    if image.width * image.height > 40_000_000:
        raise ValueError("Photo dimensions are too large to process safely.")
    image = ImageOps.exif_transpose(image).convert("RGB")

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
    """Fit a frame into the model input size and return its content rectangle."""
    height, width = frame.shape[:2]
    scale = IMGSZ / max(width, height)
    resized_width = max(2, round(width * scale / 2) * 2)
    resized_height = max(2, round(height * scale / 2) * 2)
    resized = cv2.resize(frame, (resized_width, resized_height), interpolation=cv2.INTER_LINEAR)
    offset_x = (IMGSZ - resized_width) // 2
    offset_y = (IMGSZ - resized_height) // 2
    canvas = np.zeros((IMGSZ, IMGSZ, 3), dtype=np.uint8)
    canvas[offset_y:offset_y + resized_height, offset_x:offset_x + resized_width] = resized
    return canvas, (offset_x, offset_y, resized_width, resized_height)


def detect_frame(frame):
    """Run one tracked inference and return source-normalized detections."""
    canvas, (offset_x, offset_y, resized_width, resized_height) = letterbox(frame)
    with model_lock:
        result = model.track(
            source=canvas,
            persist=True,
            tracker="bytetrack.yaml",
            conf=CONF,
            imgsz=IMGSZ,
            verbose=False,
        )[0]

    detections = []
    track_ids = result.boxes.id
    for index, box in enumerate(result.boxes):
        x1, y1, x2, y2 = box.xyxy[0].tolist()
        coords = [
            round(min(max((x1 - offset_x) / resized_width, 0.0), 1.0), 4),
            round(min(max((y1 - offset_y) / resized_height, 0.0), 1.0), 4),
            round(min(max((x2 - offset_x) / resized_width, 0.0), 1.0), 4),
            round(min(max((y2 - offset_y) / resized_height, 0.0), 1.0), 4),
        ]
        raw_track_id = int(track_ids[index]) if track_ids is not None else None
        detections.append({
            "track_id": raw_track_id,
            "name": result.names[int(box.cls[0])],
            "confidence": float(box.conf[0]),
            "box": coords,
        })
    return detections


def box_iou(first, second):
    x1 = max(first[0], second[0])
    y1 = max(first[1], second[1])
    x2 = min(first[2], second[2])
    y2 = min(first[3], second[3])
    intersection = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    area_first = max(0.0, first[2] - first[0]) * max(0.0, first[3] - first[1])
    area_second = max(0.0, second[2] - second[0]) * max(0.0, second[3] - second[1])
    union = area_first + area_second - intersection
    return intersection / union if union else 0.0


def annotate_frame(frame, detections):
    annotated = frame.copy()
    height, width = annotated.shape[:2]
    thickness = max(1, round(min(height, width) / 480))
    font_scale = max(0.4, min(height, width) / 900)
    for detection in detections:
        x1, y1, x2, y2 = detection["box"]
        left, top = round(x1 * width), round(y1 * height)
        right, bottom = round(x2 * width), round(y2 * height)
        label = f'{detection["name"]} {detection["confidence"]:.0%}'
        if detection["track_id"] is not None:
            label = f'{detection["name"]} #{detection["track_id"]} {detection["confidence"]:.0%}'
        cv2.rectangle(annotated, (left, top), (right, bottom), (0, 210, 255), thickness)
        (text_width, text_height), baseline = cv2.getTextSize(
            label, cv2.FONT_HERSHEY_SIMPLEX, font_scale, thickness
        )
        label_top = max(0, top - text_height - baseline - 4)
        cv2.rectangle(
            annotated,
            (left, label_top),
            (min(width - 1, left + text_width + 6), top),
            (20, 20, 20),
            cv2.FILLED,
        )
        cv2.putText(
            annotated,
            label,
            (left + 3, max(text_height, top - baseline - 2)),
            cv2.FONT_HERSHEY_SIMPLEX,
            font_scale,
            (255, 255, 255),
            thickness,
            cv2.LINE_AA,
        )
    return np.ascontiguousarray(annotated)


def update_job(job_id, **changes):
    with jobs_lock:
        job = jobs.get(job_id)
        if job is None:
            return
        job.update(changes)
        job["updated_at"] = time.time()
        try:
            persist_job(job_id, job)
        except OSError:
            app.logger.exception("Could not persist video job %s", job_id)


def persist_job(job_id, job):
    manifest = {
        key: value
        for key, value in job.items()
        if key not in {"dir", "cancel_event"}
    }
    manifest["job_id"] = job_id
    temporary = job["dir"] / "job.json.tmp"
    with temporary.open("w", encoding="utf-8") as manifest_file:
        json.dump(manifest, manifest_file)
    temporary.replace(job["dir"] / "job.json")


def process_video(job_id, source, output):
    cap = cv2.VideoCapture(str(source))
    writer = None
    try:
        if not cap.isOpened():
            raise VideoInputError("The uploaded file could not be opened as a video.")

        fps = cap.get(cv2.CAP_PROP_FPS)
        if not math.isfinite(fps) or not 0 < fps <= 240:
            raise VideoInputError("The video has invalid frame-rate metadata.")
        expected_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        estimated_frames = int(math.ceil(fps * MAX_SECONDS))
        if expected_frames > 0 and expected_frames / fps > MAX_SECONDS:
            raise VideoInputError(f"Video is longer than the {MAX_SECONDS}-second limit.")

        step = max(1, round(fps / DETECT_FPS))
        objects = {}
        max_at_once = Counter()
        instances_by_class = Counter()
        unmatched_objects = 0
        last_detections = []
        frame_index = 0
        analyzed = 0
        instance_count = 0
        previous_progress = -1
        width = height = 0
        source_dimensions = None

        with model_lock:
            predictor = getattr(model, "predictor", None)
            for tracker in getattr(predictor, "trackers", []):
                tracker.reset()

        while frame_index < estimated_frames:
            with jobs_lock:
                job = jobs.get(job_id)
                if job and job["cancel_event"].is_set():
                    raise VideoCancelled()
            ok, frame = cap.read()
            if not ok:
                break
            height, width = frame.shape[:2]
            if width <= 0 or height <= 0 or width * height > 40_000_000:
                raise VideoInputError("Video frame dimensions are invalid or too large to process safely.")
            if source_dimensions is None:
                source_dimensions = (width, height)
            elif source_dimensions != (width, height):
                raise VideoInputError("Video frame dimensions change during playback, which is not supported.")

            if frame_index % step == 0:
                last_detections = detect_frame(frame)
                seconds = round(frame_index / fps, 2)
                sampled_counts = Counter()
                assigned_untracked = set()

                for detection in last_detections:
                    name, about = friendly(detection["name"])
                    raw_track_id = detection["track_id"]
                    if raw_track_id is not None:
                        object_id = f"track-{raw_track_id}"
                    else:
                        candidates = (
                            (box_iou(detection["box"], obj["box"]), key)
                            for key, obj in objects.items()
                            if key.startswith("untracked-")
                            and obj["name"] == name
                            and key not in assigned_untracked
                            and frame_index - obj["last_frame"] <= step * 3
                        )
                        overlap, object_id = max(candidates, default=(0.0, None))
                        if overlap < 0.3:
                            unmatched_objects += 1
                            object_id = f"untracked-{unmatched_objects}"
                        assigned_untracked.add(object_id)

                    obj = objects.get(object_id)
                    if obj is None:
                        obj = {
                            "id": object_id,
                            "name": name,
                            "about": about,
                            "confidence": 0.0,
                            "first_seen": seconds,
                            "timestamps": [],
                            "frames_seen": 0,
                            "box": detection["box"],
                            "last_frame": frame_index,
                        }
                        objects[object_id] = obj
                    obj["last_seen"] = seconds
                    obj["last_frame"] = frame_index
                    obj["timestamps"].append(seconds)
                    obj["frames_seen"] += 1
                    obj["box"] = detection["box"]
                    sampled_counts[name] += 1
                    instance_count += 1
                    instances_by_class[name] += 1

                    if detection["confidence"] > obj["confidence"]:
                        x1, y1, x2, y2 = detection["box"]
                        obj.update(
                            confidence=round(detection["confidence"], 4),
                            percent=round(detection["confidence"] * 100),
                            best_time=seconds,
                            size=describe_size((x2 - x1) * (y2 - y1)),
                            position=describe_position((x1 + x2) / 2, (y1 + y2) / 2),
                        )
                for name, count in sampled_counts.items():
                    max_at_once[name] = max(max_at_once[name], count)
                analyzed += 1

            rendered = annotate_frame(frame, last_detections)
            if rendered.shape[1] % 2 or rendered.shape[0] % 2:
                rendered = cv2.copyMakeBorder(
                    rendered,
                    0,
                    rendered.shape[0] % 2,
                    0,
                    rendered.shape[1] % 2,
                    cv2.BORDER_REPLICATE,
                )
            if writer is None:
                output_height, output_width = rendered.shape[:2]
                writer = imageio_ffmpeg.write_frames(
                    str(output),
                    (output_width, output_height),
                    fps=fps,
                    codec="libx264",
                    pix_fmt_in="bgr24",
                    pix_fmt_out="yuv420p",
                    macro_block_size=1,
                )
                writer.send(None)
            writer.send(rendered)
            frame_index += 1

            progress = (
                min(99, round(frame_index / expected_frames * 100))
                if expected_frames > 0
                else None
            )
            if progress != previous_progress:
                update_job(job_id, progress=progress)
                previous_progress = progress

        if expected_frames > 0 and frame_index + max(2, round(expected_frames * 0.01)) < expected_frames:
            raise VideoInputError("The video ended unexpectedly; it may be damaged or incomplete.")
        if frame_index >= estimated_frames:
            has_extra_frame, _ = cap.read()
            if has_extra_frame:
                raise VideoInputError(f"Video is longer than the {MAX_SECONDS}-second limit.")
        if analyzed == 0:
            raise VideoInputError("No readable frames were found in the video.")
    finally:
        cap.release()
        if writer is not None:
            writer.close()

    for obj in objects.values():
        obj["max_at_once"] = max_at_once[obj["name"]]
        del obj["last_frame"]

    grouped = {}
    for obj in objects.values():
        grouped.setdefault(obj["name"], []).append(obj)
    classes = [
        {
            "name": name,
            "unique_objects": len(class_objects),
            "detection_instances": instances_by_class[name],
            "max_at_once": max_at_once[name],
            "objects": sorted(class_objects, key=lambda item: -item["confidence"]),
        }
        for name, class_objects in sorted(grouped.items())
    ]
    return {
        "summary": ", ".join(
            f'{item["unique_objects"]} {item["name"]}'
            for item in sorted(classes, key=lambda item: -item["unique_objects"])
        ),
        "count": len(objects),
        "unique_objects_count": len(objects),
        "detection_instances": instance_count,
        "classes": classes,
        "objects": sorted(objects.values(), key=lambda item: -item["confidence"]),
        "duration": round(frame_index / fps, 2),
        "frames_analyzed": analyzed,
        "detection_fps": round(analyzed / (frame_index / fps), 2) if frame_index else 0,
        "source_fps": fps,
        "source_resolution": [width, height],
        "output_resolution": [width + width % 2, height + height % 2],
    }


def run_job(job_id, source):
    with jobs_lock:
        job = jobs.get(job_id)
        if job is None:
            return
        cancelled = job["cancel_event"].is_set()
    if cancelled:
        update_job(job_id, status="cancelled", finished=time.time())
        try:
            source.unlink(missing_ok=True)
        except OSError:
            app.logger.exception("Could not remove cancelled upload for job %s", job_id)
        return
    update_job(job_id, status="processing", progress=0)
    job = jobs[job_id]
    output = job["dir"] / "result.mp4"
    try:
        result = process_video(job_id, source, output)
        result["video_url"] = f"/jobs/{job_id}/video"
        update_job(job_id, status="done", progress=100, result=result, finished=time.time())
    except VideoCancelled:
        remove_partial_output(output, job_id)
        update_job(job_id, status="cancelled", finished=time.time())
    except VideoInputError as error:
        remove_partial_output(output, job_id)
        update_job(job_id, status="failed", error=str(error), finished=time.time())
    except Exception:
        remove_partial_output(output, job_id)
        app.logger.exception("Detection failed for job %s", job_id)
        update_job(job_id, status="failed", error="Video processing failed. Check the server log for details.", finished=time.time())
    finally:
        try:
            source.unlink(missing_ok=True)
        except OSError:
            app.logger.exception("Could not remove uploaded source for job %s", job_id)


def remove_partial_output(output, job_id):
    try:
        output.unlink(missing_ok=True)
    except OSError:
        app.logger.exception("Could not remove partial output for job %s", job_id)


def remove_old_jobs():
    """Call while holding jobs_lock."""
    now = time.time()
    for job_id, job in list(jobs.items()):
        finished = job.get("finished")
        if finished and now - finished > KEEP_SECONDS:
            try:
                shutil.rmtree(job["dir"])
            except FileNotFoundError:
                pass
            except OSError:
                app.logger.exception("Could not remove expired video job %s", job_id)
                continue
            del jobs[job_id]


def restore_jobs():
    now = time.time()
    for job_dir in VIDEO_JOB_ROOT.iterdir():
        if not job_dir.is_dir() or job_dir.is_symlink() or not job_dir.name.startswith("job-"):
            continue
        try:
            with (job_dir / "job.json").open(encoding="utf-8") as manifest_file:
                job = json.load(manifest_file)
            job_id = job.get("job_id", "")
            if not re.fullmatch(r"[a-f0-9]{32}", job_id) or job_dir.name != f"job-{job_id}":
                continue
            finished = job.get("finished")
            job["dir"] = job_dir
            if finished and now - finished > KEEP_SECONDS:
                shutil.rmtree(job_dir)
                continue
            if job.get("status") in {"queued", "processing", "cancelling"}:
                job.update(
                    status="failed",
                    error="The server restarted before this video job completed.",
                    finished=now,
                    updated_at=now,
                )
                for uploaded_file in job_dir.glob("input.*"):
                    uploaded_file.unlink(missing_ok=True)
                (job_dir / "result.mp4").unlink(missing_ok=True)
                persist_job(job_id, job)
            job["cancel_event"] = Event()
            jobs[job_id] = job
        except FileNotFoundError:
            app.logger.warning("Removing incomplete video job directory %s", job_dir)
            try:
                shutil.rmtree(job_dir)
            except OSError:
                app.logger.exception("Could not remove incomplete video job directory %s", job_dir)
        except (OSError, ValueError, TypeError, json.JSONDecodeError):
            app.logger.exception("Could not restore video job from %s", job_dir)


restore_jobs()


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
    skipped = []
    for file in files:
        filename = file.filename
        if Path(filename).suffix.lower() not in PHOTO_EXTENSIONS:
            skipped.append({"name": filename, "reason": "Unsupported file type."})
            continue
        file.stream.seek(0, 2)
        size = file.stream.tell()
        file.stream.seek(0)
        if size > MAX_PHOTO_MB * 1024 * 1024:
            skipped.append({"name": filename, "reason": f"Larger than {MAX_PHOTO_MB} MB."})
            continue
        total_size += size
        if total_size > MAX_TOTAL_PHOTO_MB * 1024 * 1024:
            return jsonify(error=f"Photos are larger than the {MAX_TOTAL_PHOTO_MB} MB total limit."), 413
        try:
            canvas, content = load_image(file.stream)
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
            skipped.append({"name": filename, "reason": "Could not be read as an image."})
            continue
        except ValueError as error:
            skipped.append({"name": filename, "reason": str(error)})
            continue
        try:
            objects, summary, annotated = run_detection(canvas, content)
        except Exception:
            app.logger.exception("Detection failed for %s", filename)
            skipped.append({"name": filename, "reason": "Detection failed. Check the server log."})
            continue
        results.append({
            "filename": filename,
            "summary": summary,
            "count": len(objects),
            "objects": objects,
            "annotated_image": "data:image/jpeg;base64," + annotated,
        })
    return jsonify(results=results, skipped=skipped)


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
        job_dir = VIDEO_JOB_ROOT / f"job-{job_id}"
        job_dir.mkdir()
        job = {
            "status": "queued",
            "progress": 0,
            "filename": file.filename,
            "source_suffix": suffix,
            "created_at": time.time(),
            "updated_at": time.time(),
            "dir": job_dir,
            "cancel_event": Event(),
        }
        jobs[job_id] = job
        try:
            persist_job(job_id, job)
        except OSError:
            jobs.pop(job_id, None)
            shutil.rmtree(job_dir, ignore_errors=True)
            app.logger.exception("Could not initialize video job storage for %s", job_id)
            return jsonify(error="Video storage is unavailable. Check the server's job directory configuration."), 500

    source = job["dir"] / f"input{suffix}"
    try:
        file.save(source)
        if source.stat().st_size > MAX_VIDEO_MB * 1024 * 1024:
            raise ValueError
        executor.submit(run_job, job_id, source)
    except Exception as error:
        with jobs_lock:
            jobs.pop(job_id, None)
        try:
            shutil.rmtree(job["dir"])
        except OSError:
            app.logger.exception("Could not remove rejected video job %s", job_id)
        if isinstance(error, ValueError):
            return jsonify(error=f"Video is larger than {MAX_VIDEO_MB} MB."), 413
        raise

    return jsonify(job_id=job_id, status_url=f"/jobs/{job_id}"), 202


@app.route("/analyze-video", methods=["POST", "OPTIONS"])
def analyze_video():
    if request.method == "OPTIONS":
        return "", 204
    return queue_video()


@app.route("/jobs/<job_id>", methods=["GET", "DELETE", "OPTIONS"])
def job_status(job_id):
    if request.method == "OPTIONS":
        return "", 204
    with jobs_lock:
        remove_old_jobs()
        job = jobs.get(job_id)
        if not job:
            return jsonify(error="Job not found or expired."), 404
        if request.method == "DELETE":
            if job.get("finished"):
                return jsonify(error="The video job has already finished."), 409
            job["cancel_event"].set()
            job.update(status="cancelling", updated_at=time.time())
            try:
                persist_job(job_id, job)
            except OSError:
                app.logger.exception("Could not persist cancellation for video job %s", job_id)
            return jsonify(status="cancelling"), 202
        keys = ("status", "progress", "filename", "result", "error")
        status = {key: job[key] for key in keys if key in job}
    return jsonify(status)


@app.route("/jobs/<job_id>/video", methods=["GET"])
def job_video(job_id):
    with jobs_lock:
        remove_old_jobs()
        job = jobs.get(job_id)
        video_path = job["dir"] / "result.mp4" if job and job["status"] == "done" else None
    if not video_path or not video_path.is_file():
        return jsonify(error="Video not available."), 404
    return send_file(video_path, mimetype="video/mp4", conditional=True)


@app.errorhandler(413)
def too_large(_):
    return jsonify(
        error=f"Upload too large. Max {MAX_VIDEO_MB} MB per video or {MAX_TOTAL_PHOTO_MB} MB of photos."
    ), 413


if __name__ == "__main__":
    # Local testing only. On Render, gunicorn starts the app instead.
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)))