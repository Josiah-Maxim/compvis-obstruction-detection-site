"use client";

import { lazy, Suspense } from "react";
import type { AnalyticsConsentSource } from "../../lib/measurement/consent";
import type { GoogleTagOwner } from "../../lib/measurement/google-tag";

const Client = lazy(() => import("./google-analytics-client").then((module) => ({ default: module.GoogleAnalyticsClient })));
export function GoogleAnalyticsLoader(props: { lang?: string; consent?: AnalyticsConsentSource; googleTag?: GoogleTagOwner; nonce?: string }) {
  return <Suspense fallback={null}><Client {...props} /></Suspense>;
}
