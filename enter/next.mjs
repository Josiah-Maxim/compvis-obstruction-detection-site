// Platform-owned Next.js configuration for Enter projects.
//
// The template's next.config.ts wraps project options with `withEnter()`.
// It defaults to static export and selects a standalone server compiler only
// when enter.render.json explicitly requests it, wires the visual-editor
// source attributes for dev servers and preview builds, and keeps the dev
// server reachable through the Enter preview proxy.

import { createRequire } from "node:module";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";
import { siteEnvironment as environmentFromEnv } from "./lib/site-env.mjs";
import { loadRenderPolicy } from "./lib/render-policy.mjs";
import { runtimeRelease } from "./lib/runtime-release.mjs";
import { DEFAULT_EDITOR_ORIGINS } from "./preview/instrumentation.mjs";
import { legacyEntryError } from "./lib/legacy-entry.mjs";
import { publicLinkError } from "./lib/public-links.mjs";

const require = createRequire(import.meta.url);
const sourceLoader = require.resolve("./dev/source-loader.cjs");

// Preview iframes are served from per-project subdomains; Next.js blocks
// cross-origin access to dev resources (/_next/*, the HMR socket) unless the
// origin is allowlisted. Extra hosts: ENTER_ALLOWED_DEV_ORIGINS=a.com,*.b.com
// Next admits localhost implicitly, but a 0.0.0.0 listener does not admit the
// IPv4 loopback Origin used by in-sandbox browser checks.
// Only the live dev-preview host families (backend DEV_PREVIEW_HOST: prod
// <pid>.live-preview.enter.pro, beta <pid>.preview-beta.*, dev
// <pid>-preview.dev.knoffice.tech; `*` is one DNS label) and the exact editor
// hosts. Published sites (*.prod.enter.pro) and snapshot previews
// (*.preview.enter.pro, *.preview.enterapp.pro) are never dev origins.
const DEFAULT_DEV_ORIGINS = [
  "*.live-preview.enter.pro", "*.preview-beta.enter.pro", "*.preview-beta.enterapp.pro", "*.dev.knoffice.tech",
  ...DEFAULT_EDITOR_ORIGINS.map((origin) => new URL(origin).hostname),
  "127.0.0.1",
];

// Analytics keys the platform writes to `.env`; inlined so the client bundle
// can hand them to @enter-pro/analytics-sdk (see src/analytics.ts).
const PUBLIC_ENV_KEYS = [
  "VITE_ENTER_ANALYTICS_ENABLED",
  "VITE_ENTER_ANALYTICS_TOKEN",
  "VITE_ENTER_PROJECT_ID",
  "VITE_ENTER_ANALYTICS_ENDPOINT",
  "VITE_ENTER_ANALYTICS_DEFINITIONS_ENDPOINT",
  "VITE_ENTER_ANALYTICS_DEBUG",
];

const SOURCE_RULE_GLOBS = ["*.tsx", "*.jsx"];

/** Dev servers are "development"; builds are "production" or "preview" (see lib/site-env.mjs). */
export function siteEnvironment(phase) {
  if (phase === PHASE_DEVELOPMENT_SERVER) return "development";
  return environmentFromEnv(process.env) === "production" ? "production" : "preview";
}

function publicEnv() {
  const env = {};
  for (const key of PUBLIC_ENV_KEYS) {
    if (typeof process.env[key] === "string") env[key] = process.env[key];
  }
  return env;
}

