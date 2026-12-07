"use client";

import { passingCount } from "@/lib/audit/filter";
import { StatusStamp } from "@/components/audit/stamps";
import type { AuditPhoto } from "@/lib/audit/types";
import { cn } from "@/lib/utils";

type NavigationProps = {
  photos: AuditPhoto[];
  threshold: number;
  activeId: string;
  onSelect: (id: string) => void;
};

function PhotoCount({ value }: { value: number }) {
  return (
    <span className="border border-slate-200 bg-[#f9f8f6] px-1 font-mono text-[9px] leading-4 tabular" title={`${value} detections above the floor`}>
      {String(value).padStart(2, "0")}
    </span>
  );
}

export function IndexRail({ photos, threshold, activeId, onSelect }: NavigationProps) {
  return (
    <aside className="sticky top-[116px] max-h-[calc(100vh-132px)] self-start overflow-y-auto border border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm" aria-label="Batch index">
      <div className="hazard-stripes h-2 border-b border-slate-200" aria-hidden="true" />
      <div className="flex items-center justify-between border-b border-slate-200 px-2.5 py-1.5">
        <span className="font-mono text-[11px] font-medium tracking-wide text-slate-600">Batch index</span>
        <span className="font-mono text-[9px] tabular text-slate-600">{String(photos.length).padStart(2, "0")}</span>
      </div>
      <ul className="divide-y divide-rule">
        {photos.map((photo, index) => {
          const count = passingCount(photo, threshold);
          const active = photo.id === activeId;
          return (
            <li key={photo.id}>
              <button
                type="button"
                onClick={() => onSelect(photo.id)}
                aria-current={active ? "true" : undefined}
                aria-label={`Photo ${index + 1} of ${photos.length}: ${photo.name}, ${count} detections above the floor`}
                className={cn(
                  "block w-full border-l-4 border-l-transparent p-2 text-left transition-colors hover:bg-[#f9f8f6]",
                  active && "border-l-hazard bg-amber-500/10",
                )}
              >
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.src} alt="" className="aspect-[4/3] w-full border border-slate-200 object-cover" />
                  <span className="absolute right-1 top-1">
                    <PhotoCount value={count} />
                  </span>
                </div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="font-mono text-[9px] tabular text-slate-600">{String(index + 1).padStart(2, "0")}</span>
                  <span className="truncate font-mono text-[9px] leading-tight" title={photo.name}>
                    {photo.name}
                  </span>
                </div>
                <div className="mt-1">
                  <StatusStamp detected={count > 0} className="border px-1 py-0 text-[8px] tracking-[0.12em]" />
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

export function Filmstrip({ photos, threshold, activeId, onSelect }: NavigationProps) {
  return (
    <div className="lg:hidden" aria-label="Batch filmstrip">
      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1">
        {photos.map((photo, index) => {
          const count = passingCount(photo, threshold);
          const active = photo.id === activeId;
          return (
            <button
              key={photo.id}
              type="button"
              onClick={() => onSelect(photo.id)}
              aria-current={active ? "true" : undefined}
              className={cn(
                "w-28 shrink-0 border bg-white rounded-xl border border-slate-200 shadow-sm p-1.5 text-left transition-colors",
                active ? "border-slate-200 bg-amber-500/10 shadow-sm" : "border-slate-200",
              )}
              aria-label={`Photo ${index + 1} of ${photos.length}: ${photo.name}, ${count} detections above the floor`}
            >
              <span className="relative block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.src} alt="" className="aspect-[4/3] w-full border border-slate-200 object-cover" />
                <span className="absolute right-0.5 top-0.5">
                  <PhotoCount value={count} />
                </span>
              </span>
              <span className="mt-1 flex items-center justify-between gap-1">
                <span className="font-mono text-[8px] uppercase tracking-[0.08em] text-slate-600">{String(index + 1).padStart(2, "0")}</span>
                <StatusStamp detected={count > 0} className="border px-1 py-0 text-[7px] tracking-[0.08em]" />
              </span>
              <span className="mt-0.5 block truncate font-mono text-[8px] leading-tight">{photo.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
