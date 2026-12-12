"use client";

import { useState } from "react";
import { AlertTriangle, ArrowUpRight } from "lucide-react";
import { DetectionLedger } from "@/components/audit/detection-ledger";
import { Filmstrip, IndexRail } from "@/components/audit/index-rail";
import { PhotoInspector } from "@/components/audit/photo-inspector";
import { SourceStamp } from "@/components/audit/stamps";
import { visibleDetections, type CategoryFilter } from "@/lib/audit/filter";
import type { AuditBatch } from "@/lib/audit/types";

type BatchWorkspaceProps = {
  batch: AuditBatch;
  threshold: number;
  onThresholdChange: (value: number) => void;
  onNewUpload: () => void;
  onOpenConnection: () => void;
};

export function BatchWorkspace({ batch, threshold, onThresholdChange, onNewUpload, onOpenConnection }: BatchWorkspaceProps) {
  const [activePhotoId, setActivePhotoId] = useState(batch.photos[0]?.id ?? "");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [overlay, setOverlay] = useState(true);
  const [zoom, setZoom] = useState<1 | 2>(1);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);

  const activeIndex = Math.max(
    0,
    batch.photos.findIndex((photo) => photo.id === activePhotoId),
  );
  const activePhoto = batch.photos[activeIndex] ?? batch.photos[0];
  const activeId = hoverId ?? pinnedId;

  if (!activePhoto) return null;

  const visible = visibleDetections(activePhoto.detections, threshold, category);
  // Keep dimming correct when a filter hides the pinned or hovered detection.
  const visibleActiveId = activeId && visible.some((detection) => detection.id === activeId) ? activeId : null;

  const selectPhoto = (id: string) => {
    setActivePhotoId(id);
    setHoverId(null);
    setPinnedId(null);
  };

  const pin = (id: string) => setPinnedId((current) => (current === id ? null : id));

  return (
    <div className="mx-auto max-w-[1600px] px-3 pb-10 pt-4 md:px-6">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-medium tracking-wider text-slate-600">Batch audit · {batch.source === "sample" ? "Sample data" : "Live model"}</p>
          <h1 className="mt-1 font-display text-2xl font-bold leading-none tracking-[-0.01em] md:text-3xl">
            Field audit ledger
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] font-medium tracking-[0.1em] text-slate-600">
          <span>
            Report <span className="text-slate-900">{batch.reportNo}</span>
          </span>
          <span>
            Stamped <span className="text-slate-900">{batch.stampedAt}</span>
          </span>
          <SourceStamp source={batch.source} />
        </div>
      </div>

      <p className="mb-3 border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-950">
        Detections are model suggestions, not confirmed accessibility findings. Verify each candidate using the image and surrounding context.
      </p>

      {batch.source === "sample" ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-amber-500/15 px-3 py-2">
          <p className="font-mono text-[11px] font-medium leading-relaxed tracking-[0.1em] text-slate-900">
            <span className="bg-ink px-1 py-0.5 text-hazard">Sample batch</span>{" "}
            Illustrative detections on two reference photos — not output from your model.
          </p>
          <button
            type="button"
            onClick={onOpenConnection}
            className="inline-flex items-center gap-1 border border-slate-200 bg-[#f9f8f6] px-2 py-1 font-mono text-[11px] font-medium tracking-[0.1em] transition-colors hover:bg-ink hover:text-paper"
          >
            Connect model <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {batch.skipped.length ? (
        <div className="mb-3 border-l-4 border-signal bg-signal/5 px-3 py-2" role="status">
          <p className="flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-[0.12em] text-signal">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            {batch.skipped.length} file(s) were not analysed
          </p>
          <ul className="mt-1 text-[11px] leading-snug text-slate-900">
            {batch.skipped.map((item) => (
              <li key={`${item.name}-${item.reason}`}>
                <span className="font-medium">{item.name}</span> — {item.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="lg:grid lg:grid-cols-[150px_minmax(0,1fr)_340px] lg:items-start lg:gap-3">
        <div className="hidden lg:block">
          <IndexRail photos={batch.photos} threshold={threshold} activeId={activePhoto.id} onSelect={selectPhoto} />
        </div>

        <div className="min-w-0 lg:sticky lg:top-[116px] lg:self-start">
          <div className="mb-3 lg:hidden">
            <Filmstrip photos={batch.photos} threshold={threshold} activeId={activePhoto.id} onSelect={selectPhoto} />
          </div>
          <PhotoInspector
            photo={activePhoto}
            index={activeIndex}
            total={batch.photos.length}
            visible={visible}
            overlay={overlay}
            onOverlayChange={setOverlay}
            zoom={zoom}
            onZoomChange={setZoom}
            activeId={visibleActiveId}
            onHover={setHoverId}
            onPin={pin}
          />
        </div>

        <div className="mt-3 min-w-0 lg:sticky lg:top-[116px] lg:mt-0 lg:self-start">
          <DetectionLedger
            photo={activePhoto}
            threshold={threshold}
            category={category}
            onCategoryChange={setCategory}
            activeId={visibleActiveId}
            onHover={setHoverId}
            onPin={pin}
            onThresholdChange={onThresholdChange}
            onNewUpload={onNewUpload}
          />
        </div>
      </div>
    </div>
  );
}
