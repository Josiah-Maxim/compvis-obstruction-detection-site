"use client";

import { useState } from "react";
import { PlugZap } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

type ConnectionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  endpoint: string;
  onSave: (endpoint: string) => void;
};

const SAMPLE_RESPONSE = `POST <endpoint>          multipart/form-data · repeated "image" fields
Accept: application/json

{
  "report_no": "KK-20261207-4C1A9",
  "stamped_at": "07 Dec 2026, 09:42",
  "photos": [{
    "name": "street_01.jpg",
    "objects": [{
      "name": "Broken Road Sign",
      "percent": 82,
      "box": [0.14, 0.10, 0.30, 0.70]
    }]
  }],
  "skipped": []
}`;

export function ConnectionDialog({ open, onOpenChange, endpoint, onSave }: ConnectionDialogProps) {
  const [value, setValue] = useState(endpoint);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl gap-0 overflow-y-auto border-2 border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm p-0 sm:rounded-none">
        <div className="hazard-stripes h-2 w-full" aria-hidden="true" />
        <div className="border-b border-slate-200 px-5 py-4">
          <p className="flex items-center gap-2 font-mono text-[11px] font-medium tracking-wider text-slate-600">
            <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
            Model connection
          </p>
          <DialogTitle className="mt-1 font-display text-2xl font-bold leading-tight">Connect the YOLO endpoint</DialogTitle>
          <DialogDescription className="mt-1 text-sm leading-relaxed text-slate-600">
            Paste the public URL that runs your detection model. The same endpoint can analyze photo batches or process one video.
          </DialogDescription>
        </div>

        <form
          className="space-y-3 px-5 py-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!value.trim()) return;
            onSave(value);
            onOpenChange(false);
          }}
        >
          <label htmlFor="model-endpoint" className="block font-mono text-[11px] font-medium tracking-wide text-slate-600">
            Endpoint URL
          </label>
          <input
            id="model-endpoint"
            type="text"
            inputMode="url"
            autoComplete="url"
            placeholder="https://field-audit.example.com/analyze"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            className="w-full border border-slate-200 bg-[#f9f8f6] px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-600/60 focus:outline-none focus:ring-2 focus:ring-hazard focus:ring-offset-2 focus:ring-offset-paper-raised"
          />
          <p className="text-xs leading-relaxed text-slate-600">
            The endpoint accepts <span className="font-mono text-[11px]">multipart/form-data</span> with up to 10{" "}
            <span className="font-mono text-[11px]">image</span> fields for photo batches, or one{" "}
            <span className="font-mono text-[11px]">video</span> field for asynchronous video analysis. The published site can only reach a
            public HTTPS host that allows this origin (CORS); a server on <span className="font-mono text-[11px]">127.0.0.1</span> is not
            reachable from here.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="submit"
              disabled={!value.trim()}
              className="border-2 border-slate-200 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-lg shadow-sm px-4 py-2 font-mono text-[11px] font-medium uppercase tracking-wide shadow-sm transition-colors hover:bg-[#f5c518] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
            >
              Save endpoint
            </button>
            <button
              type="button"
              onClick={() => {
                onSave("");
                onOpenChange(false);
              }}
              className="border border-slate-200 bg-[#f9f8f6] px-4 py-2 font-mono text-[11px] uppercase tracking-wide transition-colors hover:bg-ink hover:text-paper"
            >
              Disconnect
            </button>
          </div>
        </form>

        <details className="border-t border-slate-200 px-5 py-4">
          <summary className="cursor-pointer font-mono text-[11px] font-medium tracking-wide text-slate-600">
            Photo response contract
          </summary>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Photo boxes are normalized to the image (0–1, origin top-left). Video submissions return a job ID; the app polls its status and
            then loads the annotated MP4. Both modes use the same detection model.
          </p>
          <pre className="mt-3 overflow-x-auto border border-slate-200 bg-[#f9f8f6] p-3 font-mono text-[10px] leading-relaxed text-slate-900">
            {SAMPLE_RESPONSE}
          </pre>
        </details>
      </DialogContent>
    </Dialog>
  );
}
