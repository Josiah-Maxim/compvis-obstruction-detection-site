"use client";

import { ArrowDownToLine, ImagePlus, RotateCcw } from "lucide-react";
import { MIN_THRESHOLD, type CategoryFilter } from "@/lib/audit/filter";
import type { AuditPhoto } from "@/lib/audit/types";

type ClearStateProps = {
  photo: AuditPhoto;
  threshold: number;
  category: CategoryFilter;
  onThresholdChange: (value: number) => void;
  onCategoryChange: (value: CategoryFilter) => void;
  onNewUpload: () => void;
};

export function ClearState({ photo, threshold, category, onThresholdChange, onCategoryChange, onNewUpload }: ClearStateProps) {
  const blockedByCategory = category !== "all" && photo.detections.some((detection) => detection.percent >= threshold);
  const blockedByThreshold = threshold > MIN_THRESHOLD && photo.detections.length > 0;
  const empty = photo.detections.length === 0;

  return (
    <div className="m-3 border-l-4 border-clear bg-[#f9f8f6] p-4">
      <p className="font-mono text-[11px] font-medium tracking-wider text-slate-600">Field note · clear</p>
      <h3 className="mt-1 font-display text-lg font-bold leading-tight">
        {empty ? "No objects detected in this photo" : "Nothing passes the current filters"}
      </h3>

      {empty ? (
        <>
          <p className="mt-1.5 text-[12px] leading-relaxed text-slate-600">
            The model returned no detections for this frame. Before logging it as clear, check the common causes:
          </p>
          <ul className="mt-2 space-y-1 border-t border-slate-200 pt-2 text-[12px] leading-relaxed text-slate-600">
            <li>Glare, heavy shadow or a blown-out sky hiding the subject.</li>
            <li>Motion blur from a moving camera or a passing vehicle.</li>
            <li>Distance or a partial view — the object is too small or cut off at the frame edge.</li>
          </ul>
        </>
      ) : (
        <p className="mt-1.5 text-[12px] leading-relaxed text-slate-600">
          {photo.detections.length} detection{photo.detections.length === 1 ? "" : "s"} came back from the model, but{" "}
          {blockedByCategory ? "none belong to this category" : "all sit below the confidence floor"}.
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {blockedByThreshold ? (
          <button
            type="button"
            onClick={() => onThresholdChange(MIN_THRESHOLD)}
            className="inline-flex items-center gap-1.5 border border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm px-2.5 py-1.5 font-mono text-[11px] font-medium tracking-[0.1em] transition-colors hover:bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm"
          >
            <ArrowDownToLine className="h-3 w-3" aria-hidden="true" />
            Inspect at {MIN_THRESHOLD}%
          </button>
        ) : null}
        {blockedByCategory ? (
          <button
            type="button"
            onClick={() => onCategoryChange("all")}
            className="inline-flex items-center gap-1.5 border border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm px-2.5 py-1.5 font-mono text-[11px] font-medium tracking-[0.1em] transition-colors hover:bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Show all categories
          </button>
        ) : null}
        <button
          type="button"
          onClick={onNewUpload}
          className="inline-flex items-center gap-1.5 border border-slate-200 bg-ink px-2.5 py-1.5 font-mono text-[11px] font-medium tracking-[0.1em] text-paper transition-colors hover:bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm hover:text-slate-900"
        >
          <ImagePlus className="h-3 w-3" aria-hidden="true" />
          Try another angle
        </button>
      </div>
    </div>
  );
}
