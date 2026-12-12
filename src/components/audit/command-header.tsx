"use client";

import { Download, Plus, Printer } from "lucide-react";
import { SourceStamp } from "@/components/audit/stamps";
import { HIGH_PRECISION_PRESET, MAX_THRESHOLD, MIN_THRESHOLD } from "@/lib/audit/filter";
import type { AuditBatch } from "@/lib/audit/types";
import { cn } from "@/lib/utils";

type CommandHeaderProps = {
  batch: AuditBatch | null;
  threshold: number;
  onThresholdChange: (threshold: number) => void;
  passing: number;
  total: number;
  highPriority: number;
  exporting: boolean;
  onDownload: () => void;
  onPrint: () => void;
  onNewUpload: () => void;
};

function Stat({ label, value, suffix, alert, title }: { label: string; value: string; suffix?: string; alert?: boolean; title?: string }) {
  return (
    <div className="min-w-[86px] border-r border-slate-200 px-3 py-1.5 last:border-r-0" title={title}>
      <div className="font-mono text-[8px] uppercase leading-tight tracking-wide text-slate-600">{label}</div>
      <div className={cn("font-mono text-lg leading-tight tabular", alert && Number(value) > 0 ? "text-signal" : "text-slate-900")}>
        {value}
        {suffix ? <span className="ml-0.5 text-[9px] text-slate-600">{suffix}</span> : null}
      </div>
    </div>
  );
}

const actionClass =
  "inline-flex items-center justify-center gap-1.5 border border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm px-2.5 py-2 font-mono text-[11px] font-medium tracking-[0.12em] transition-colors hover:bg-ink hover:text-paper disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-white rounded-xl border border-slate-200 shadow-sm disabled:hover:text-slate-900 md:px-3";

export function CommandHeader({
  batch,
  threshold,
  onThresholdChange,
  passing,
  total,
  highPriority,
  exporting,
  onDownload,
  onPrint,
  onNewUpload,
}: CommandHeaderProps) {
  const photos = batch ? String(batch.photos.length).padStart(2, "0") : "—";
  const detections = batch ? String(passing).padStart(2, "0") : "—";
  const obstructions = batch ? String(highPriority).padStart(2, "0") : "—";
  const stats = (
    <>
      <Stat label="Photos analyzed" value={photos} />
      <Stat
        label="Total detections"
        value={detections}
        suffix={batch && passing !== total ? `/${String(total).padStart(2, "0")}` : undefined}
      />
      <Stat
        label="High-priority candidates"
        value={obstructions}
        alert
        title="Model candidates selected by confidence and category; detections are not human-confirmed obstructions."
      />
    </>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-[#f9f8f6] print:hidden">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:border focus:border-slate-200 focus:bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm focus:px-3 focus:py-2 focus:font-mono focus:text-xs"
      >
        Skip to main content
      </a>

      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 md:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="hazard-stripes block h-9 w-9 shrink-0 border border-slate-200" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block font-display text-[19px] font-bold uppercase leading-none tracking-[0.015em]">ROADS</span>
            <span className="mt-1 block truncate font-mono text-[8px] uppercase tracking-wide text-slate-600 md:text-[9px]">
              Street &amp; Sidewalk Obstruction Detection
            </span>
          </span>
        </div>

        <div className="hidden items-stretch border border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm md:ml-6 md:flex" aria-live="polite">
          {stats}
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" onClick={onDownload} disabled={!batch || exporting} className={actionClass} title="Download all annotated photos and the detection table as a ZIP">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">{exporting ? "Packing" : "Download .zip"}</span>
          </button>
          <button type="button" onClick={onPrint} disabled={!batch} className={actionClass} title="Print the audit sheet">
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">Print sheet</span>
          </button>
          <button
            type="button"
            onClick={onNewUpload}
            disabled={!batch}
            className={cn(actionClass, "bg-ink text-paper hover:bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm hover:text-slate-900")}
            title="Start a new batch"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">New upload</span>
          </button>
        </div>
      </div>

      {batch ? (
        <div className="flex border-t border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm md:hidden" aria-live="polite">
          {stats}
        </div>
      ) : null}

      {batch ? (
        <div className="border-t border-slate-200 bg-[#f9f8f6]">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 md:px-6">
            <div className="flex items-center gap-2">
              <label htmlFor="confidence-floor" className="font-mono text-[11px] font-medium tracking-wide text-slate-600">
                Confidence floor
              </label>
              <input
                id="confidence-floor"
                type="range"
                min={MIN_THRESHOLD}
                max={MAX_THRESHOLD}
                step={1}
                value={threshold}
                onChange={(event) => onThresholdChange(Number(event.target.value))}
                className="audit-range w-32 md:w-48"
                aria-describedby="confidence-readout"
              />
              <output id="confidence-readout" htmlFor="confidence-floor" className="w-10 font-mono text-xs tabular">
                {threshold}%
              </output>
            </div>

            <button
              type="button"
              onClick={() => onThresholdChange(HIGH_PRECISION_PRESET)}
              aria-pressed={threshold === HIGH_PRECISION_PRESET}
              className={cn(
                "border px-2 py-1 font-mono text-[11px] font-medium tracking-[0.12em] transition-colors",
                threshold === HIGH_PRECISION_PRESET
                  ? "border-slate-200 bg-ink text-paper"
                  : "border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm text-slate-900 hover:bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm",
              )}
            >
              35% high precision
            </button>

            <p className="font-mono text-[11px] font-medium tracking-[0.12em] text-slate-600" aria-live="polite">
              {passing} of {total} detections pass
            </p>

            <SourceStamp source={batch.source} className="ml-auto" />
          </div>
        </div>
      ) : null}
    </header>
  );
}