function allowedDevOrigins(extra = []) {
  const fromEnv = (process.env.ENTER_ALLOWED_DEV_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return [...new Set([...DEFAULT_DEV_ORIGINS, ...fromEnv, ...extra])];
}

function withSourceRules(turbopack = {}) {
  const rules = { ...(turbopack.rules || {}) };
  for (const glob of SOURCE_RULE_GLOBS) {
    const existing = rules[glob];
    const enterRule = {
      condition: { not: "foreign" },
      loaders: [sourceLoader],
    };
    rules[glob] = existing ? [].concat(existing, enterRule) : [enterRule];
  }
  return { ...turbopack, rules };
}

export function withEnter(projectConfig = {}) {
  return async (phase, context) => {
    // Dev servers and direct `next build` runs stop on Vite-style entry files too.
    const legacy = legacyEntryError(process.cwd());
    if (legacy) throw new Error(legacy);
    // Next follows links when it copies or serves public/; direct `next build` runs stop here too.
    const links = publicLinkError(process.cwd());
    if (links) throw new Error(links);
    const base = typeof projectConfig === "function" ? await projectConfig(phase, context) : projectConfig;
    const environment = siteEnvironment(phase);
    const policy = loadRenderPolicy();
    const server = policy?.deployment === "server";
    const release = server ? runtimeRelease() : null;
    const trailingSlash = server || base.trailingSlash !== false;
    const annotateSources = environment !== "production";
    const inSandbox = process.cwd().startsWith("/workspace");

    const config = {
      ...base,
      // Static exports use directory indexes by default. A migrated site can
      // preserve slashless canonical URLs with Next’s flat HTML export.
      output: server ? "standalone" : "export",
      ...(server ? { outputFileTracingRoot: process.env.NEXT_PRIVATE_OUTPUT_TRACE_ROOT || base.outputFileTracingRoot || process.cwd(), htmlLimitedBots: /.*/, assetPrefix: release.asset_prefix || "" } : {}),
      trailingSlash,
      images: { ...(base.images || {}), unoptimized: true },
      // The live-preview readiness probe recognizes Next.js by this header.
      poweredByHeader: true,
      devIndicators: false,
      productionBrowserSourceMaps: false,
      env: {
        ...publicEnv(), ...(base.env || {}),
        ENTER_SITE_ENV: environment,
        ENTER_SITE_TRAILING_SLASH: String(trailingSlash),
        ...(process.env.ENTER_SITE_ORIGIN ? { ENTER_SITE_ORIGIN: process.env.ENTER_SITE_ORIGIN } : {}),
        ...(process.env.ENTER_SEO_VERIFY ? { ENTER_SEO_VERIFY: process.env.ENTER_SEO_VERIFY } : {}),
        ENTER_RENDER_DEPLOYMENT: server ? "server" : "static", ENTER_RENDER_POLICY: policy ? JSON.stringify(policy) : "",
      },
      allowedDevOrigins: allowedDevOrigins(base.allowedDevOrigins),
      // src/app/global-not-found.tsx is the exported 404.html. Next 16.4 still
      // gates the file behind this flag (the webpack compiler ignores it otherwise).
      // agentUpgrade: false turns off Next's agent upgrade nudge, which fails
      // agent-run builds (SecurityFatalError) whenever a new advisory lands;
      // the platform owns the pinned Next version.
      experimental: { ...(base.experimental || {}), globalNotFound: true, agentUpgrade: false },
    };

    // Preview builds run in /workspace/build-<commit> with node_modules symlinked
    // to /workspace/thread/node_modules. Turbopack refuses a symlink whose target
    // lies outside its root (the project dir by default), so the root has to be
    // the common ancestor. ENTER_TURBOPACK_ROOT overrides it for other layouts.
    const turbopackRoot = (process.env.ENTER_TURBOPACK_ROOT || "").trim() || (inSandbox ? "/workspace" : config.outputFileTracingRoot || "");
    if (annotateSources || turbopackRoot) {
      config.turbopack = annotateSources ? withSourceRules(base.turbopack) : { ...(base.turbopack || {}) };
      if (turbopackRoot && !config.turbopack.root) config.turbopack.root = turbopackRoot;
    }

    const polling = process.env.ENTER_DEV_POLLING ?? (inSandbox ? "1" : "0");
    if (polling !== "0" && phase === PHASE_DEVELOPMENT_SERVER) {
      // Sandbox workspaces sit on network storage where inotify is unreliable.
      config.watchOptions = { pollIntervalMs: 500, ...(base.watchOptions || {}) };
    }

    return config;
  };
}
