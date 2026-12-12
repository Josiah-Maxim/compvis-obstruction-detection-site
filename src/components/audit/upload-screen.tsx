"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowUpRight, ImagePlus, PlugZap, Trash2, Upload } from "lucide-react";
import { ClassLegend } from "@/components/audit/class-legend";
import { validateSelection, MAX_FILE_MB, MAX_FILES, MAX_TOTAL_MB } from "@/lib/audit/analysis";
import { formatBytes } from "@/lib/audit/format";
import type { PreparedFile, UploadIssue } from "@/lib/audit/types";
import { cn } from "@/lib/utils";

type UploadScreenProps = {
  endpoint: string;
  error: string | null;
  busy: boolean;
  onAnalyze: (files: File[]) => void;
  onSample: () => void;
  onOpenConnection: () => void;
};

const METHOD = [
  { title: "Upload a batch", body: "Select up to 10 street photos (JPG, PNG, or WEBP). Images are validated locally before being dispatched to the Flask inference endpoint." },
  { title: "Read the ledger", body: "Each model detection is mapped with normalized coordinates, spatial position, and confidence score. Use the threshold slider and category tabs to review potential obstruction candidates." },
  { title: "File the report", body: "Export a ZIP archive containing bounding-box renders and a structured CSV log, or generate a formatted inspection sheet for documentation." },
];

