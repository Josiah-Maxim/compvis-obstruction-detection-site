"use client";
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  return <html><body><div className="p-8"><h2>Error: {error.message}</h2><button onClick={reset}>Retry</button></div></body></html>;
}
