import { matchesPublishedSite, readGA4Config, type GA4Config } from "./config.ts";
import { analyticsConsentGranted, type AnalyticsConsentSource } from "./consent.ts";
import { clearAnalyticsCookies, queuedConfig, sharedGoogleTag, type GoogleTag, type GoogleTagOwner, type MeasurementWindow } from "./google-tag.ts";

export type AnalyticsEventParams = { value?: number; currency?: string; event_id?: string };
type Subscriber = { consent: AnalyticsConsentSource };
type Destination = {
  window: MeasurementWindow;
  config: GA4Config;
  loader: GoogleTagOwner;
  subscribers: Set<Subscriber>;
  configured: boolean;
  enabled: boolean;
  loading: boolean;
  tag?: GoogleTag;
  error?: string;
  lastPage: string | null;
  eventIds: Set<string>;
};
type RuntimeWindow = MeasurementWindow & { __enterGa4V1?: Map<string, Destination> };

function allowed(state: Destination): boolean {
  return matchesPublishedSite(state.config, state.window.location) && state.subscribers.size > 0
    && [...state.subscribers].every(({ consent }) => analyticsConsentGranted(consent));
}
function disable(state: Destination) {
  (state.window as unknown as Record<string, unknown>)[`ga-disable-${state.config.measurement_id}`] = true;
}
function revoke(state: Destination) {
  disable(state);
  if (!state.enabled) return;
  state.enabled = false;
  state.lastPage = null;
  // Google consent and the `_ga` client cookie are shared by every destination on the page:
  // withdraw them only with the last enabled destination; otherwise only this one stops.
  const last = ![...((state.window as RuntimeWindow).__enterGa4V1?.values() ?? [])].some((other) => other !== state && other.enabled);
  if (last) {
    try { state.tag?.("consent", "update", { analytics_storage: "denied" }); } catch { state.error = "The shared Google tag rejected consent withdrawal."; }
  }
  clearAnalyticsCookies(state.window, state.config.measurement_id, last);
}
function page(state: Destination) {
  if (!state.enabled || !allowed(state)) return;
  const pathname = state.window.location.pathname;
  const location = `https://${state.config.site_hostname}${pathname}`;
  if (state.lastPage === location) return;
  state.tag!("event", "page_view", { send_to: state.config.measurement_id, page_location: location, page_path: pathname, page_referrer: state.lastPage ?? "" });
  state.lastPage = location;
}
function activate(state: Destination) {
  if (!allowed(state) || !state.tag) return;
  try {
    if (!state.configured) {
      const existing = queuedConfig(state.window, state.config.measurement_id);
      if (existing && existing.send_page_view !== false) {
        state.error = "Remove the destination's automatic/legacy Google config before installing this adapter.";
        disable(state);
        return;
      }
      if (existing) state.configured = true;
    }
    (state.window as unknown as Record<string, unknown>)[`ga-disable-${state.config.measurement_id}`] = false;
    if (!state.enabled) state.tag("consent", "update", { analytics_storage: "granted" });
    if (!state.configured) {
      state.tag("config", state.config.measurement_id, {
        send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
        page_location: `https://${state.config.site_hostname}${state.window.location.pathname}`, page_referrer: "",
      });
      state.configured = true;
    }
    state.enabled = true;
    state.error = undefined;
    page(state);
  } catch {
    state.error = "The shared Google tag could not initialize.";
    revoke(state);
  }
}
function refresh(state: Destination) {
  if (!allowed(state)) { revoke(state); return; }
  if (state.tag) { activate(state); return; }
  if (state.loading) return;
  state.loading = true;
  const failed = () => { state.loading = false; state.error = "Google tag unavailable; check CSP, blockers or the existing loader."; disable(state); };
  try {
    void state.loader.load().then((tag) => {
      state.loading = false;
      state.tag = tag;
      activate(state);
    }).catch(failed);
  } catch { failed(); }
}
function track(state: Destination, name: string, params: AnalyticsEventParams = {}): boolean {
  if (!state.enabled || !allowed(state) || typeof name !== "string" || !/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(name)
    || /^(?:page_view|session_start|first_visit|user_engagement|gtag\.|ga_|google_|firebase_)/.test(name)) return false;
  if (!params || typeof params !== "object" || Array.isArray(params) || Object.keys(params).some((key) => !["value", "currency", "event_id"].includes(key))) return false;
  if (params.value !== undefined && (typeof params.value !== "number" || !Number.isFinite(params.value))) return false;
  if (params.currency !== undefined && (typeof params.currency !== "string" || !/^[A-Z]{3}$/.test(params.currency))) return false;
  if (params.event_id !== undefined && (typeof params.event_id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(params.event_id))) return false;
  if (params.event_id && state.eventIds.has(params.event_id)) return false;
  try {
    state.tag!("event", name, { ...params, send_to: state.config.measurement_id, page_location: `https://${state.config.site_hostname}${state.window.location.pathname}`, page_referrer: "" });
    if (params.event_id) {
      state.eventIds.add(params.event_id);
      if (state.eventIds.size > 256) state.eventIds.delete(state.eventIds.values().next().value!);
    }
    return true;
  } catch { disable(state); state.enabled = false; return false; }
}

