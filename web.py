import base64
import os
import re
from collections import Counter
from pathlib import Path
from threading import Lock

import cv2
from flask import Flask, jsonify, request
from PIL import Image, ImageOps, UnidentifiedImageError
from ultralytics import YOLO

# ---------------- Settings ----------------
WEIGHTS = Path(__file__).resolve().parent / "best.pt"
CONF = 0.15         # lower = more detections, higher = only very confident ones
IMGSZ = 640
ALLOWED = {".jpg", ".jpeg", ".png", ".webp"}
MAX_UPLOAD_MB = 10      # per photo
MAX_FILES = 10          # photos per request
MAX_TOTAL_MB = 60       # whole request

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
app.config["MAX_CONTENT_LENGTH"] = MAX_TOTAL_MB * 1024 * 1024


@app.after_request
def add_cors_headers(resp):
    """Lets your published website call this API from the browser (no extra package needed)."""
    resp.headers["Access-Control-Allow-Origin"] = CORS_ORIGINS
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Accept"
    return resp


model = YOLO(str(WEIGHTS))   # loaded once at startup
model_lock = Lock()          # one prediction at a time

print("Classes:", model.names)
missing = [n for n in model.names.values() if n not in CLASS_INFO]
if missing:
    print("No friendly name/explanation yet for:", missing, "(add them to CLASS_INFO)")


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
    """Fix phone rotation, then fit into IMGSZ x IMGSZ with black edges.

    Returns the padded square and the box (x, y, w, h) where the real photo sits inside it.
    """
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
        r = model.predict(source=canvas, conf=CONF, imgsz=IMGSZ, verbose=False)[0]

    objects = []
    for box in sorted(r.boxes, key=lambda b: -float(b.conf[0])):
        x1, y1, x2, y2 = box.xyxy[0].tolist()

        # Position and size are measured on the real photo, not the black padding
        cx = min(max(((x1 + x2) / 2 - off_x) / new_w, 0), 1)
        cy = min(max(((y1 + y2) / 2 - off_y) / new_h, 0), 1)
        area_frac = ((x2 - x1) * (y2 - y1)) / (new_w * new_h)

        name, about = friendly(r.names[int(box.cls[0])])
        conf = float(box.conf[0])
        objects.append({
            "name": name,
            "about": about,
            "percent": round(conf * 100),
            "confidence": round(conf, 4), "box": [round(min(max((x1-off_x)/new_w,0),1),4), round(min(max((y1-off_y)/new_h,0),1),4), round(min(max((x2-off_x)/new_w,0),1),4), round(min(max((y2-off_y)/new_h,0),1),4)],
            "size": describe_size(area_frac),
            "position": describe_position(cx, cy),
        })

    counts = Counter(o["name"] for o in objects)
    summary = ", ".join(f"{n} {name}" for name, n in counts.most_common())

    # Draw boxes, then crop away the black padding so only the real photo remains
    annotated = r.plot(line_width=3)[off_y:off_y + new_h, off_x:off_x + new_w]
    ok, buf = cv2.imencode(".jpg", annotated)
    if not ok:
        raise RuntimeError("Could not encode the result image")
    return objects, summary, base64.b64encode(buf).decode()


@app.route("/", methods=["GET"])
def health():
    return jsonify(status="ok", classes=list(model.names.values()))


@app.route("/analyze", methods=["POST", "OPTIONS"])
def analyze():
    """Send photos as multipart/form-data fields named 'image'."""
    if request.method == "OPTIONS":   # browser preflight check
        return "", 204
    files = [f for f in request.files.getlist("image") if f and f.filename]
    if not files:
        return jsonify(error="No image files received. Send them as 'image' fields."), 400

    results = []
    for i, file in enumerate(files):
        name = file.filename
        if i >= MAX_FILES:
            results.append({"filename": name, "error": f"over the limit of {MAX_FILES} photos"})
            continue
        if Path(name).suffix.lower() not in ALLOWED:
            results.append({"filename": name, "error": "unsupported file type"})
            continue
        file.stream.seek(0, 2)
        size = file.stream.tell()
        file.stream.seek(0)
        if size > MAX_UPLOAD_MB * 1024 * 1024:
            results.append({"filename": name, "error": f"larger than {MAX_UPLOAD_MB} MB"})
            continue
        try:
            canvas, content = load_image(file.stream)
        except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
            results.append({"filename": name, "error": "could not be read as an image"})
            continue
        try:
            objects, summary, annotated = run_detection(canvas, content)
        except Exception:
            app.logger.exception("Detection failed for %s", name)
            results.append({"filename": name, "error": "detection failed"})
            continue
        results.append({
            "filename": name,
            "summary": summary,
            "count": len(objects),
            "objects": objects,
            "annotated_image": "data:image/jpeg;base64," + annotated,
        })
    return jsonify(results=results)


@app.errorhandler(413)
def too_large(_):
    return jsonify(error=f"Upload too large. Max {MAX_UPLOAD_MB} MB per photo, {MAX_TOTAL_MB} MB total."), 413


if __name__ == "__main__":
    # Local testing only. On Render, gunicorn starts the app instead.
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)))


