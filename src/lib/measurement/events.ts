import installation from "../../../enter.ga4.json";
import { readGA4Config } from "./config.ts";
import { trackGA4Event, type AnalyticsEventParams } from "./ga4.ts";

const config = readGA4Config(installation);

export function trackGoogleAnalyticsEvent(name: string, params?: AnalyticsEventParams): boolean {
  return !!config && typeof window !== "undefined" && trackGA4Event(window, config.measurement_id, name, params);
}