export function createGA4Adapter(options: {
  config: unknown; window: MeasurementWindow; consent: AnalyticsConsentSource; nonce?: string; googleTag?: GoogleTagOwner;
}) {
  const config = readGA4Config(options.config);
  const window = options.window as RuntimeWindow;
  const unavailable = config ? "wrong_hostname" : "disabled";
  if (!config || !matchesPublishedSite(config, window.location)) {
    return { navigate() {}, track: (_name: string, _params?: AnalyticsEventParams) => false, dispose() {}, getStatus: () => ({ state: unavailable }) };
  }
  window.__enterGa4V1 ??= new Map();
  let state = window.__enterGa4V1.get(config.measurement_id);
  if (!state) {
    if (options.googleTag && !window.__enterGoogleTagV1) window.__enterGoogleTagV1 = options.googleTag;
    state = { window, config, loader: window.__enterGoogleTagV1 ?? sharedGoogleTag(window, config.measurement_id, options.nonce), subscribers: new Set(), configured: false, enabled: false, loading: false, lastPage: null, eventIds: new Set() };
    window.__enterGa4V1.set(config.measurement_id, state);
    disable(state);
  }
  const destination = state;
  const subscriber = { consent: options.consent };
  destination.subscribers.add(subscriber);
  let disposed = false;
  let unsubscribe: () => void = () => {};
  try { unsubscribe = options.consent.subscribe(() => { if (!disposed) refresh(destination); }); }
  catch { destination.subscribers.delete(subscriber); destination.error = "The existing consent source could not subscribe."; }
  refresh(destination);
  return {
    navigate() { if (!disposed) refresh(destination); },
    track(name: string, params?: AnalyticsEventParams) { return !disposed && destination.subscribers.has(subscriber) && track(destination, name, params); },
    dispose() {
      if (disposed) return;
      disposed = true;
      try { unsubscribe(); } catch { destination.error = "The consent source could not unsubscribe."; } finally {
        destination.subscribers.delete(subscriber);
        if (!destination.subscribers.size) {
          disable(destination);
          // React's immediate setup/cleanup/setup cycle must not create a second pageview.
          queueMicrotask(() => { if (!destination.subscribers.size) revoke(destination); });
        } else refresh(destination);
      }
    },
    getStatus() {
      return { state: disposed ? "disposed" : destination.error ? "blocked" : !allowed(destination) ? "waiting_for_consent" : destination.enabled ? "active" : "loading", reason: destination.error };
    },
  };
}
export type GA4Adapter = ReturnType<typeof createGA4Adapter>;

// Call from one semantic site action handler; provide event_id to deduplicate retried actions.
export function trackGA4Event(window: MeasurementWindow, measurementId: string, name: string, params?: AnalyticsEventParams): boolean {
  const state = (window as RuntimeWindow).__enterGa4V1?.get(measurementId);
  return !!state && track(state, name, params);
}
