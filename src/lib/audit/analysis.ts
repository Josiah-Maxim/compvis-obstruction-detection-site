import { buildDetection } from "./classes";
import { makeReportNo, makeStamp } from "./format";
import type { AnalysisResult, RawPhoto, UploadIssue } from "./types";

export const MAX_FILES = 10;
export const MAX_FILE_MB = 10;
export const MAX_TOTAL_MB = 60;
export const ALLOWED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];

const EXTENSIONS = ALLOWED_EXTENSIONS.join(", ");

export class AuditError extends Error {
  kind: "config" | "network" | "http" | "shape" | "aborted";

  constructor(message: string, kind: AuditError["kind"] = "network") {
    super(message);
    this.name = "AuditError";
    this.kind = kind;
  }
}

function hasAllowedExtension(name: string) {
  const lower = name.toLowerCase();
  return ALLOWED_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

/** Filters a drop/picker selection down to files the model can accept, with reasons. */
export function validateSelection(candidates: File[], alreadySelected = 0, alreadyBytes = 0) {
  const accepted: File[] = [];
  const issues: UploadIssue[] = [];
  let total = alreadyBytes;

  for (const file of candidates) {
    if (!file.type.startsWith("image/") && !hasAllowedExtension(file.name)) {
      issues.push({ name: file.name, reason: `Unsupported file type. Use ${EXTENSIONS}.` });
      continue;
    }
    if (file.type && !["image/jpeg", "image/png", "image/webp"].includes(file.type) && !hasAllowedExtension(file.name)) {
      issues.push({ name: file.name, reason: `Unsupported file type. Use ${EXTENSIONS}.` });
      continue;
    }
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      issues.push({ name: file.name, reason: `Larger than ${MAX_FILE_MB} MB per photo.` });
      continue;
    }
    if (alreadySelected + accepted.length >= MAX_FILES) {
      issues.push({ name: file.name, reason: `Batch limit is ${MAX_FILES} photos.` });
      continue;
    }
    const nextTotal = total + file.size;
    if (nextTotal > MAX_TOTAL_MB * 1024 * 1024) {
      issues.push({ name: file.name, reason: `Batch limit is ${MAX_TOTAL_MB} MB in total.` });
      continue;
    }
    total = nextTotal;
    accepted.push(file);
  }

  return { accepted, issues };
}

type ServerObject = {
  name?: string;
  label?: string;
  class?: string;
  about?: string;
  percent?: number;
  confidence?: number;
  score?: number;
  box?: number[];
  size?: string;
  position?: string;
};

type ServerPhoto = {
  name?: string;
  filename?: string;
  objects?: ServerObject[];
  detections?: ServerObject[];
};

export function normalizeEndpoint(endpoint: string) {
  const trimmed = endpoint.trim();
  if (!trimmed) throw new AuditError("No model endpoint is connected yet.", "config");
  let url: URL;
  try {
    // A path such as "/analyze" is resolved against the page origin, which is
    // how the site is wired when Flask serves both the build and the API.
    url = trimmed.startsWith("/")
      ? new URL(trimmed, typeof window === "undefined" ? "https://invalid.local" : window.location.origin)
      : new URL(trimmed);
  } catch {
    throw new AuditError("That endpoint is not a valid URL. Include https:// and the full path.", "config");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new AuditError("The endpoint must start with https:// (or http:// for local testing).", "config");
  }
  return url.toString();
}

function normalizeSkipped(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (Array.isArray(entry) && typeof entry[0] === "string") {
      return [{ name: entry[0], reason: String(entry[1] ?? "Not analyzed.") }];
    }
    if (entry && typeof entry === "object" && "name" in entry) {
      const item = entry as { name?: unknown; reason?: unknown };
      return [{ name: String(item.name ?? "Photo"), reason: String(item.reason ?? "Not analyzed.") }];
    }
    return [];
  });
}

function normalizePhotos(payload: unknown): RawPhoto[] {
  const list = Array.isArray(payload) ? payload : [];
  return list.map((item, index) => {
    const photo = (item ?? {}) as ServerPhoto;
    const objects = Array.isArray(photo.objects) ? photo.objects : Array.isArray(photo.detections) ? photo.detections : [];
    return {
      name: typeof photo.name === "string" ? photo.name : typeof photo.filename === "string" ? photo.filename : `Photo ${index + 1}`,
      detections: objects.map((object) => {
        const score =
          typeof object.percent === "number"
            ? object.percent
            : typeof object.confidence === "number"
              ? object.confidence
              : typeof object.score === "number"
                ? object.score
                : 0;
        return buildDetection({
          name: object.name || object.label || object.class || "Unknown object",
          about: object.about,
          percent: score,
          box: object.box,
          size: object.size,
          position: object.position,
        });
      }),
    };
  });
}

/**
 * Sends the batch to the configured model endpoint and normalizes its response.
 * The endpoint receives the same multipart `image` fields as the original form.
 */
export async function analyzeFiles(files: File[], endpoint: string, signal?: AbortSignal): Promise<AnalysisResult> {
  const url = normalizeEndpoint(endpoint);
  const form = new FormData();
  for (const file of files) form.append("image", file, file.name);

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      body: form,
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (error) {
    if ((error as Error)?.name === "AbortError") {
      throw new AuditError("Analysis cancelled.", "aborted");
    }
    throw new AuditError(
      "Could not reach the model endpoint. Check that it is online, uses HTTPS, and allows this site's origin.",
      "network",
    );
  }

  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const serverError =
      payload && typeof payload === "object" && typeof (payload as { error?: unknown }).error === "string"
        ? (payload as { error: string }).error
        : null;
    throw new AuditError(
      serverError ||
        `The model endpoint returned HTTP ${response.status}. ${payload ? "Check the server log for the failed request." : "It did not return JSON — confirm the Accept: application/json branch is installed."}`,
      "http",
    );
  }

  if (!payload || typeof payload !== "object") {
    throw new AuditError(
      "The endpoint responded, but not with JSON. Install the JSON branch so it returns photos and detections instead of the HTML page.",
      "shape",
    );
  }

  const data = payload as {
    error?: unknown;
    report_no?: unknown;
    stamped_at?: unknown;
    photos?: unknown;
    results?: unknown;
    skipped?: unknown;
  };

  const photos = normalizePhotos(data.photos ?? data.results);
  const skipped = normalizeSkipped(data.skipped);
  if (typeof data.error === "string" && data.error.trim() && photos.length === 0) {
    throw new AuditError(data.error, "shape");
  }
  if (photos.length === 0) {
    const reason = skipped.length
      ? skipped.map((item) => `${item.name}: ${item.reason}`).join(" ")
      : "The endpoint returned no photos. Confirm it received at least one `image` field.";
    throw new AuditError(reason, "shape");
  }

  return {
    reportNo: typeof data.report_no === "string" && data.report_no.trim() ? data.report_no : makeReportNo(),
    stampedAt: typeof data.stamped_at === "string" && data.stamped_at.trim() ? data.stamped_at : makeStamp(),
    source: "live",
    photos,
    skipped,
  };
}

export { EXTENSIONS };
