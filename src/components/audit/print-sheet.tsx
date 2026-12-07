import { CATEGORY_LABEL, isHighPriority, stampFor } from "@/lib/audit/classes";
import type { AuditBatch, AuditPhoto, Detection } from "@/lib/audit/types";

type PrintSheetProps = {
  batch: AuditBatch;
  threshold: number;
};

function printDetections(photo: AuditPhoto, threshold: number) {
  return photo.detections.filter((detection) => detection.percent >= threshold).sort((a, b) => b.percent - a.percent);
}

function PrintPhoto({ photo, index, total, detections, threshold }: { photo: AuditPhoto; index: number; total: number; detections: Detection[]; threshold: number }) {
  return (
    <section className={index === 0 ? "mt-5" : "print-page-break mt-5"}>
      <div className="flex items-end justify-between gap-3 border-b border-slate-200 pb-1">
        <div className="min-w-0">
          <p className="font-mono text-[8pt] uppercase tracking-[0.12em] text-slate-600">
            Photo {String(index + 1).padStart(2, "0")} of {String(total).padStart(2, "0")}
          </p>
          <h3 className="truncate font-display text-[13pt] font-bold">{photo.name}</h3>
        </div>
        <span className="border-2 border-slate-200 px-2 py-0.5 font-display text-[9pt] font-bold uppercase tracking-wide">
          {detections.length > 0 ? "Detected" : "Clear"}
        </span>
      </div>

      <div className="print-avoid-break relative mt-2 border border-slate-200">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.src} alt={`Annotated photograph ${index + 1}: ${photo.name}`} className="block h-auto w-full" />
        {detections.map((detection, row) =>
          detection.box ? (
            <div
              key={detection.id}
              className="absolute border-2 border-[#141413]"
              style={{
                left: `${detection.box[0] * 100}%`,
                top: `${detection.box[1] * 100}%`,
                width: `${(detection.box[2] - detection.box[0]) * 100}%`,
                height: `${(detection.box[3] - detection.box[1]) * 100}%`,
              }}
            >
              <span className="absolute left-0 top-0 border border-[#141413] bg-[#EAB308] px-1 font-mono text-[6pt] font-medium leading-[10px] text-[#141413]">
                {String(row + 1).padStart(2, "0")}
              </span>
            </div>
          ) : null,
        )}
      </div>

      <table className="mt-2 w-full border-collapse text-left">
        <thead>
          <tr className="border-y border-[#141413] font-mono text-[7pt] uppercase tracking-[0.08em] text-[#57534E]">
            <th className="w-6 py-1 pr-1">#</th>
            <th className="py-1 pr-2">Class</th>
            <th className="py-1 pr-2">Category</th>
            <th className="w-12 py-1 pr-2">Conf.</th>
            <th className="w-12 py-1 pr-2">Tier</th>
            <th className="py-1 pr-2">Location</th>
            <th className="w-10 py-1">Size</th>
          </tr>
        </thead>
        <tbody>
          {detections.length ? (
            detections.map((detection, row) => (
              <tr key={detection.id} className="border-b border-[#C9C6BF] text-[8pt]">
                <td className="py-1 pr-1 font-mono tabular">{String(row + 1).padStart(2, "0")}</td>
                <td className="py-1 pr-2 font-medium">{detection.label}</td>
                <td className="py-1 pr-2 text-[#57534E]">{CATEGORY_LABEL[detection.category]}</td>
                <td className="py-1 pr-2 font-mono tabular">{detection.percent}%</td>
                <td className="py-1 pr-2 font-mono text-[7pt] uppercase">{stampFor(detection.percent)}</td>
                <td className="py-1 pr-2 text-[#57534E]">{detection.position}</td>
                <td className="py-1 text-[#57534E]">{detection.size}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={7} className="border-b border-[#C9C6BF] py-2 text-[8pt] text-[#57534E]">
                No detections above the {threshold}% confidence floor.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

export function PrintSheet({ batch, threshold }: PrintSheetProps) {
  const rows = batch.photos.map((photo) => printDetections(photo, threshold));
  const totalDetections = rows.reduce((sum, list) => sum + list.length, 0);
  const highPriority = rows.reduce((sum, list) => sum + list.filter((detection) => isHighPriority(detection)).length, 0);

  return (
    <div className="print-sheet hidden bg-white text-[#141413]">
      <header className="border-b-2 border-[#141413] pb-2">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[8pt] uppercase tracking-wider">ROADS · municipal field audit</p>
            <h1 className="mt-1 font-display text-[22pt] font-bold leading-none">Street &amp; Sidewalk Inspection Sheet</h1>
          </div>
          <div className="text-right font-mono text-[8pt] uppercase leading-relaxed">
            <p>Report {batch.reportNo}</p>
            <p>Analysed {batch.stampedAt}</p>
            <p>Confidence floor {threshold}%</p>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <dl className="flex gap-6 border-y border-[#141413] py-1 text-[8pt]">
            <div>
              <dt className="font-mono uppercase tracking-[0.1em] text-[#57534E]">Photos</dt>
              <dd className="font-mono tabular">{String(batch.photos.length).padStart(2, "0")}</dd>
            </div>
            <div>
              <dt className="font-mono uppercase tracking-[0.1em] text-[#57534E]">Detections</dt>
              <dd className="font-mono tabular">{String(totalDetections).padStart(2, "0")}</dd>
            </div>
            <div>
              <dt className="font-mono uppercase tracking-[0.1em] text-[#57534E]">High priority</dt>
              <dd className="font-mono tabular">{String(highPriority).padStart(2, "0")}</dd>
            </div>
          </dl>
          <span
            className={
              batch.source === "sample"
                ? "border-2 border-[#141413] bg-[#EAB308] px-2 py-1 font-mono text-[8pt] uppercase tracking-wide"
                : "border-2 border-[#2F7D4F] px-2 py-1 font-mono text-[8pt] uppercase tracking-wide text-[#2F7D4F]"
            }
          >
            {batch.source === "sample" ? "Sample data — illustrative" : "Live model response"}
          </span>
        </div>
      </header>

      {batch.photos.map((photo, index) => (
        <PrintPhoto key={photo.id} photo={photo} index={index} total={batch.photos.length} detections={rows[index]} threshold={threshold} />
      ))}

      <footer className="mt-6 border-t border-[#141413] pt-2 text-[7.5pt] leading-relaxed text-[#57534E]">
        Detection counts reflect the {threshold}% confidence floor applied at print time. Model output can be wrong; have a person confirm
        anything important before acting on it.
      </footer>
    </div>
  );
}
