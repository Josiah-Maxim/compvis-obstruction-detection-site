import { AuditError, normalizeEndpoint } from "./analysis";

export type VideoDetection = {
  id: string;
  name: string;
  about: string;
  confidence: number;
  percent: number;
  firstSeen: number;
  lastSeen: number;
  bestTime: number;
  timestamps: number[];
  framesSeen: number;
  maxAtOnce: number;
  size: string;
  position: string;
};

export type VideoClassReport = {
  name: string;
  uniqueObjects: number;
  detectionInstances: number;
  maxAtOnce: number;
  objects: VideoDetection[];
};

export type VideoAnalysis = {
  summary: string;
  count: number;
  uniqueObjectsCount: number;
  detectionInstances: number;
  duration: number;
  framesAnalyzed: number;
  detectionFps: number;
  sourceFps: number;
  sourceResolution: [number, number];
  outputResolution: [number, number];
  classes: VideoClassReport[];
  objects: VideoDetection[];
  videoUrl: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function isAbort(error: unknown) {
  return error instanceof Error && error.name === "AbortError";
}

function uploadVideo(url: string, form: FormData, signal?: AbortSignal, onProgress?: (progress: number) => void) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const cleanup = () => signal?.removeEventListener("abort", onAbort);
    const onAbort = () => xhr.abort();

    xhr.open("POST", url);
    xhr.setRequestHeader("Accept", "application/json");
    xhr.responseType = "text";
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      cleanup();
      let payload: unknown;
      try {
        payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        payload = null;
      }
      const data = asRecord(payload);
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new AuditError(typeof data?.error === "string" ? data.error : `The model endpoint returned HTTP ${xhr.status}.`, "http"));
        return;
      }
      if (!data) {
        reject(new AuditError("The model endpoint returned an invalid response.", "shape"));
        return;
      }
      resolve(data);
    };
    xhr.onerror = () => {
      cleanup();
      reject(new AuditError("Could not reach the model endpoint. Check that it is online and allows this site's origin.", "network"));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new AuditError("Video analysis cancelled.", "aborted"));
    };
    if (signal?.aborted) {
      cleanup();
      reject(new AuditError("Video analysis cancelled.", "aborted"));
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      xhr.send(form);
    } catch (error) {
      cleanup();
      reject(new AuditError(error instanceof Error ? error.message : "Could not upload the video.", "network"));
    }
  });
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
  if (!detection || typeof detection.id !== "string" || typeof detection.name !== "string") {
    throw new AuditError("The video job returned an invalid detection.", "shape");
  }
  return {
    id: detection.id,
    name: detection.name,
    about: typeof detection.about === "string" ? detection.about : "",
    confidence: typeof detection.confidence === "number" ? detection.confidence : 0,
    percent: typeof detection.percent === "number" ? detection.percent : 0,
    firstSeen: typeof detection.first_seen === "number" ? detection.first_seen : 0,
    lastSeen: typeof detection.last_seen === "number" ? detection.last_seen : 0,
    bestTime: typeof detection.best_time === "number" ? detection.best_time : 0,
    timestamps: Array.isArray(detection.timestamps)
      ? detection.timestamps.filter((timestamp): timestamp is number => typeof timestamp === "number")
      : [],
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
  const objects = result.objects.map(parseDetection);
  const classes = Array.isArray(result.classes)
    ? result.classes.flatMap((value): VideoClassReport[] => {
        const group = asRecord(value);
        if (!group || typeof group.name !== "string" || !Array.isArray(group.objects)) return [];
        const objects = group.objects.map(parseDetection);
        return [{
          name: group.name,
          uniqueObjects: typeof group.unique_objects === "number" ? group.unique_objects : group.objects.length,
          detectionInstances: typeof group.detection_instances === "number" ? group.detection_instances : 0,
          maxAtOnce: typeof group.max_at_once === "number"
            ? group.max_at_once
            : objects.reduce((maximum, object) => Math.max(maximum, object.maxAtOnce), 0),
          objects,
        }];
      })
    : [];
  const resolution = (value: unknown): [number, number] =>
    Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === "number")
      ? [value[0], value[1]]
      : [0, 0];
  return {
    summary: typeof result.summary === "string" ? result.summary : "",
    count: typeof result.count === "number" ? result.count : 0,
    uniqueObjectsCount: typeof result.unique_objects_count === "number" ? result.unique_objects_count : objects.length,
    detectionInstances: typeof result.detection_instances === "number" ? result.detection_instances : 0,
    duration: typeof result.duration === "number" ? result.duration : 0,
    framesAnalyzed: typeof result.frames_analyzed === "number" ? result.frames_analyzed : 0,
    detectionFps: typeof result.detection_fps === "number" ? result.detection_fps : 0,
    sourceFps: typeof result.source_fps === "number" ? result.source_fps : 0,
    sourceResolution: resolution(result.source_resolution),
    outputResolution: resolution(result.output_resolution),
    classes,
    objects,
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
  onProgress?: (progress: number | null, status: string) => void,
): Promise<VideoAnalysis> {
  const endpointUrl = normalizeEndpoint(endpoint);
  const form = new FormData();
  form.append("video", file, file.name);
  const submitted = await uploadVideo(endpointUrl, form, signal, (progress) => onProgress?.(progress, "uploading"));

  if (typeof submitted.status_url !== "string") {
    throw new AuditError("The endpoint did not return a video job status URL.", "shape");
  }
  const statusUrl = new URL(submitted.status_url, endpointUrl).toString();
  onProgress?.(0, "queued");
  const cancelServerJob = () => {
    void fetch(statusUrl, { method: "DELETE", headers: { Accept: "application/json" } }).catch((error: unknown) => {
      console.warn("Could not send video-job cancellation request.", error);
    });
  };
  if (signal?.aborted) {
    cancelServerJob();
    throw new AuditError("Video analysis cancelled.", "aborted");
  }
  signal?.addEventListener("abort", cancelServerJob, { once: true });

  try {
    while (true) {
      const status = await requestJson(statusUrl, { headers: { Accept: "application/json" } }, signal);
      const state = typeof status.status === "string" ? status.status : "";
      onProgress?.(
        typeof status.progress === "number" ? Math.min(100, Math.max(0, status.progress)) : null,
        state,
      );

      if (state === "failed") {
        throw new AuditError(typeof status.error === "string" ? status.error : "Video analysis failed.", "http");
      }
      if (state === "cancelled") throw new AuditError("Video analysis cancelled.", "aborted");
      if (state === "done") return parseAnalysis(status.result, statusUrl);
      if (state !== "queued" && state !== "processing" && state !== "cancelling") {
        throw new AuditError("The endpoint returned an unknown video job status.", "shape");
      }
      await waitForNextPoll(signal);
    }
  } finally {
    signal?.removeEventListener("abort", cancelServerJob);
  }
}
