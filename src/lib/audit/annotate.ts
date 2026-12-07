import { placeLabelRects } from "./labels";
import type { AuditPhoto, Detection } from "./types";

const MAX_EXPORT_DIMENSION = 2400;

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read the photo for export."));
    image.src = src;
  });
}

function toBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the annotated photo."))), "image/jpeg", 0.9);
  });
}

/** Burns the visible boxes and labels into a JPEG for the ZIP export. */
export async function renderAnnotatedPhoto(photo: AuditPhoto, detections: Detection[]) {
  const image = await loadImage(photo.src);
  const scale = Math.min(1, MAX_EXPORT_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot render the annotated export.");

  context.drawImage(image, 0, 0, width, height);

  const boxed = detections.filter((detection) => detection.box);
  const fontSize = Math.max(12, Math.round(width * 0.011));
  context.font = `600 ${fontSize}px "IBM Plex Mono", ui-monospace, monospace`;
  context.textBaseline = "middle";

  const labels = boxed.map((detection) => {
    const [x1, y1, x2, y2] = detection.box!;
    const text = `${detection.label.toUpperCase()} ${detection.percent}%`;
    return {
      id: detection.id,
      left: x1 * width,
      top: y1 * height,
      width: (x2 - x1) * width,
      height: (y2 - y1) * height,
      labelWidth: Math.ceil(context.measureText(text).width) + 14,
      labelHeight: fontSize + 10,
      text,
    };
  });

  for (const label of labels) {
    const [x1, y1, x2, y2] = [
      label.left,
      label.top,
      label.left + label.width,
      label.top + label.height,
    ];
    context.fillStyle = "rgba(234, 179, 8, 0.10)";
    context.fillRect(x1, y1, x2 - x1, y2 - y1);
    context.lineWidth = Math.max(3, width * 0.004);
    context.strokeStyle = "#141413";
    context.strokeRect(x1, y1, x2 - x1, y2 - y1);
    context.lineWidth = Math.max(1.5, width * 0.0018);
    context.strokeStyle = "#EAB308";
    context.strokeRect(x1, y1, x2 - x1, y2 - y1);
  }

  const placements = placeLabelRects(labels, width, height);
  for (const label of labels) {
    const placement = placements.get(label.id);
    if (!placement) continue;
    context.fillStyle = "#141413";
    context.fillRect(placement.left, placement.top, label.labelWidth, label.labelHeight);
    context.lineWidth = Math.max(1, width * 0.0009);
    context.strokeStyle = "#EAB308";
    context.strokeRect(placement.left, placement.top, label.labelWidth, label.labelHeight);
    context.fillStyle = "#F5F3EE";
    context.fillText(label.text, placement.left + 7, placement.top + label.labelHeight / 2 + 0.5);
  }

  return toBlob(canvas);
}
