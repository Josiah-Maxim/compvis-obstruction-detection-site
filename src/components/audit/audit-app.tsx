"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { AnalysisOverlay } from "@/components/audit/analysis-overlay";
import { CommandHeader } from "@/components/audit/command-header";
import { ConnectionDialog } from "@/components/audit/connection-dialog";
import { FieldFooter } from "@/components/audit/field-footer";
import { PrintSheet } from "@/components/audit/print-sheet";
import { UploadScreen } from "@/components/audit/upload-screen";
import { useModelEndpoint } from "@/hooks/use-model-endpoint";
import { analyzeFiles, AuditError } from "@/lib/audit/analysis";
import { buildExportZip, downloadBlob, zipFilename } from "@/lib/audit/export";
import {
  batchHighPriorityCount,
  batchPassingCount,
  DEFAULT_THRESHOLD,
  MIN_THRESHOLD,
} from "@/lib/audit/filter";
import { SAMPLE_BATCH } from "@/lib/audit/sample-batch";
import type { AuditBatch, AuditPhoto } from "@/lib/audit/types";

const BatchWorkspace = dynamic(
  () => import("@/components/audit/batch-workspace").then((module) => module.BatchWorkspace),
  {
    loading: () => (
      <div className="mx-auto max-w-[1600px] px-3 py-8 md:px-6" role="status">
        Loading audit results...
      </div>
    ),
  },
);

const VideoScreen = dynamic(
  () => import("@/components/audit/video-screen").then((module) => module.VideoScreen),
  {
    loading: () => (
      <div className="mx-auto max-w-[1400px] px-3 py-8 md:px-6" role="status">
        Loading video analysis...
      </div>
    ),
  },
);

function endpointHost(endpoint: string) {
  try {
    return new URL(endpoint).host;
  } catch {
    return endpoint;
  }
}

