export type AnalyticsConsentSource = {
  getSnapshot(): boolean;
  subscribe(listener: () => void): () => void;
};
export type ConsentDecision = "unknown" | "granted" | "denied";

export function analyticsConsentGranted(source: AnalyticsConsentSource): boolean {
  try { return source.getSnapshot() === true; } catch { return false; }
}

export function createAnalyticsConsentOwner(measurementId: string, hostname: string) {
  const key = `enter:analytics-consent:v1:${hostname}:${measurementId}`;
  const listeners = new Set<() => void>();
  let decision: ConsentDecision = "unknown";
  let browser: Window | undefined;
  let mounts = 0;
  const notify = () => { for (const listener of listeners) listener(); };
  function restore(raw: string | null): ConsentDecision {
    try {
      const saved = JSON.parse(raw ?? "null");
      return saved?.version === 1 && saved.measurement_id === measurementId && saved.site_hostname === hostname
        && ["granted", "denied"].includes(saved.decision) ? saved.decision : "unknown";
    } catch { return "unknown"; }
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key !== key && event.key !== null) return;
    decision = restore(event.key === null ? null : event.newValue);
    notify();
  };
  return {
    getSnapshot: () => decision === "granted",
    getDecision: () => decision,
    getServerDecision: (): ConsentDecision => "unknown",
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    mount(window: Window) {
      if (mounts++ === 0) {
        browser = window;
        try { decision = restore(window.localStorage.getItem(key)); } catch { /* A session-only choice still works when storage is unavailable. */ }
        window.addEventListener("storage", onStorage);
        notify();
      }
      let mounted = true;
      return () => {
        if (!mounted) return;
        mounted = false;
        if (--mounts === 0) { window.removeEventListener("storage", onStorage); browser = undefined; }
      };
    },
    setDecision(next: "granted" | "denied") {
      decision = next;
      try { browser?.localStorage.setItem(key, JSON.stringify({ version: 1, measurement_id: measurementId, site_hostname: hostname, decision })); } catch { /* Keep the explicit choice for this page lifetime. */ }
      notify();
    },
  };
}
export type AnalyticsConsentOwner = ReturnType<typeof createAnalyticsConsentOwner>;
