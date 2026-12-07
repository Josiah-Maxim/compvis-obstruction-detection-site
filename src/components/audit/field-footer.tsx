import { PlugZap } from "lucide-react";

type FieldFooterProps = {
  endpointConnected: boolean;
  onOpenConnection: () => void;
};

export function FieldFooter({ endpointConnected, onOpenConnection }: FieldFooterProps) {
  return (
    <footer className="border-t border-slate-200 bg-ink text-paper print:hidden">
      <div className="hazard-stripes h-1.5" aria-hidden="true" />
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-start justify-between gap-4 px-3 py-6 md:px-6">
        <div className="max-w-3xl">
          <p className="font-mono text-[11px] font-medium tracking-wider text-paper/60">ROADS · municipal field audit</p>
          <p className="mt-1.5 text-xs leading-relaxed text-paper/75">
            Results come from a custom object-detection model and can be wrong. Have a person confirm anything important before acting on it.
            No account is required, and this page does not store your photos.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenConnection}
          className="inline-flex items-center gap-1.5 border border-paper/50 px-3 py-2 font-mono text-[11px] font-medium tracking-[0.12em] transition-colors hover:border-hazard hover:bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm hover:text-slate-900"
        >
          <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
          {endpointConnected ? "Model endpoint saved" : "Model connection"}
        </button>
      </div>
    </footer>
  );
}
