export type GA4Config = {
  version: 1;
  provider: "google_analytics_4";
  measurement_id: string;
  site_hostname: string;
  consent: { required: true; purpose: "analytics"; source: "site_consent_owner" | "existing_site_consent_manager" };
  loader: { reuse_existing: true; allow_duplicate_initialization: false };
  config: { send_page_view: false };
  installed: false;
};

function record(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

// Only public, reviewed installation fields are accepted; disabled templates have no destination.
export function readGA4Config(value: unknown): GA4Config | null {
  if (!record(value, ["version", "provider", "measurement_id", "site_hostname", "consent", "loader", "config", "installed"])) return null;
  if (value.version !== 1 || value.provider !== "google_analytics_4" || value.installed !== false) return null;
  if (typeof value.measurement_id !== "string" || !/^G-[A-Z0-9]{4,20}$/.test(value.measurement_id)) return null;
  if (typeof value.site_hostname !== "string" || value.site_hostname.length > 253
    || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value.site_hostname)) return null;
  if (!record(value.consent, ["required", "purpose", "source"]) || value.consent.required !== true
    || value.consent.purpose !== "analytics" || !["site_consent_owner", "existing_site_consent_manager"].includes(String(value.consent.source))) return null;
  if (!record(value.loader, ["reuse_existing", "allow_duplicate_initialization"]) || value.loader.reuse_existing !== true || value.loader.allow_duplicate_initialization !== false) return null;
  if (!record(value.config, ["send_page_view"]) || value.config.send_page_view !== false) return null;
  return value as GA4Config;
}

export function matchesPublishedSite(config: GA4Config, location: Pick<Location, "protocol" | "hostname" | "port">): boolean {
  return location.protocol === "https:" && location.hostname === config.site_hostname && (!location.port || location.port === "443");
}

export function installationMarker(value: unknown): string | null {
  const config = readGA4Config(value);
  return config ? JSON.stringify({ version: 1, measurement_id: config.measurement_id, site_hostname: config.site_hostname }) : null;
}
