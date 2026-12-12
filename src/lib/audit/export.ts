import { renderAnnotatedPhoto } from "./annotate";
import { CATEGORY_LABEL } from "./classes";
import { passingCount } from "./filter";
import { fileStem } from "./format";
import { buildZip, type ZipEntry } from "./zip";
import type { AuditBatch } from "./types";

const csvCell = (value: string | number) => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function buildManifestCsv(batch: AuditBatch, threshold: number) {
  const lines = [
    ["report_no", "stamped_at", "source", "photo", "index", "class", "category", "confidence_pct", "tier", "location", "size", "box"]
      .join(","),
  ];

  batch.photos.forEach((photo) => {
    const rows = photo.detections
      .filter((detection) => detection.percent >= threshold)
      .sort((a, b) => b.percent - a.percent);
    rows.forEach((detection, index) => {
      lines.push(
        [
          csvCell(batch.reportNo),
          csvCell(batch.stampedAt),
          csvCell(batch.source),
          csvCell(photo.name),
          index + 1,
          csvCell(detection.label),
          csvCell(CATEGORY_LABEL[detection.category]),
          detection.percent,
          detection.percent >= 40 ? "HIGH" : "VERIFY",
          csvCell(detection.position),
          csvCell(detection.size),
          detection.box ? detection.box.map((value) => value.toFixed(4)).join(";") : "",
        ].join(","),
      );
    });
  });

  return lines.join("\n");
}

function buildReadme(batch: AuditBatch, threshold: number) {
  const total = batch.photos.reduce((sum, photo) => sum + passingCount(photo, threshold), 0);
  return [
    "ROADS — MUNICIPAL FIELD AUDIT",
    `Report number: ${batch.reportNo}`,
    `Analyzed: ${batch.stampedAt}`,
    `Source: ${batch.source === "sample" ? "SAMPLE BATCH — illustrative detections, not produced by the connected model" : "Live model response"}`,
    `Confidence floor: ${threshold}%`,
    `Photos: ${batch.photos.length}`,
    `Detections above floor: ${total}`,
    "Detections are model-generated candidates, not confirmed accessibility findings.",
    "",
    "Each annotated JPEG corresponds to one photo in the batch, in order.",
    `The detection table is in ${batch.reportNo}-detections.csv.`,
    "",
    "Model output can be wrong. Have a person confirm anything important before acting on it.",
  ].join("\n");
}

export async function buildExportZip(batch: AuditBatch, threshold: number, onProgress?: (done: number, total: number) => void) {
  const entries: ZipEntry[] = [];
  const total = batch.photos.length;

  for (let index = 0; index < batch.photos.length; index += 1) {
    const photo = batch.photos[index];
    const detections = photo.detections.filter((detection) => detection.percent >= threshold);
    const blob = await renderAnnotatedPhoto(photo, detections);
    const buffer = new Uint8Array(await blob.arrayBuffer());
    entries.push({ name: `${String(index + 1).padStart(2, "0")}_${fileStem(photo.name)}_audit.jpg`, data: buffer });
    onProgress?.(index + 1, total);
  }

  entries.push({
    name: `${batch.reportNo}-detections.csv`,
    data: new TextEncoder().encode(buildManifestCsv(batch, threshold)),
  });
  entries.push({ name: "README.txt", data: new TextEncoder().encode(buildReadme(batch, threshold)) });

  return buildZip(entries);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function zipFilename(batch: AuditBatch) {
  return `kopal_kopal_${batch.reportNo.replace(/[^A-Za-z0-9_-]+/g, "_")}.zip`;
}
