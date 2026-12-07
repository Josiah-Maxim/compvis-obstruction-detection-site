# Consent-owned Google Analytics installation

This module implements the public `enter_ga4_config_v1` installation prepared after the user selects **their own** GA4 account/property/web stream through the existing Connector. It is independent of Enter Analytics. Keep existing Enter instrumentation intact; no platform credential, Google API secret, access token, account identifier or arbitrary endpoint belongs in a generated site.

## Controlled installation contract

`enter.ga4.json` at the project root is the reviewed, public build configuration. The checked-in measurement ID and hostname are `null`: no destination, readback marker, consent UI, Google script, cookie or event is enabled by default. Configure it only with the Connector-selected stream's measurement ID and the **current actual published hostname** (the user's custom domain, otherwise the exact published Enter hostname). No scheme, port, wildcard, path, preview origin or guessed hostname:

```json
{
  "version": 1,
  "provider": "google_analytics_4",
  "measurement_id": "G-USERSELECTED123",
  "site_hostname": "www.example.com",
  "consent": { "required": true, "purpose": "analytics", "source": "site_consent_owner" },
  "loader": { "reuse_existing": true, "allow_duplicate_initialization": false },
  "config": { "send_page_view": false },
  "installed": false
}
```

The example ID is documentation only. Never copy it as a default or infer it from Enter's own analytics. `readGA4Config` accepts only this exact shape, including nested fields; invalid or absent configuration fails closed. `installed:false` describes a prepared source edit, not runtime state. Do not turn it to `true`: publication and measurement receipts belong to the host, independently of this file.

The public server component `src/components/measurement/google-analytics-head.tsx` emits this inert HTML only when the configuration is valid:

```html
<meta name="enter-ga4-installation" content="{&quot;version&quot;:1,&quot;measurement_id&quot;:&quot;G-USERSELECTED123&quot;,&quot;site_hostname&quot;:&quot;www.example.com&quot;}">
```

Read `content` as HTML-decoded JSON. Match all three values to the current Connector binding and fetch the document on the exact published hostname/revision using the normal host publication/readback workflow. A marker proves that the configured adapter was included in that public document. It does **not** prove visitor consent, script execution, event delivery or ownership of a GA4 stream. No publication revision is fabricated in the marker. Binding/domain changes require a new reviewed config edit, publish and exact-host readback; the browser rejects a hostname mismatch, HTTP and non-default HTTPS ports.

## New-template behavior

The canonical static/multilingual layouts include `<GoogleAnalyticsHead />` and `<GoogleAnalytics />`. The small entry lazily loads `google-analytics-client.tsx` only for a valid explicit installation, keeping the optional runtime/preferences out of an unconfigured site's initial script budget. Hybrid imports these same reusable source files and root configuration; it adds no separate tracker or consent manager and grants no additional server-publishing capabilities.

For sites with no existing consent owner, `site_consent_owner` enables `analytics-consent.tsx`: an accessible, non-modal preference region with equally available Accept/Refuse controls, a persistent Change preferences button, keyboard focus return, status announcement, mobile wrapping and existing color/spacing tokens. There is no prechecked checkbox. Only an explicit Accept stores `granted`. A previous real decision is restored for the same hostname/measurement ID; malformed storage, missing storage and a fresh visitor start declined/unknown. Refusal and later withdrawal persist, storage changes propagate across tabs, and users can revise either choice. Blocked storage permits a session-only choice.

`consent.ts` exposes `AnalyticsConsentSource`: `getSnapshot(): boolean` (strict `true` grants) and `subscribe(listener): unsubscribe`. `createGA4Adapter({config,window,consent,nonce?,googleTag?})` returns `navigate()`, `track(name,params?)`, `getStatus()` and `dispose()`. The runtime reads consent before loading and before every event. It holds no event backlog: routes/actions before consent or while declined are dropped. Script readiness rechecks consent, so revoking during preload never queues a destination config or pageview. A failure/CSP blocker remains uncollected and can retry on a later consent revision/navigation.

After acceptance the browser inserts one asynchronous external `gtag/js` script, defaults Google consent to denied before bootstrapping, and grants analytics only when the shared loader is ready. Configuration sets `send_page_view:false`, disables Google signals/ad personalization, and sends an explicit initial pageview. The Next `usePathname` binding calls `navigate()` after SPA navigation. Repeated effects, same-path query/hash changes and simultaneous mounts do not emit another pageview; navigating away and back emits one visit each. Immediate React lifecycle remounts share the destination state. Withdrawal sets `ga-disable-<measurementId>`, clears the destination's `_ga_<id>` cookie on applicable domain suffixes, and blocks future adapter events. Google's analytics consent and the `_ga` client cookie are shared by every destination on the page, so they are denied/cleared only when no other destination remains enabled; a destination that still has consent keeps measuring. Reacceptance measures the current page once without a second config/script. Final disposal unsubscribes, disables the destination and prevents delayed delivery.

Page locations use the configured HTTPS hostname and current pathname; query strings, fragments and document referrer/title are not copied into event parameters. Pathnames themselves must not contain personal data or secrets. `trackGoogleAnalyticsEvent` in `events.ts` is for one semantic action handler:

```tsx
import { trackGoogleAnalyticsEvent } from "@/lib/measurement/events";
// In the real site's existing button/action handler, after the action occurs:
trackGoogleAnalyticsEvent("request_demo", { event_id: "opaque-action-id" });
```

Custom event names are bounded; automatic/reserved names are rejected. Only finite numeric `value`, three-letter `currency`, and opaque `event_id` parameters are accepted. No inputs, emails, cookies, tokens, form data, arbitrary URLs/properties or user IDs are collected. Repeated `event_id` values are deduplicated across mounts/destination calls (bounded to the latest 256). Without `event_id`, each deliberate handler invocation is a distinct action. A `true` return means a command was handed to the consent-approved tag, not that Google acknowledged ingestion.

