export type GoogleTag = (...args: unknown[]) => void;
export type GoogleTagOwner = { load(): Promise<GoogleTag> };
export type MeasurementWindow = Window & {
  gtag?: GoogleTag;
  dataLayer?: unknown[];
  google_tag_manager?: Record<string, unknown>;
  __enterGoogleTagV1?: GoogleTagOwner;
};

export function queuedConfig(window: MeasurementWindow, id: string): Record<string, unknown> | null {
  let found: Record<string, unknown> | null = null;
  for (const entry of window.dataLayer ?? []) {
    if (!entry || typeof entry !== "object") continue;
    const args = Array.from(entry as ArrayLike<unknown>);
    if (args[0] === "config" && args[1] === id) {
      if (!args[2] || typeof args[2] !== "object") return {};
      if ((args[2] as Record<string, unknown>).send_page_view !== false) return {};
      found = args[2] as Record<string, unknown>;
    }
  }
  return found;
}

// The owner is per browser, shared by destinations and React mounts. load() is called only after consent.
export function sharedGoogleTag(window: MeasurementWindow, id: string, nonce?: string): GoogleTagOwner {
  if (window.__enterGoogleTagV1) return window.__enterGoogleTagV1;
  let pending: Promise<GoogleTag> | undefined;
  let bootstrapped = false;
  const owner: GoogleTagOwner = {
    load() {
      if (pending) return pending;
      pending = new Promise<GoogleTag>((resolve, reject) => {
        const document = window.document;
        const existing = Array.from(document.querySelectorAll<HTMLScriptElement>("script[src]")).find((script) => {
          try { const url = new URL(script.src, window.location.href); return url.origin === "https://www.googletagmanager.com" && url.pathname === "/gtag/js"; } catch { return false; }
        });
        const hasFunction = typeof window.gtag === "function";
        if (hasFunction && window.google_tag_manager) { resolve(window.gtag!); return; }
        if (hasFunction && !existing && !bootstrapped) { reject(new Error("Use the existing Google tag owner's readiness callback.")); return; }
        window.dataLayer ??= [];
        // Google consumes arguments-object commands, matching a pre-existing gtag queue.
        // eslint-disable-next-line prefer-rest-params
        window.gtag ??= function (...args: unknown[]) { window.dataLayer!.push(arguments); };
        const owned = !existing;
        const script = existing ?? document.createElement("script");
        if (script.dataset.enterGoogleTagStatus === "loaded") { resolve(window.gtag); return; }
        const cleanup = () => {
          window.clearTimeout(timeout);
          script.removeEventListener("load", loaded);
          script.removeEventListener("error", failed);
        };
        const loaded = () => { cleanup(); if (owned) script.dataset.enterGoogleTagStatus = "loaded"; resolve(window.gtag!); };
        const failed = () => {
          cleanup();
          if (owned) script.remove();
          reject(new Error("Google tag did not load; check CSP, blockers and the shared loader."));
        };
        const timeout = window.setTimeout(failed, 15000);
        script.addEventListener("load", loaded, { once: true });
        script.addEventListener("error", failed, { once: true });
        if (owned) {
          if (!bootstrapped) {
            window.gtag("consent", "default", { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
            window.gtag("js", new Date());
            bootstrapped = true;
          }
          script.async = true;
          script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
          const scriptNonce = nonce ?? document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
          if (scriptNonce) script.nonce = scriptNonce;
          script.dataset.enterGoogleTagStatus = "loading";
          document.head.appendChild(script);
        }
      }).catch((error: unknown) => { pending = undefined; throw error; });
      return pending;
    },
  };
  window.__enterGoogleTagV1 = owner;
  return owner;
}

/** Clears the destination's `_ga_<container>` cookie and, unless another destination still uses it, the shared `_ga`. */
export function clearAnalyticsCookies(window: MeasurementWindow, id: string, shared = true) {
  const domains = window.location.hostname.split(".");
  const suffixes = ["", ...domains.slice(0, -1).map((_, index) => `; Domain=.${domains.slice(index).join(".")}`)];
  for (const name of [...(shared ? ["_ga"] : []), `_ga_${id.slice(2)}`]) {
    for (const domain of suffixes) {
      try { window.document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax; Secure${domain}`; } catch { /* Sandboxed cookie storage must not prevent disabling measurement. */ }
    }
  }
}
