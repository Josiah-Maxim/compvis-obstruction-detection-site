"use client";
export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return <div className="p-8"><h2>Error: {error.message}</h2><button onClick={reset}>Retry</button></div>;
}
