import { cn } from "@/lib/utils";
import type { BatchSource } from "@/lib/audit/types";

export function SourceStamp({ source, className }: { source: BatchSource; className?: string }) {
  const sample = source === "sample";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 border px-2 py-1 font-mono text-[11px] font-medium leading-none tracking-wide",
        sample ? "border-slate-200 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm text-slate-900" : "border-clear bg-white rounded-xl border border-slate-200 shadow-sm text-clear",
        className,
      )}
      title={sample ? "Illustrative sample detections, not output from the connected model." : "Detections returned by the connected model."}
    >
      <span className={cn("h-1.5 w-1.5", sample ? "bg-ink" : "bg-clear")} aria-hidden="true" />
      {sample ? "Sample data" : "Live model"}
    </span>
  );
}

export function StatusStamp({ detected, className }: { detected: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "inline-block border-2 px-2 py-0.5 font-display text-[11px] font-bold uppercase leading-none tracking-wider",
        detected ? "border-signal text-signal" : "border-clear text-clear",
        className,
      )}
    >
      {detected ? "Detected" : "Clear"}
    </span>
  );
}