export function AuditApp() {
  const { endpoint, saveEndpoint } = useModelEndpoint();
  const [batch, setBatch] = useState<AuditBatch | null>(null);
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzingCount, setAnalyzingCount] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [uploadMode, setUploadMode] = useState<"photos" | "video">("photos");

  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);
  const batchUrlsRef = useRef<string[]>([]);
  const runIdRef = useRef(0);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (timerRef.current) window.clearInterval(timerRef.current);
      batchUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );

  const releaseBatchUrls = useCallback(() => {
    batchUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    batchUrlsRef.current = [];
  }, []);

  const stopAnalysisUi = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    setAnalyzing(false);
    setElapsed(0);
  };

  const runAnalysis = async (files: File[]) => {
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    setError(null);
    setAnalyzingCount(files.length);
    setAnalyzing(true);
    setElapsed(0);

    const controller = new AbortController();
    abortRef.current = controller;
    const started = Date.now();
    timerRef.current = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 500);

    try {
      const result = await analyzeFiles(files, endpoint, controller.signal);
      if (runId !== runIdRef.current) return;
      const createdUrls: string[] = [];
      const photos = result.photos
        .map((raw, index) => {
          const matched = files.find((file) => file.name === raw.name) ?? files[index];
          if (!matched) return null;
          const src = URL.createObjectURL(matched);
          createdUrls.push(src);
          const id = `live-${Date.now()}-${index}`;
          return {
            id,
            name: matched.name,
            src,
            detections: raw.detections.map((detection, detectionIndex) => ({ ...detection, id: `${id}-${detectionIndex}` })),
          } satisfies AuditPhoto;
        })
        .filter((photo): photo is AuditPhoto => Boolean(photo));

      if (!photos.length) {
        createdUrls.forEach((url) => URL.revokeObjectURL(url));
        throw new AuditError("None of the returned photos matched the files in this batch.", "shape");
      }

      releaseBatchUrls();
      batchUrlsRef.current = createdUrls;
      setBatch({
        reportNo: result.reportNo,
        stampedAt: result.stampedAt,
        source: "live",
        photos,
        skipped: result.skipped,
      });
      setThreshold(DEFAULT_THRESHOLD);
      window.scrollTo({ top: 0, behavior: "auto" });
    } catch (caught) {
      if (runId !== runIdRef.current) return;
      const aborted = caught instanceof AuditError && caught.kind === "aborted";
      if (!aborted) {
        setError(caught instanceof AuditError ? caught.message : "The analysis failed unexpectedly.");
      }
    } finally {
      if (runId === runIdRef.current) {
        abortRef.current = null;
        stopAnalysisUi();
      }
    }
  };

  const resetToUpload = () => {
    runIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    stopAnalysisUi();
    releaseBatchUrls();
    setBatch(null);
    setThreshold(DEFAULT_THRESHOLD);
    setError(null);
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  const loadSample = () => {
    runIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    stopAnalysisUi();
    releaseBatchUrls();
    setBatch(SAMPLE_BATCH);
    setThreshold(DEFAULT_THRESHOLD);
    setError(null);
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  const passing = batchPassingCount(batch, threshold);
  const highPriority = batchHighPriorityCount(batch, threshold);
  const total = batch ? batch.photos.reduce((sum, photo) => sum + photo.detections.length, 0) : 0;

  const handlePrint = async () => {
    if (!batch) return;
    const images = Array.from(document.querySelectorAll<HTMLImageElement>(".print-sheet img"));
    await Promise.all(
      images.map(
        (image) =>
          new Promise<void>((resolve) => {
            if (image.complete) {
              resolve();
              return;
            }
            const done = () => resolve();
            image.addEventListener("load", done, { once: true });
            image.addEventListener("error", done, { once: true });
            window.setTimeout(done, 3000);
          }),
      ),
    );
    window.print();
  };

  const handleDownload = async () => {
    if (!batch || exporting) return;
    setExporting(true);
    try {
      const blob = await buildExportZip(batch, threshold);
      downloadBlob(blob, zipFilename(batch));
      toast.success("Audit export downloaded.");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not build the export.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <div className="screen-ui flex min-h-screen flex-col bg-[#f9f8f6] text-slate-900">
        <CommandHeader
          batch={batch}
          threshold={threshold}
          onThresholdChange={(value) => setThreshold(Math.min(90, Math.max(MIN_THRESHOLD, value)))}
          passing={passing}
          total={total}
          highPriority={highPriority}
          exporting={exporting}
          onDownload={handleDownload}
          onPrint={handlePrint}
          onNewUpload={resetToUpload}
        />

        <div className="flex-1">
          {batch ? (
            <BatchWorkspace
              key={`${batch.source}-${batch.reportNo}-${batch.stampedAt}`}
              batch={batch}
              threshold={threshold}
              onThresholdChange={setThreshold}
              onNewUpload={resetToUpload}
              onOpenConnection={() => setConnectionOpen(true)}
            />
          ) : (
            <>
              <div className="mx-auto flex max-w-[1400px] gap-2 px-3 pt-5 md:px-6" role="group" aria-label="Choose analysis type">
                <button
                  type="button"
                  aria-pressed={uploadMode === "photos"}
                  onClick={() => setUploadMode("photos")}
                  className={`border px-4 py-2 font-mono text-[11px] uppercase tracking-wide transition-colors ${
                    uploadMode === "photos" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  Photo batch
                </button>
                <button
                  type="button"
                  aria-pressed={uploadMode === "video"}
                  onClick={() => setUploadMode("video")}
                  className={`border px-4 py-2 font-mono text-[11px] uppercase tracking-wide transition-colors ${
                    uploadMode === "video" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  Video analysis
                </button>
              </div>
              {uploadMode === "video" ? (
                <VideoScreen endpoint={endpoint} onOpenConnection={() => setConnectionOpen(true)} />
              ) : (
                <UploadScreen
                  endpoint={endpoint}
                  error={error}
                  busy={analyzing}
                  onAnalyze={runAnalysis}
                  onSample={loadSample}
                  onOpenConnection={() => setConnectionOpen(true)}
                />
              )}
            </>
          )}
        </div>

        <FieldFooter endpointConnected={Boolean(endpoint)} onOpenConnection={() => setConnectionOpen(true)} />
      </div>

      {analyzing ? (
        <AnalysisOverlay
          count={analyzingCount}
          host={endpointHost(endpoint)}
          elapsed={elapsed}
          onCancel={() => abortRef.current?.abort()}
        />
      ) : null}

      {connectionOpen ? (
        <ConnectionDialog
          open
          onOpenChange={setConnectionOpen}
          endpoint={endpoint}
          onSave={(value) => {
            saveEndpoint(value);
            setError(null);
            toast.success(value ? "Model endpoint saved." : "Model endpoint cleared.");
          }}
        />
      ) : null}

      {batch ? <PrintSheet batch={batch} threshold={threshold} /> : null}
    </>
  );
}
