"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Film, RefreshCw, Upload } from "lucide-react";
import { AuditError } from "@/lib/audit/analysis";
import { analyzeVideo, type VideoAnalysis } from "@/lib/audit/video-analysis";
import { formatBytes } from "@/lib/audit/format";

const VIDEO_EXTENSIONS = [".mp4", ".mov", ".avi", ".webm", ".mkv"];
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

type VideoScreenProps = {
  endpoint: string;
  onOpenConnection: () => void;
};

export function VideoScreen({ endpoint, onOpenConnection }: VideoScreenProps) {
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<VideoAnalysis | null>(null);
  const [progress, setProgress] = useState<number | null>(0);
  const [jobStatus, setJobStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [dragging, setDragging] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const resultVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewUrlRef = useRef("");

  const replaceFile = (selected: File | null) => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const nextUrl = selected ? URL.createObjectURL(selected) : "";
    previewUrlRef.current = nextUrl;
    setPreviewUrl(nextUrl);
    setFile(selected);
  };

  useEffect(() => () => {
    controllerRef.current?.abort();
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  const selectFile = (selected: File | undefined) => {
    if (busy) return;
    setAnalysis(null);
    setError(null);
    setProgress(0);
    setJobStatus("");
    if (!selected) {
      replaceFile(null);
      return;
    }
    const extension = `.${selected.name.split(".").pop()?.toLowerCase() ?? ""}`;
    if (!VIDEO_EXTENSIONS.includes(extension)) {
      replaceFile(null);
      setError("Unsupported video type. Use MP4, MOV, AVI, WEBM, or MKV.");
      return;
    }
    if (selected.size > MAX_VIDEO_BYTES) {
      replaceFile(null);
      setError("Video is larger than 100 MB.");
      return;
    }
    replaceFile(selected);
  };

  const startAnalysis = async () => {
    if (!file || busy) return;
    if (!endpoint) {
      onOpenConnection();
      return;
    }

    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setError(null);
    setProgress(0);
    setJobStatus("uploading");
    try {
      const result = await analyzeVideo(file, endpoint, controller.signal, (value, status) => {
        setProgress(value);
        setJobStatus(status);
      });
      setAnalysis(result);
      setJobStatus("done");
    } catch (caught) {
      if (!(caught instanceof AuditError && caught.kind === "aborted")) {
        setError(caught instanceof Error ? caught.message : "Video analysis failed unexpectedly.");
      }
    } finally {
      controllerRef.current = null;
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1400px] px-3 py-8 md:px-6 md:py-12">
      <div className="max-w-3xl">
        <p className="flex items-center gap-2 font-mono text-[11px] font-medium tracking-wider text-slate-600">
          <Film className="h-4 w-4" aria-hidden="true" />
          Single video · Annotated playback
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold leading-tight">Analyze a street video</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          Upload one video up to 100 MB and 60 seconds. The model samples frames, tracks detected objects across the clip, and returns an annotated video.
        </p>
      </div>

      <section className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]" aria-label="Video analysis">
        <div className="space-y-4 border border-slate-200 bg-white p-4 shadow-sm">
          <label
            className={`block cursor-pointer border-2 border-dashed bg-[#f9f8f6] px-4 py-8 text-center transition-colors ${
              dragging ? "border-amber-500 bg-amber-50" : "border-slate-200 hover:border-slate-400"
            }`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              selectFile(event.dataTransfer.files[0]);
            }}
          >
            <input
              type="file"
              accept="video/mp4,video/quicktime,video/x-msvideo,video/webm,.mkv"
              className="sr-only"
              disabled={busy}
              onChange={(event) => {
                selectFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <Upload className="mx-auto h-6 w-6" aria-hidden="true" />
            <strong className="mt-2 block font-display text-lg font-semibold">Choose or drop a video</strong>
            <span className="mt-1 block font-mono text-[11px] text-slate-600">MP4, MOV, AVI, WEBM, or MKV · max 100 MB</span>
          </label>

          {file ? (
            <div className="flex items-center justify-between gap-3 border border-slate-200 bg-[#f9f8f6] px-3 py-2">
              <span className="min-w-0">
                <span className="block truncate font-mono text-xs font-medium">{file.name}</span>
                <span className="block font-mono text-[10px] text-slate-600">{formatBytes(file.size)}</span>
              </span>
              {!busy && !analysis ? (
                <button type="button" onClick={() => selectFile(undefined)} className="font-mono text-[10px] underline">
                  Remove
                </button>
              ) : null}
            </div>
          ) : null}

          {previewUrl && !analysis ? (
            <video src={previewUrl} controls playsInline className="max-h-72 w-full bg-black" aria-label="Selected video preview" />
          ) : null}

          {busy ? (
            <div className="space-y-2" role="status" aria-live="polite" aria-label="Video processing progress">
              <div className="flex justify-between font-mono text-[11px] text-slate-600">
                <span>
                  {jobStatus === "uploading"
                    ? "Uploading video"
                    : jobStatus === "queued"
                      ? "Waiting in queue"
                      : "Analyzing frames"}
                </span>
                <span>{progress === null ? "Progress unavailable" : `${progress}%`}</span>
              </div>
              <div
                className="h-2 overflow-hidden bg-slate-200"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress ?? undefined}
                aria-valuetext={progress === null ? "Processing; duration metadata is unavailable" : `${progress}%`}
              >
                <div
                  className={`h-full bg-amber-400 transition-[width] ${progress === null ? "audit-sweep w-1/3" : ""}`}
                  style={progress === null ? undefined : { width: `${progress}%` }}
                />
              </div>
              <button
                type="button"
                onClick={() => controllerRef.current?.abort()}
                className="font-mono text-[10px] uppercase tracking-wide text-slate-600 underline underline-offset-2 hover:text-slate-900"
              >
                Cancel processing
              </button>
            </div>
          ) : null}

          {error ? (
            <div className="border-l-4 border-signal bg-signal/5 px-3 py-2" role="alert">
              <p className="flex items-center gap-1.5 font-mono text-[11px] font-medium text-signal">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Video analysis failed
              </p>
              <p className="mt-1 text-xs text-slate-900">{error}</p>
              <button type="button" onClick={onOpenConnection} className="mt-2 font-mono text-[10px] underline">
                Check endpoint settings
              </button>
            </div>
          ) : null}

          {analysis ? (
            <button
              type="button"
              onClick={() => {
                setAnalysis(null);
                replaceFile(null);
                setProgress(0);
                setJobStatus("");
              }}
              className="inline-flex items-center gap-2 border border-slate-300 px-3 py-2 font-mono text-[11px] uppercase tracking-wide hover:bg-slate-100"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Analyze another video
            </button>
          ) : (
            <button
              type="button"
              disabled={!file || busy}
              onClick={startAnalysis}
              className="w-full border-2 border-slate-900 bg-slate-900 px-4 py-3 font-mono text-xs font-semibold uppercase tracking-wide text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? "Processing video…" : "Analyze video"}
            </button>
          )}
        </div>

        {analysis ? (
          <section className="min-w-0 border border-slate-200 bg-white shadow-sm" aria-label="Video analysis results">
            <div className="border-b border-slate-200 px-4 py-3">
              <p className="font-mono text-[10px] uppercase tracking-wider text-slate-600">Annotated result</p>
              <h2 className="mt-1 font-display text-xl font-semibold">
                {analysis.detectionInstances} sampled-frame detection instances · {analysis.uniqueObjectsCount} estimated track IDs
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                {formatTime(analysis.duration)} · {analysis.framesAnalyzed} frames analyzed
                {analysis.sourceFps ? ` · source ${analysis.sourceFps} FPS` : ""}
                {analysis.detectionFps ? ` · ${analysis.detectionFps} detection FPS` : ""}
                {analysis.outputResolution[0] ? ` · ${analysis.outputResolution[0]}×${analysis.outputResolution[1]}` : ""}
              </p>
              <p className="mt-2 text-[11px] leading-relaxed text-amber-900">
                Track IDs are estimates and may split or merge physical objects. These are model detections, not confirmed obstructions; review the video and context before acting.
              </p>
              <p className="mt-1 text-[10px] text-slate-500">The annotated MP4 preserves source timing; audio is not included.</p>
            </div>
            <video
              ref={resultVideoRef}
              src={analysis.videoUrl}
              controls
              playsInline
              className="max-h-[520px] w-full bg-black"
              aria-label="Annotated video with detection evidence"
            />
            <div className="max-h-72 divide-y divide-slate-200 overflow-y-auto">
              {analysis.classes.length ? analysis.classes.map((group) => (
                <section key={group.name} className="border-b border-slate-200 last:border-b-0">
                  <header className="sticky top-0 flex items-center justify-between gap-2 bg-[#f9f8f6] px-4 py-2">
                    <h3 className="font-display font-semibold">{group.name}</h3>
                    <span className="font-mono text-[10px] text-slate-600">
                      {group.detectionInstances} sampled instances · {group.uniqueObjects} estimated tracks · peak {group.maxAtOnce} in a sampled frame
                    </span>
                  </header>
                  {group.objects.map((object) => (
                    <article key={object.id} className="border-t border-slate-100 px-4 py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h4 className="font-display font-medium">{object.name} · {object.id}</h4>
                        <span className="font-mono text-xs">{object.percent}% max confidence</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">{object.about}</p>
                      <p className="mt-2 font-mono text-[10px] uppercase tracking-wide text-slate-600">
                        Seen {formatTime(object.firstSeen)}–{formatTime(object.lastSeen)} · {object.framesSeen} sampled frames
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const video = resultVideoRef.current;
                          if (!video) return;
                          video.currentTime = object.bestTime;
                          void video.play().catch(() => undefined);
                        }}
                        className="mt-2 border border-slate-300 px-2 py-1 font-mono text-[10px] uppercase tracking-wide hover:bg-slate-100"
                        aria-label={`Play annotated evidence at ${formatTime(object.bestTime)} for ${object.name}`}
                      >
                        View evidence · {formatTime(object.bestTime)}
                      </button>
                    </article>
                  ))}
                </section>
              )) : analysis.objects.length ? analysis.objects.map((object) => (
                <article key={object.id} className="px-4 py-3">
                  <h3 className="font-display font-semibold">{object.name} · {object.percent}%</h3>
                  <p className="font-mono text-[10px] text-slate-600">
                    Seen {formatTime(object.firstSeen)}–{formatTime(object.lastSeen)}
                  </p>
                </article>
              )) : (
                <p className="px-4 py-5 text-sm text-slate-600">No objects were detected in the analyzed frames.</p>
              )}
            </div>
          </section>
        ) : null}
      </section>
    </div>
  );
}
