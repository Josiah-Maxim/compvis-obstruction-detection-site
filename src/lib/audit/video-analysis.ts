import { AuditError, normalizeEndpoint } from "./analysis";

export type VideoDetection = {
  name: string;
  about: string;
  confidence: number;
  percent: number;
  firstSeen: number;
  lastSeen: number;
  bestTime: number;
  framesSeen: number;
  maxAtOnce: number;
  size: string;
  position: string;
};

export type VideoAnalysis = {
  summary: string;
  count: number;
  duration: number;
  framesAnalyzed: number;
  objects: VideoDetection[];
  videoUrl: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function isAbort(error: unknown) {
  return error instanceof Error && error.name === "AbortError";
}

async function requestJson(url: string, init: RequestInit, signal?: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal });
  } catch (error) {
    if (isAbort(error)) throw new AuditError("Video analysis cancelled.", "aborted");
    throw new AuditError("Could not reach the model endpoint. Check that it is online and allows this site's origin.", "network");
  }

  const text = await response.text();
  let payload: unknown;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  const data = asRecord(payload);

  if (!response.ok) {
    const message = typeof data?.error === "string" ? data.error : `The model endpoint returned HTTP ${response.status}.`;
    throw new AuditError(message, "http");
  }
  if (!data) throw new AuditError("The model endpoint returned an invalid response.", "shape");
  return data;
}

function parseDetection(value: unknown): VideoDetection {
  const detection = asRecord(value);
  if (!detection || typeof detection.name !== "string") {
    throw new AuditError("The video job returned an invalid detection.", "shape");
  }
  return {
    name: detection.name,
    about: typeof detection.about === "string" ? detection.about : "",
    confidence: typeof detection.confidence === "number" ? detection.confidence : 0,
    percent: typeof detection.percent === "number" ? detection.percent : 0,
    firstSeen: typeof detection.first_seen === "number" ? detection.first_seen : 0,
    lastSeen: typeof detection.last_seen === "number" ? detection.last_seen : 0,
    bestTime: typeof detection.best_time === "number" ? detection.best_time : 0,
    framesSeen: typeof detection.frames_seen === "number" ? detection.frames_seen : 0,
    maxAtOnce: typeof detection.max_at_once === "number" ? detection.max_at_once : 0,
    size: typeof detection.size === "string" ? detection.size : "unknown",
    position: typeof detection.position === "string" ? detection.position : "unknown",
  };
}

function parseAnalysis(value: unknown, statusUrl: string): VideoAnalysis {
  const result = asRecord(value);
  if (!result || !Array.isArray(result.objects) || typeof result.video_url !== "string") {
    throw new AuditError("The video job completed with an invalid result.", "shape");
  }
  return {
    summary: typeof result.summary === "string" ? result.summary : "",
    count: typeof result.count === "number" ? result.count : 0,
    duration: typeof result.duration === "number" ? result.duration : 0,
    framesAnalyzed: typeof result.frames_analyzed === "number" ? result.frames_analyzed : 0,
    objects: result.objects.map(parseDetection),
    videoUrl: new URL(result.video_url, statusUrl).toString(),
  };
}

function waitForNextPoll(signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AuditError("Video analysis cancelled.", "aborted"));
      return;
    }
    const timeout = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, 750);
    const onAbort = () => {
      window.clearTimeout(timeout);
      reject(new AuditError("Video analysis cancelled.", "aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function analyzeVideo(
  file: File,
  endpoint: string,
  signal?: AbortSignal,
  onProgress?: (progress: number, status: string) => void,
): Promise<VideoAnalysis> {
  const endpointUrl = normalizeEndpoint(endpoint);
  const form = new FormData();
  form.append("video", file, file.name);
  const submitted = await requestJson(endpointUrl, { method: "POST", body: form, headers: { Accept: "application/json" } }, signal);

  if (typeof submitted.status_url !== "string") {
    throw new AuditError("The endpoint did not return a video job status URL.", "shape");
  }
  const statusUrl = new URL(submitted.status_url, endpointUrl).toString();

  while (true) {
    const status = await requestJson(statusUrl, { headers: { Accept: "application/json" } }, signal);
    const state = typeof status.status === "string" ? status.status : "";
    if (typeof status.progress === "number") onProgress?.(Math.min(100, Math.max(0, status.progress)), state);

    if (state === "failed") {
      throw new AuditError(typeof status.error === "string" ? status.error : "Video analysis failed.", "http");
    }
    if (state === "done") return parseAnalysis(status.result, statusUrl);
    if (state !== "queued" && state !== "processing") {
      throw new AuditError("The endpoint returned an unknown video job status.", "shape");
    }
    await waitForNextPoll(signal);
  }
}
