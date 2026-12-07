import { isHighPriority } from "./classes";
import type { AuditBatch, AuditPhoto, CategoryKey, Detection } from "./types";

export const MIN_THRESHOLD = 15;
export const MAX_THRESHOLD = 90;
export const DEFAULT_THRESHOLD = 15;
export const HIGH_PRECISION_PRESET = 35;
export const HIGH_TIER = 40;

export type CategoryFilter = CategoryKey | "all";

export function passesThreshold(detection: Pick<Detection, "percent">, threshold: number) {
  return detection.percent >= threshold;
}

export function visibleDetections(
  detectionList: Detection[],
  threshold: number,
  category: CategoryFilter,
): Detection[] {
  return detectionList
    .filter((detection) => passesThreshold(detection, threshold))
    .filter((detection) => category === "all" || detection.category === category)
    .sort((a, b) => b.percent - a.percent);
}

export function passingCount(photo: AuditPhoto, threshold: number) {
  return photo.detections.filter((detection) => passesThreshold(detection, threshold)).length;
}

export function batchPassingCount(batch: AuditBatch | null, threshold: number) {
  if (!batch) return 0;
  return batch.photos.reduce((total, photo) => total + passingCount(photo, threshold), 0);
}

export function batchHighPriorityCount(batch: AuditBatch | null, threshold: number) {
  if (!batch) return 0;
  return batch.photos.reduce(
    (total, photo) => total + photo.detections.filter((detection) => passesThreshold(detection, threshold) && isHighPriority(detection)).length,
    0,
  );
}

export function categoryCounts(photo: AuditPhoto, threshold: number) {
  const counts: Record<CategoryFilter, number> = {
    all: 0,
    road: 0,
    sidewalk: 0,
    utilities: 0,
    vehicles: 0,
    context: 0,
  };
  for (const detection of photo.detections) {
    if (!passesThreshold(detection, threshold)) continue;
    counts.all += 1;
    counts[detection.category] += 1;
  }
  return counts;
}
