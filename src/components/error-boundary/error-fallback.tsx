"use client";
export default function ErrorFallback({ error, reset }: { error?: Error; reset?: () => void }) {
  return (
    <div className="p-8 text-center">
      <h2 className="text-lg font-semibold">Something went wrong</h2>
      <p className="text-sm text-muted-foreground mt-1">{error?.message}</p>
      {reset && <button onClick={reset} className="mt-4 px-4 py-2 border rounded">Try again</button>}
    </div>
  );
}
