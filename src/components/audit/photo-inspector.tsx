"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, EyeOff, ScanLine } from "lucide-react";
import { StatusStamp } from "@/components/audit/stamps";
import { estimateLabelWidth, placeLabelRects } from "@/lib/audit/labels";
import type { AuditPhoto, Detection } from "@/lib/audit/types";
import { cn } from "@/lib/utils";

type PhotoInspectorProps = {
  photo: AuditPhoto;
  index: number;
  total: number;
  visible: Detection[];
  overlay: boolean;
  onOverlayChange: (value: boolean) => void;
  zoom: 1 | 2;
  onZoomChange: (value: 1 | 2) => void;
  activeId: string | null;
  onHover: (id: string | null) => void;
  onPin: (id: string) => void;
};

export function PhotoInspector({
  photo,
  index,
  total,
  visible,
  overlay,
  onOverlayChange,
  zoom,
  onZoomChange,
  activeId,
  onHover,
  onPin,
}: PhotoInspectorProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [frame, setFrame] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const measure = () => setFrame({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [zoom]);

  const boxed = useMemo(() => visible.filter((detection) => detection.box), [visible]);

  const labels = useMemo(() => {
    if (!overlay || !frame.width || !frame.height) return new Map<string, { left: number; top: number }>();
    const requests = boxed.map((detection) => {
      const [x1, y1, x2, y2] = detection.box!;
      return {
        id: detection.id,
        left: x1 * frame.width,
        top: y1 * frame.height,
        width: (x2 - x1) * frame.width,
        height: (y2 - y1) * frame.height,
        labelWidth: estimateLabelWidth(`${detection.label} ${detection.percent}%`),
      };
    });
    return placeLabelRects(requests, frame.width, frame.height);
  }, [boxed, frame, overlay]);

  const missingBoxes = visible.length - boxed.length;

  return (
    <section className="border border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm" aria-label={`Photo ${index + 1} inspector`}>
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 px-3 py-2">
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-medium tracking-wide text-slate-600">
            Photo {String(index + 1).padStart(2, "0")} / {String(total).padStart(2, "0")} · annotated view
          </p>
          <h2 className="mt-0.5 truncate font-display text-lg font-semibold leading-tight" title={photo.name}>
            {photo.name}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusStamp detected={visible.length > 0} />
          <button
            type="button"
            onClick={() => onOverlayChange(!overlay)}
            aria-pressed={overlay}
            className={cn(
              "inline-flex items-center gap-1.5 border px-2 py-1.5 font-mono text-[11px] font-medium tracking-[0.1em] transition-colors",
              overlay ? "border-slate-200 bg-ink text-paper" : "border-slate-200 bg-[#f9f8f6] text-slate-900 hover:bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm",
            )}
            title={overlay ? "Hide bounding boxes" : "Show bounding boxes"}
          >
            {overlay ? <Eye className="h-3 w-3" aria-hidden="true" /> : <EyeOff className="h-3 w-3" aria-hidden="true" />}
            Boxes
          </button>
          <div className="flex border border-slate-200" role="group" aria-label="Zoom level">
            {([1, 2] as const).map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => onZoomChange(level)}
                aria-pressed={zoom === level}
                className={cn(
                  "px-2 py-1.5 font-mono text-[11px] font-medium tracking-[0.1em] transition-colors",
                  zoom === level ? "bg-ink text-paper" : "bg-[#f9f8f6] text-slate-900 hover:bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm",
                )}
              >
                {level}×
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={cn("paper-grid-fine p-2 md:p-3", zoom === 2 ? "max-h-[82vh] overflow-auto" : "overflow-hidden")}>
        <div
          ref={frameRef}
          className={cn("relative mx-auto border border-slate-200 bg-[#dedad1]", zoom === 2 && "w-[200%]")}
          style={zoom === 1 ? { maxWidth: "100%" } : undefined}
          onMouseLeave={() => onHover(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.src}
            alt={`Photo ${index + 1} of ${total}: ${photo.name}, analysed for street and sidewalk objects`}
            className="block h-auto w-full select-none bg-[#dedad1]"
            draggable={false}
          />

          {overlay ? (
            <>
              <div className="pointer-events-none absolute inset-0 z-10">
                {boxed.map((detection) => {
                  const [x1, y1, x2, y2] = detection.box!;
                  const active = detection.id === activeId;
                  const dimmed = Boolean(activeId) && !active;
                  return (
                    <button
                      key={detection.id}
                      type="button"
                      onMouseEnter={() => onHover(detection.id)}
                      onFocus={() => onHover(detection.id)}
                      onClick={() => onPin(detection.id)}
                      aria-label={`${detection.label}, ${detection.percent}% confidence, ${detection.position.toLowerCase()} of the photo`}
                      className={cn(
                        "pointer-events-auto absolute cursor-crosshair border-[1.5px] bg-amber-500/5 transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hazard",
                        active ? "z-20 border-hazard bg-amber-500/15 opacity-100 ring-1 ring-ink" : "border-slate-200",
                        dimmed ? "opacity-25" : "opacity-100",
                      )}
                      style={{
                        left: `${x1 * 100}%`,
                        top: `${y1 * 100}%`,
                        width: `${(x2 - x1) * 100}%`,
                        height: `${(y2 - y1) * 100}%`,
                      }}
                    />
                  );
                })}
              </div>

              <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
                {boxed.map((detection) => {
                  const placement = labels.get(detection.id);
                  if (!placement) return null;
                  const active = detection.id === activeId;
                  const dimmed = Boolean(activeId) && !active;
                  return (
                    <span
                      key={detection.id}
                      className={cn(
                        "absolute flex h-4 items-center whitespace-nowrap border px-1 font-mono text-[11px] font-medium leading-none tracking-[0.02em] transition-opacity",
                        active ? "z-30 border-hazard bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm text-slate-900" : "border-slate-200 bg-[#f9f8f6] text-slate-900",
                        dimmed ? "opacity-25" : "opacity-100",
                      )}
                      style={{ left: placement.left, top: placement.top }}
                    >
                      {detection.label} <span className="ml-1 tabular">{detection.percent}%</span>
                    </span>
                  );
                })}
              </div>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 font-mono text-[11px] font-medium tracking-[0.1em] text-slate-600">
        <span>
          {visible.length} of {photo.detections.length} detections visible
        </span>
        <span className="inline-flex items-center gap-1.5">
          <ScanLine className="h-3 w-3" aria-hidden="true" />
          {overlay ? "Hover a ledger row to isolate its box" : "Boxes hidden"}
        </span>
      </div>

      {overlay && missingBoxes > 0 ? (
        <p className="border-t border-slate-200 bg-amber-500/10 px-3 py-2 font-mono text-[11px] font-medium leading-relaxed tracking-[0.08em] text-slate-900">
          {missingBoxes} detection{missingBoxes === 1 ? "" : "s"} returned without box coordinates — listed in the ledger, not outlined.
        </p>
      ) : null}
    </section>
  );
}
