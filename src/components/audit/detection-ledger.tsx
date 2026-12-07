"use client";

import { CATEGORY_LABEL, CATEGORY_ORDER, stampFor } from "@/lib/audit/classes";
import { categoryCounts, visibleDetections, type CategoryFilter } from "@/lib/audit/filter";
import { ClearState } from "@/components/audit/clear-state";
import { StatusStamp } from "@/components/audit/stamps";
import type { AuditPhoto } from "@/lib/audit/types";
import { cn } from "@/lib/utils";

type DetectionLedgerProps = {
  photo: AuditPhoto;
  threshold: number;
  category: CategoryFilter;
  onCategoryChange: (value: CategoryFilter) => void;
  activeId: string | null;
  onHover: (id: string | null) => void;
  onPin: (id: string) => void;
  onThresholdChange: (value: number) => void;
  onNewUpload: () => void;
};

export function DetectionLedger({
  photo,
  threshold,
  category,
  onCategoryChange,
  activeId,
  onHover,
  onPin,
  onThresholdChange,
  onNewUpload,
}: DetectionLedgerProps) {
  const counts = categoryCounts(photo, threshold);
  const rows = visibleDetections(photo.detections, threshold, category);

  const pills: { key: CategoryFilter; label: string; count: number }[] = [
    { key: "all", label: "All", count: counts.all },
    ...CATEGORY_ORDER.map((key) => ({ key, label: CATEGORY_LABEL[key], count: counts[key] })),
  ];

  return (
    <section className="flex min-h-0 flex-col border border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm" aria-label="Detection ledger">
      <div className="hazard-stripes h-2 border-b border-slate-200" aria-hidden="true" />

      <div className="flex items-start justify-between gap-2 border-b border-slate-200 px-3 py-2">
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-medium tracking-wide text-slate-600">Detection ledger</p>
          <h2 className="mt-0.5 truncate font-display text-lg font-semibold leading-tight" title={photo.name}>
            {photo.name}
          </h2>
        </div>
        <StatusStamp detected={rows.length > 0} />
      </div>

      <div className="flex flex-wrap gap-1 border-b border-slate-200 px-2.5 py-2">
        {pills.map((pill) => {
          const active = category === pill.key;
          return (
            <button
              key={pill.key}
              type="button"
              onClick={() => onCategoryChange(pill.key)}
              aria-pressed={active}
              className={cn(
                "inline-flex items-center gap-1 border px-1.5 py-1 font-mono text-[11px] font-medium tracking-[0.06em] transition-colors",
                active ? "border-slate-200 bg-ink text-paper" : "border-slate-200 bg-[#f9f8f6] text-slate-600 hover:border-slate-200 hover:bg-amber-500/20 hover:text-slate-900",
              )}
            >
              {pill.label}
              <span className={cn("tabular", active ? "text-hazard" : "text-slate-600/70")}>{String(pill.count).padStart(2, "0")}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between px-3 py-1.5 font-mono text-[11px] font-medium tracking-[0.1em] text-slate-600">
        <span>
          {rows.length} row{rows.length === 1 ? "" : "s"} · {photo.detections.length} total
        </span>
        <span>Sorted by confidence</span>
      </div>

      {rows.length ? (
        <ul className="min-h-0 flex-1 divide-y divide-rule overflow-y-auto lg:max-h-[calc(100vh-330px)]">
          {rows.map((detection, index) => {
            const high = stampFor(detection.percent) === "HIGH";
            const active = detection.id === activeId;
            return (
              <li key={detection.id}>
                <button
                  type="button"
                  onMouseEnter={() => onHover(detection.id)}
                  onMouseLeave={() => onHover(null)}
                  onFocus={() => onHover(detection.id)}
                  onBlur={() => onHover(null)}
                  onClick={() => onPin(detection.id)}
                  aria-label={`${detection.label}, ${detection.percent}% confidence, ${detection.position}, ${detection.size}. ${detection.about}`}
                  className={cn(
                    "flex w-full gap-2.5 px-2.5 py-2.5 text-left transition-colors",
                    active ? "bg-amber-500/15" : "hover:bg-[#f9f8f6]",
                  )}
                >
                  <span className="w-5 shrink-0 pt-0.5 font-mono text-[9px] tabular text-slate-600">{String(index + 1).padStart(2, "0")}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="font-display text-[15px] font-semibold leading-tight">{detection.label}</span>
                      <span
                        className={cn(
                          "shrink-0 border px-1 py-0.5 font-mono text-[8px] uppercase leading-none tracking-[0.1em]",
                          high ? "border-signal bg-signal text-paper" : "border-slate-200 bg-[#f9f8f6] text-slate-900",
                        )}
                        title={high ? "High confidence: 40% or more" : "Verify: 15–39% confidence"}
                      >
                        {high ? "High" : "Verify"}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-slate-600">{detection.about}</span>

                    <span className="mt-2 flex items-center gap-2">
                      <span className="confidence-track block h-2 flex-1 border border-slate-200/40">
                        <span className="block h-full bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm" style={{ width: `${detection.percent}%` }} />
                      </span>
                      <span className="w-9 text-right font-mono text-[11px] tabular">{detection.percent}%</span>
                    </span>

                    <span className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[8px] uppercase tracking-[0.1em] text-slate-600">
                      <span>{detection.position}</span>
                      <span aria-hidden="true" className="text-rule">
                        /
                      </span>
                      <span>{detection.size}</span>
                      <span aria-hidden="true" className="text-rule">
                        /
                      </span>
                      <span>{CATEGORY_LABEL[detection.category]}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <ClearState
          photo={photo}
          threshold={threshold}
          category={category}
          onThresholdChange={onThresholdChange}
          onCategoryChange={onCategoryChange}
          onNewUpload={onNewUpload}
        />
      )}
    </section>
  );
}
