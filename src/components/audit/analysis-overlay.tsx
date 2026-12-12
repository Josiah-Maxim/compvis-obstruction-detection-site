"use client";

import { X } from "lucide-react";
import { SourceStamp } from "@/components/audit/stamps";

type AnalysisOverlayProps = {
  count: number;
  host: string;
  elapsed: number;
  onCancel: () => void;
};

export function AnalysisOverlay({ count, host, elapsed, onCancel }: AnalysisOverlayProps) {
  const elapsedLabel = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-ink px-4 py-10 text-paper print:hidden" role="status" aria-live="assertive">
      <div className="paper-grid absolute inset-0 opacity-[0.06]" aria-hidden="true" />
      <div className="relative w-full max-w-xl border border-paper/30 bg-ink p-6 shadow-sm md:p-8">
        <div className="hazard-stripes absolute inset-x-0 top-0 h-2" aria-hidden="true" />
        <p className="mt-2 font-mono text-[11px] font-medium tracking-[0.24em] text-paper/60">ROADS · field scan</p>
        <h2 className="mt-2 font-display text-4xl font-bold leading-none text-hazard md:text-5xl">Running analysis</h2>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-paper/75">
          Running model inference for {count} photo{count === 1 ? "" : "s"}. The endpoint is processing your batch.
        </p>

        <div className="mt-6 overflow-hidden border border-hazard/70 bg-[#f9f8f6]/10">
          <div className="h-3 w-full overflow-hidden">
            <div className="audit-sweep h-3 w-1/3 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm" />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between font-mono text-[11px] font-medium tracking-wide text-paper/60">
          <span className="truncate">{host || "model endpoint"}</span>
          <span className="audit-pulse tabular text-hazard">{elapsedLabel}</span>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-paper/20 pt-4">
          <SourceStamp source="live" className="border-paper/40 bg-transparent text-paper/80" />
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 border border-paper/50 px-3 py-2 font-mono text-[11px] font-medium tracking-wide text-paper transition-colors hover:border-hazard hover:bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm hover:text-slate-900"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Cancel request
          </button>
        </div>
      </div>
    </div>
  );
}