## Migrating an existing generated site through normal Chat

1. Read the current site source, consent manager, Google tags, routing and CSP. Preserve the user's existing pages, Enter instrumentation, GSC verification META in `enter/head-snippets.html`, sitemap and build/render policy. Do not replace the whole template or install another consent UI if the site already owns consent.
2. Copy the reusable `src/lib/measurement/{config,consent,google-tag,ga4,events}.ts` and `src/components/measurement/{google-analytics,google-analytics-loader,google-analytics-client,google-analytics-head,analytics-consent}.tsx` plus `measurement.css` into the same paths. Copy/merge **only** the controlled `enter.ga4.json` prepared from the selected binding. The real code assets ship in this template; no backend injection or deployment mechanism is required.
3. If no consent owner exists, use `site_consent_owner` and the included functioning preferences UI. Translate its two copy dictionaries to the site's supported locales if needed. If an existing manager owns analytics consent, set `source` to `existing_site_consent_manager` and supply its actual state and subscription in a client wrapper:

   ```tsx
   "use client";
   import { GoogleAnalytics } from "@/components/measurement/google-analytics";
   import { consentManager } from "./existing-consent-manager";
   const analyticsConsent = {
     getSnapshot: () => consentManager.analyticsAllowed() === true,
     subscribe: (changed: () => void) => consentManager.onChange(changed),
   };
   export function SiteMeasurement() {
     return <GoogleAnalytics consent={analyticsConsent} />;
   }
   ```

   Adapt the two manager methods to the site's real API, including real withdrawal notifications; they are illustrative existing-site methods, not provided exports. The manager owns its own accessible preference controls. The existing-manager mode without an actual callback source fails closed and shows no second consent UI. Do not translate a generic marketing/terms checkbox into analytics consent.
4. Mount `<GoogleAnalyticsHead />` once in every applicable root layout's `<head>`, **after** any required first `<EnterPreviewInstrumentation />`, and mount the client adapter/wrapper once in `<body>`. Both language-entry and language-content layouts need the binding. Preserve `<EnterAnalytics />`. In another router, call `adapter.navigate()` once after completed navigation; do not add history monkey-patches or a second pageview effect.
5. Migrate the selected measurement ID to this single pageview owner: remove its old automatic inline snippet/config and duplicate route listeners while preserving unrelated GSC META and other destinations. In that GA4 stream's Enhanced measurement settings, turn **off Page changes based on browser history**. `send_page_view:false` alone does not disable that Google-side setting. Other independently installed automatic tags must not remain active for this destination. Existing automatic config detected in the shared dataLayer is blocked rather than initialized twice. A pre-existing controlled config with `send_page_view:false` is reused.
6. Reuse an existing shared Google tag loader by passing `googleTag={{load: existingLoaderReady}}` from the client wrapper: `load()` must return a promise resolving to the site's actual `gtag` function **after** readiness; it must respect the same consent owner. Do not recreate an eager loader. The default loader reuses a discoverable `gtag/js` script, waits for its load, or adopts an already initialized Google tag; it never inserts a second such script. An opaque existing loader with no readiness signal must be explicitly adapted. Revoke before its promise resolves is still safe. A legacy script that already collected before this adapter cannot be retroactively made consent-safe; migrate that script's ownership first.
7. For an existing strict CSP, pass the real request nonce as the adapter's `nonce` (or let it inherit an existing script's `.nonce`). No inline JavaScript, `eval`, new policy header or `unsafe-inline` is introduced. Keep the site's approved policy; once analytics is chosen, it needs its existing approved Google script/connect/image origins (normally `www.googletagmanager.com`, `*.google-analytics.com`, and `*.analytics.google.com`). A blocker stays a failure, not successful collection. Do not embed a nonce or secrets in `enter.ga4.json`.
8. Review the concrete file diff in normal Chat, run targeted checks, publish through the normal existing site workflow, and have the host match the inert marker against that **actual** publication and Connector binding. Root/default templates remain disabled until these user-specific edits are made. No branch, deployment config, domain, cloud resource or publishing mechanism needs to be changed by this adapter.

## Bounded validation and real collection acceptance

In the code_template repository (these tests are not shipped to generated projects), `node --test --experimental-strip-types src/lib/measurement/ga4.test.ts enter/test/ga4-installation.test.mjs` runs offline configuration/runtime tests and an installation consumer fixture that compiles the real React head/consent source and clicks its actual accept/refuse/revise controls against a simulated Google script. It covers preconsent, consent during preload, withdrawal/reacceptance, SPA navigation, duplicate mounts/strict lifecycle, prior/existing loaders, custom-event deduplication, CSP nonce, failure/retry and persistence. It preserves a GSC META in the fixture. Existing `enter/test/head-snippets.test.mjs` and `src/seo/public-sitemap.test.ts` remain independent regression checks.

Tests and builds do not contact Google, send external events, call paid APIs, publish a site, prove production CSP/consent UX, or establish ingestion. Final real acceptance is separate: record the selected Connector stream, exact published hostname/revision and successful marker readback; verify the Enhanced measurement setting; on that real site a fresh visitor refuses (no GA requests), then explicitly accepts, navigates and performs a uniquely identified safe action; revoke and navigate again (no GA requests). With authorization for that real collection exercise, confirm pageview/action and `hostName` for that **exact hostname and selected stream** in Realtime/debug evidence. Global stream traffic or an event from another hostname is insufficient, and a zero/empty report is unknown rather than successful installation. No such external collection is performed by the source-completion tests.
