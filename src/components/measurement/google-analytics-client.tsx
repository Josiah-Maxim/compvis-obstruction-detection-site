"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import installation from "../../../enter.ga4.json";
import { readGA4Config } from "../../lib/measurement/config";
import { createAnalyticsConsentOwner, type AnalyticsConsentSource } from "../../lib/measurement/consent";
import { createGA4Adapter, type GA4Adapter } from "../../lib/measurement/ga4";
import type { GoogleTagOwner } from "../../lib/measurement/google-tag";
import { AnalyticsConsent } from "./analytics-consent";
import "./measurement.css";

const config = readGA4Config(installation);
const siteConsent = config?.consent.source === "site_consent_owner" ? createAnalyticsConsentOwner(config.measurement_id, config.site_hostname) : null;

export function GoogleAnalyticsClient({ lang = "en", consent, googleTag, nonce }: {
  lang?: string; consent?: AnalyticsConsentSource; googleTag?: GoogleTagOwner; nonce?: string;
}) {
  const pathname = usePathname();
  const adapter = useRef<GA4Adapter | null>(null);
  const source = consent ?? siteConsent;
  useEffect(() => {
    if (!config || !source) return;
    const unmountConsent = source === siteConsent ? siteConsent.mount(window) : undefined;
    const current = createGA4Adapter({ config, window, consent: source, googleTag, nonce });
    adapter.current = current;
    return () => { current.dispose(); adapter.current = null; unmountConsent?.(); };
  }, [source, googleTag, nonce]);
  useEffect(() => { adapter.current?.navigate(); }, [pathname]);
  return config && source === siteConsent && siteConsent ? <AnalyticsConsent owner={siteConsent} lang={lang} /> : null;
}