export function UploadScreen({ endpoint, error, busy, onAnalyze, onSample, onOpenConnection }: UploadScreenProps) {
  const [files, setFiles] = useState<PreparedFile[]>([]);
  const [issues, setIssues] = useState<UploadIssue[]>([]);
  const [dragging, setDragging] = useState(false);
  const [needsEndpoint, setNeedsEndpoint] = useState(false);
  const urlsRef = useRef<string[]>([]);

  useEffect(
    () => () => {
      urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      urlsRef.current = [];
    },
    [],
  );

  const addFiles = (incoming: File[]) => {
    setNeedsEndpoint(false);
    const fresh = incoming.filter(
      (file) =>
        !files.some(
          (existing) =>
            existing.file.name === file.name &&
            existing.file.size === file.size &&
            existing.file.lastModified === file.lastModified,
        ),
    );
    const alreadyBytes = files.reduce((sum, item) => sum + item.file.size, 0);
    const { accepted, issues: rejected } = validateSelection(fresh, files.length, alreadyBytes);
    const prepared = accepted.map((file) => {
      const url = URL.createObjectURL(file);
      urlsRef.current.push(url);
      return { file, url };
    });
    setFiles((current) => [...current, ...prepared]);
    setIssues(rejected);
  };

  const removeFile = (url: string) => {
    URL.revokeObjectURL(url);
    urlsRef.current = urlsRef.current.filter((item) => item !== url);
    setFiles((current) => current.filter((item) => item.url !== url));
    setIssues([]);
  };

  const submit = () => {
    if (!files.length) return;
    if (!endpoint) {
      setNeedsEndpoint(true);
      onOpenConnection();
      return;
    }
    onAnalyze(files.map((item) => item.file));
  };

  const totalBytes = files.reduce((sum, item) => sum + item.file.size, 0);

  return (
    <>
      <section className="paper-grid border-b border-slate-200" aria-labelledby="audit-heading">
        <div className="mx-auto grid max-w-[1400px] gap-8 px-3 py-8 md:px-6 md:py-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12 lg:py-14">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <span className="hazard-underline h-1.5 w-14" aria-hidden="true" />
              <p className="font-mono text-[11px] font-medium tracking-wider text-slate-600">YOLO-Based Computer Vision · Roadway & Sidewalk Inspection</p>
            </div>

            <h1 id="audit-heading" className="mt-5 max-w-[22ch] font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl lg:text-[42px]">
              Automated Roadside Obstruction Detection
            </h1>

            <p className="mt-5 max-w-[58ch] text-[15px] leading-relaxed text-slate-600 md:text-base">
              Upload a batch of street photos. ROADS outlines vehicles, people, signs and public infrastructure, scores model detections, and
              files the batch as an audit ledger you can filter, print and export.
            </p>

            <dl className="mt-8 grid border-y border-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-rule">
              <div className="py-3 sm:px-4 sm:first:pl-0">
                <dt className="font-mono text-[11px] font-medium tracking-wide text-slate-600">Detector</dt>
                <dd className="mt-1 font-display text-base font-semibold leading-tight">Custom YOLO (.pt) · Multi-class road & sidewalk</dd>
              </div>
              <div className="border-t border-slate-200 py-3 sm:border-t-0 sm:px-4">
                <dt className="font-mono text-[11px] font-medium tracking-wide text-slate-600">Batch size</dt>
                <dd className="mt-1 font-display text-base font-semibold leading-tight">01–{MAX_FILES} photos · {MAX_FILE_MB} MB each · {MAX_TOTAL_MB} MB total</dd>
              </div>
              <div className="border-t border-slate-200 py-3 sm:border-t-0 sm:px-4">
                <dt className="font-mono text-[11px] font-medium tracking-wide text-slate-600">Review</dt>
                <dd className="mt-1 font-display text-base font-semibold leading-tight">Confidence threshold · Category filter · CSV / PDF</dd>
              </div>
            </dl>

            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[11px] font-medium tracking-wide text-slate-600">
              <span>Local inference via Flask API</span>
              <span aria-hidden="true">/</span>
              <span>Normalized bounding-box overlay</span>
              <span aria-hidden="true">/</span>
              <span>Exportable CSV & annotated ZIP</span>
            </div>
          </div>

          <div className="min-w-0">
            <div className="border border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm shadow-sm">
              <div className="hazard-stripes h-2.5 border-b border-slate-200" aria-hidden="true" />
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2">
                <span className="font-mono text-[11px] font-medium tracking-wide">Batch Inference</span>
                <span className="font-mono text-[11px] font-medium tracking-[0.12em] text-slate-600">YOLOv8 / PyTorch</span>
              </div>

              <div className="space-y-3 p-4">
                <label
                  className={cn(
                    "block cursor-pointer border-2 border-dashed border-slate-200-soft bg-[#f9f8f6] px-4 py-6 text-center transition-colors hover:border-slate-200 hover:bg-amber-500/10 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink",
                    dragging && "border-slate-200 bg-amber-500/15",
                  )}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    addFiles(Array.from(event.dataTransfer.files));
                  }}
                >
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={busy}
                    onChange={(event) => {
                      addFiles(Array.from(event.target.files ?? []));
                      event.target.value = "";
                    }}
                  />
                  <Upload className="mx-auto h-6 w-6" aria-hidden="true" />
                  <strong className="mt-2 block font-display text-lg font-semibold leading-tight">Select street photos to analyze</strong>
                  <span className="mt-1 block font-mono text-[11px] font-medium tracking-[0.12em] text-slate-600">
                    Up to {MAX_FILES} · JPG, PNG or WEBP · {MAX_FILE_MB} MB each
                  </span>
                </label>

                {files.length ? (
                  <div>
                    <div className="flex items-center justify-between font-mono text-[11px] font-medium tracking-[0.12em] text-slate-600">
                      <span>
                        {files.length} of {MAX_FILES} selected
                      </span>
                      <span className="flex items-center gap-2">
                        {formatBytes(totalBytes)}
                        <button
                          type="button"
                          onClick={() => {
                            files.forEach((item) => URL.revokeObjectURL(item.url));
                            urlsRef.current = [];
                            setFiles([]);
                            setIssues([]);
                          }}
                          className="border border-transparent px-1 uppercase tracking-[0.1em] text-slate-600 underline decoration-ink/30 underline-offset-2 transition-colors hover:border-slate-200 hover:text-slate-900"
                        >
                          Clear all
                        </button>
                      </span>
                    </div>
                    <ul className="mt-1.5 max-h-44 space-y-1 overflow-y-auto pr-1">
                      {files.map((item) => (
                        <li key={item.url} className="flex items-center gap-2 border border-slate-200 bg-[#f9f8f6] p-1.5">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={item.url} alt="" className="shrink-0 border border-slate-200 object-cover h-32 w-44 object-cover border border-slate-200 shrink-0" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-mono text-[10px] leading-tight">{item.file.name}</span>
                            <span className="block font-mono text-[9px] leading-tight text-slate-600">{formatBytes(item.file.size)}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => removeFile(item.url)}
                            className="border border-transparent p-1 text-slate-600 transition-colors hover:border-slate-200 hover:bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm hover:text-slate-900"
                            aria-label={`Remove ${item.file.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {issues.length ? (
                  <ul className="border-l-4 border-signal bg-signal/5 px-3 py-2" aria-live="polite">
                    {issues.slice(0, 5).map((issue) => (
                      <li key={`${issue.name}-${issue.reason}`} className="text-[11px] leading-snug text-slate-900">
                        <span className="font-mono text-[11px] font-medium tracking-[0.08em] text-signal">Skipped</span>{" "}
                        <span className="font-medium">{issue.name}</span> — {issue.reason}
                      </li>
                    ))}
                  </ul>
                ) : null}

                {error ? (
                  <div className="border-l-4 border-signal bg-signal/5 px-3 py-2" role="alert">
                    <p className="flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-wide text-signal">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      Model request failed
                    </p>
                    <p className="mt-1 text-[11px] leading-snug text-slate-900">{error}</p>
                    <button
                      type="button"
                      onClick={onOpenConnection}
                      className="mt-1.5 inline-flex items-center gap-1 font-mono text-[11px] font-medium tracking-[0.12em] text-slate-900 underline decoration-ink/40 underline-offset-2 hover:decoration-ink"
                    >
                      Open connection settings <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                ) : null}

                {needsEndpoint && !error ? (
                  <p className="border-l-4 border-hazard-dark bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-slate-900" role="alert">
                    No model endpoint is connected yet. Save one in the connection panel, or inspect the interface with the sample audit below.
                  </p>
                ) : null}

                <button
                  type="button"
                  onClick={submit}
                  disabled={!files.length || busy}
                  className="w-full border-2 border-slate-200 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm px-4 py-3 font-mono text-[11px] font-medium uppercase tracking-wide text-slate-900 shadow-sm transition-[background-color,box-shadow,transform] hover:bg-[#f5c518] active:translate-x-[2px] active:translate-y-[2px] active:shadow-sm disabled:cursor-not-allowed disabled:border-slate-200/30 disabled:bg-rule/40 disabled:text-slate-900/40 disabled:shadow-none"
                >
                  {busy ? "Running analysis…" : `Run detection${files.length ? ` · ${files.length}` : ""}`}
                </button>

                <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex shrink-0 -space-x-2" aria-hidden="true">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/samples/field-audit-01.jpg" alt="" width={40} height={28} className="h-7 w-10 border border-slate-200 object-cover" />
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/samples/field-audit-02.jpg" alt="" width={40} height={28} className="h-7 w-10 border border-slate-200 object-cover" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] font-medium tracking-[0.1em] text-slate-600">Sample dataset</p>
                      <button
                        type="button"
                        onClick={onSample}
                        className="inline-flex items-center gap-1 font-mono text-[11px] font-medium tracking-[0.1em] text-slate-900 underline decoration-ink/40 underline-offset-2 hover:decoration-hazard-dark"
                      >
                        Load sample street batch
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenConnection}
                    className="inline-flex shrink-0 items-center gap-1.5 border border-slate-200 bg-[#f9f8f6] px-2.5 py-1.5 font-mono text-[11px] font-medium tracking-[0.1em] transition-colors hover:bg-ink hover:text-paper"
                    title={endpoint ? "Model endpoint saved" : "No model endpoint saved"}
                  >
                    <PlugZap className="h-3 w-3" aria-hidden="true" />
                    {endpoint ? "Endpoint saved" : "Connect model"}
                  </button>
                </div>

                <p className="flex items-start gap-1.5 font-mono text-[8px] uppercase leading-relaxed tracking-[0.08em] text-slate-600">
                  <ImagePlus className="mt-px h-3 w-3 shrink-0" aria-hidden="true" />
                  Files are sent only to the model endpoint you configure. This page does not store them.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-b border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm" aria-labelledby="method-title">
        <div className="mx-auto grid max-w-[1400px] gap-6 px-3 py-8 md:grid-cols-[280px_1fr] md:px-6">
          <div>
            <p className="font-mono text-[11px] font-medium tracking-wider text-slate-600">Pipeline</p>
            <h2 id="method-title" className="mt-1 font-display text-2xl font-bold leading-tight md:text-3xl">
              How the detection pipeline works
            </h2>
          </div>
          <ol className="divide-y divide-rule border-y border-slate-200">
            {METHOD.map((step, index) => (
              <li key={step.title} className="grid gap-1 py-3 sm:grid-cols-[48px_170px_1fr] sm:items-baseline">
                <span className="font-mono text-[10px] tabular text-slate-600">{String(index + 1).padStart(2, "0")}</span>
                <span className="font-display text-base font-semibold leading-tight">{step.title}</span>
                <span className="text-[13px] leading-relaxed text-slate-600">{step.body}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <ClassLegend />
    </>
  );
}
