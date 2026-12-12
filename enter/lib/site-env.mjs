// Site environment, origin and site-wide indexing policy. The single
// implementation shared by the Next.js build (src/seo/config.ts, robots,
// entry page) and the artifact tools (postbuild, seo-check, browser-check).
// Plain JavaScript without dependencies so both runtimes import this file.

/** Default Enter publish domain; used only when the platform injected no origin. */
export const PLATFORM_PUBLISH_SUFFIX = "prod.enter.pro";

/**
 * Origin of `pnpm seo:verify` builds when the platform injected none. The
 * `.invalid` TLD never resolves, and those builds are never published: they
 * exist so the production-only checks (canonical, hreflang, sitemap) also run
 * inside the workspace.
 */
export const VERIFY_ORIGIN = "https://verify.enter.invalid";

export function normalizeOrigin(value) {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

/** "production", "development" or "preview" (the value for anything else, including unset). */
export function siteEnvironment(env = process.env) {
  const value = String(env.ENTER_SITE_ENV || "").trim().toLowerCase();
  return value === "production" || value === "development" ? value : "preview";
}

/**
 * Absolute site origin and its source, in priority order:
 * platform (ENTER_SITE_ORIGIN: the primary domain the platform injects into
 * publish builds and scans) > seo_config (seo.config.json `site.origin`) >
 * verify (`pnpm seo:verify`) > platform_default (a production build that only
 * knows its Cloudflare project name).
 */
export function resolveSiteOrigin({ env = process.env, configOrigin, environment = siteEnvironment(env) } = {}) {
  const platform = normalizeOrigin(env.ENTER_SITE_ORIGIN);
  if (platform) return { origin: platform, source: "platform" };
  const configured = normalizeOrigin(configOrigin);
  if (configured) return { origin: configured, source: "seo_config" };
  if (String(env.ENTER_SEO_VERIFY || "") === "1") return { origin: VERIFY_ORIGIN, source: "verify" };
  const projectName = env.CLOUDFLARE_PROJECT_NAME;
  if (environment === "production" && projectName && /^[a-z0-9-]+$/i.test(projectName)) {
    return { origin: `https://${projectName.toLowerCase()}.${PLATFORM_PUBLISH_SUFFIX}`, source: "platform_default" };
  }
  return { origin: null, source: null };
}

/**
 * Site-wide reasons pages are noindex; empty when the site may be indexed.
 * These site-wide restrictions remain authoritative over per-page settings.
 */
export function siteIndexingReasons({ environment, origin, indexing }) {
  const reasons = [];
  if (environment !== "production") reasons.push(`environment:${environment}`);
  if (!origin) reasons.push("origin:unknown");
  if (indexing === "noindex") reasons.push("site:noindex");
  return reasons;
}

/**
 * A production build without an origin would publish the whole site noindex
 * (robots.txt Disallow, no sitemap). Returns the actionable error, or null when
 * the build may proceed: non-production builds, a known origin, or a site that
 * deliberately chose noindex.
 */
export function missingProductionOrigin({ environment, origin, indexing }) {
  if (environment !== "production" || origin || indexing === "noindex") return null;
  return [
    "Production build has no site origin, so the whole site would be published noindex (robots.txt Disallow: /, no sitemap).",
    "Set ENTER_SITE_ORIGIN=https://<published-domain> (the platform publish build injects it),",
    "or add \"origin\": \"https://<published-domain>\" to site in seo.config.json (site.origin).",
    "To keep the site out of search engines on purpose, set \"indexing\": \"noindex\" in seo.config.json.",
    "For a local check without publishing, run `pnpm seo:verify` or `pnpm build` (preview).",
  ].join("\n");
}

/** Format an application page path using the slash convention inlined by withEnter. */
export function formatPagePath(pathname, trailingSlash = process.env.ENTER_SITE_TRAILING_SLASH !== "false") {
  const clean = pathname.replace(/\/+$/, "");
  return clean && !trailingSlash ? clean : `${clean}/`;
}

export function appPagePath(language, pathname, { defaultLocaleAtRoot = false, fallbackLanguage } = {}) {
  return formatPagePath(defaultLocaleAtRoot && language === fallbackLanguage ? pathname : `/${language}${pathname}`);
}

export function prefixedLanguages({ languages, fallbackLanguage, defaultLocaleAtRoot }) {
  return defaultLocaleAtRoot ? languages.filter(language => language !== fallbackLanguage) : languages;
}

/** URL path of a page's Markdown twin: "/en/about/" -> "/en/about/index.md", "/en/a" -> "/en/a.md". */
export function markdownUrlPath(pagePath) {
  return pagePath.endsWith("/") ? `${pagePath}index.md` : `${pagePath}.md`;
}

/** Site identity for one locale: seo.config.json `site` merged with `site.locales[locale]`. */
export function siteIdentity(site, locale) {
  const { locales, ...base } = site || {};
  return { ...base, ...((locales && locales[locale]) || {}) };
}
