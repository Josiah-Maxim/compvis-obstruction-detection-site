// Pure metadata resolution: route override > page default > site default.
// No Next.js or file-system imports, so it runs under `node --test`.

import { appPagePath, formatPagePath, siteIdentity, siteIndexingReasons, type LocaleRouting } from "../../enter/lib/site-env.mjs";
import { renderPolicyAllowsSeo, routeIndexingReasons } from "../../enter/lib/render-policy-values.mjs";
import type {
  Indexing,
  LocalizedSite,
  PageDefaults,
  PageOverride,
  PageRouteParams,
  ResolveContext,
  ResolvedPage,
  RouteDefinition,
  SeoConfig,
  SourceRef,
} from "./types.ts";

const SEO_CONFIG_FILE = "seo.config.json";

const ROUTE_SEGMENT = /^(?:\[\[\.\.\.([^\[\].]+)\]\]|\[\.\.\.([^\[\].]+)\]|\[([^\[\].]+)\])$/;

export function routeParameter(segment: string) {
  const match = ROUTE_SEGMENT.exec(segment);
  if (!match) return null;
  const [, optionalRest, requiredRest, single] = match;
  return { name: optionalRest ?? requiredRest ?? single, rest: !single, optional: Boolean(optionalRest) };
}

/**
 * Fills `[param]`, `[...param]` and `[[...param]]` segments. An omitted optional
 * catch-all resolves to the parent path; any other missing param or a malformed
 * pattern throws so a broken sitemap never ships.
 */
export function fillPath(pattern: string, params: PageRouteParams = {}): string {
  const segments = pattern.split("/");
  const filled: string[] = [];
  segments.forEach((segment, index) => {
    if (!/[\[\]]/.test(segment)) return void filled.push(segment);
    const param = routeParameter(segment);
    const last = segments.slice(index + 1).every((part) => part === "");
    if (!param || (param.rest && !last)) throw new Error(`Malformed route pattern ${pattern}`);
    const value = Object.hasOwn(params, param.name) ? params[param.name] : undefined;
    const parts = typeof value === "string" ? (value === "" ? [] : value.split("/")) : value ?? [];
    if (parts.length === 0) {
      if (param.optional) return;
      throw new Error(`Missing route param "${param.name}" for ${pattern}`);
    }
    if (typeof value !== "string" && !param.rest) throw new Error(`Expected a string for route param "${param.name}" in ${pattern}`);
    filled.push(parts.map((part) => encodeURIComponent(part)).join("/"));
  });
  return filled.join("/") || "/";
}

export function localizedPath(locale: string, path: string, routing?: LocaleRouting): string {
  return appPagePath(locale, path, routing);
}

export function absoluteUrl(value: string | null | undefined, origin: string | null): string | null {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (!origin) return null;
  return `${origin}${value.startsWith("/") ? "" : "/"}${value}`;
}

/** Size hint for og:image; known only for the site default image, never guessed for other images. */
export function socialImageSize(
  config: SeoConfig,
  image: string | null | undefined,
): { width: number; height: number } | undefined {
  const { default_social_image: fallback, default_social_image_size: size } = config.site;
  if (!image || !size || image !== fallback) return undefined;
  return size;
}

/** Open Graph expects language_TERRITORY; a bare language code needs a default region. */
const OPEN_GRAPH_REGIONS: Record<string, string> = {
  en: "US", zh: "CN", ja: "JP", ko: "KR", de: "DE", fr: "FR", es: "ES", pt: "PT",
  it: "IT", ru: "RU", ar: "SA", hi: "IN", id: "ID", th: "TH", vi: "VN", tr: "TR",
  nl: "NL", pl: "PL", sv: "SE", da: "DK", fi: "FI", no: "NO", cs: "CZ", hu: "HU",
  ro: "RO", uk: "UA", he: "IL", ms: "MY", tl: "PH", bn: "BD", fa: "IR", el: "GR",
};

/** A script subtag is not a territory: "zh-Hans" is zh_CN and "zh-Hant" is zh_TW, never zh_Hans. */
const OPEN_GRAPH_SCRIPT_REGIONS: Record<string, string> = { hans: "CN", hant: "TW" };

export function openGraphLocale(lang: string): string {
  const [language, ...subtags] = lang.split("-");
  const region = subtags.find((tag) => /^(?:[A-Za-z]{2}|\d{3})$/.test(tag))?.toUpperCase();
  const script = subtags.find((tag) => /^[A-Za-z]{4}$/.test(tag))?.toLowerCase();
  return `${language}_${region ?? (script && OPEN_GRAPH_SCRIPT_REGIONS[script]) ?? OPEN_GRAPH_REGIONS[language] ?? language.toUpperCase()}`;
}

export function joinUrl(origin: string | null, path: string): string | null {
  if (!origin) return null;
  return `${origin}${path}`;
}

export { markdownUrlPath, normalizeOrigin } from "../../enter/lib/site-env.mjs";

/** Site identity for one locale: seo.config.json `site` merged with `site.locales[locale]`. */
export function siteForLocale(config: ResolveContext["config"], locale: string): Required<Pick<LocalizedSite, "name" | "default_title" | "description">> & LocalizedSite {
  return siteIdentity(config.site, locale);
}

export function applyTitleTemplate(title: string, template: string | undefined, siteName: string): string {
  if (!template || !template.includes("%s")) return title;
  if (title === siteName) return title;
  return template.replace("%s", title);
}

/**
 * A locale override replaces the route's indexing default; site, environment,
 * origin and access restrictions remain authoritative.
 * Returns the reasons a page is noindex (empty when indexable).
 */
export function indexingReasons(
  ctx: ResolveContext,
  route: RouteDefinition,
  override: PageOverride | undefined,
  pagePath: string = route.path,
): string[] {
  const reasons = siteIndexingReasons({ environment: ctx.environment, origin: ctx.origin, indexing: ctx.config.indexing });
  if (!renderPolicyAllowsSeo(ctx.renderPolicy, pagePath)) reasons.push("render-policy:noindex");
  reasons.push(...routeIndexingReasons(route, override));
  return reasons;
}

function pick<T>(
  field: SourceRef["field"],
  candidates: Array<[SourceRef["source"], T | undefined, string]>,
): { value: T | undefined; ref: SourceRef | null } {
  for (const [source, value, file] of candidates) {
    if (value !== undefined && value !== null && value !== "") {
      return { value, ref: { field, source, file, editable: source !== "page_default" } };
    }
  }
  return { value: undefined, ref: null };
}

/** The language entry and each localized page advertise the same indexable URLs. */
export function resolveAlternates(
  ctx: ResolveContext,
  route: RouteDefinition | undefined,
  routePath: string,
): Record<string, string> {
  const alternates: Record<string, string> = {};
  if (!ctx.origin || siteIndexingReasons({ environment: ctx.environment, origin: ctx.origin, indexing: ctx.config.indexing }).length) {
    return alternates;
  }
  if (ctx.defaultLocaleAtRoot && ctx.languages.length < 2) return alternates;
  if (route) {
    for (const language of ctx.languages) {
      const pathname = localizedPath(language, routePath, ctx);
      const override = ctx.config.route_overrides?.[route.id]?.[language];
      if (indexingReasons(ctx, route, override, pathname).length === 0) {
        alternates[language] = `${ctx.origin}${pathname}`;
      }
    }
  }
  if (routePath === "/" && !ctx.defaultLocaleAtRoot) {
    if (renderPolicyAllowsSeo(ctx.renderPolicy, "/")) alternates["x-default"] = `${ctx.origin}/`;
  } else if (alternates[ctx.fallbackLanguage]) {
    alternates["x-default"] = alternates[ctx.fallbackLanguage];
  }
  return alternates;
}

export function resolvePage(
  ctx: ResolveContext,
  route: RouteDefinition,
  locale: string,
  params: PageRouteParams = {},
  defaults: PageDefaults = {},
  pageFile = "src/app",
): ResolvedPage {
  const site = siteForLocale(ctx.config, locale);
  const override = ctx.config.route_overrides?.[route.id]?.[locale];
  const routePath = fillPath(route.path, params);
  const path = localizedPath(locale, routePath, ctx);
  // Dynamic routes share one override per locale for indexing only; titles stay per entry.
  const contentOverride = route.path.includes("[") ? undefined : override;

  const title = pick("title", [
    ["route_override", contentOverride?.title, SEO_CONFIG_FILE],
    ["page_default", defaults.title, pageFile],
    ["site_default", site.default_title, SEO_CONFIG_FILE],
  ]);
  const description = pick("description", [
    ["route_override", contentOverride?.description, SEO_CONFIG_FILE],
    ["page_default", defaults.description, pageFile],
    ["site_default", site.description, SEO_CONFIG_FILE],
  ]);
  const image = pick("social_image", [
    ["route_override", contentOverride?.social_image, SEO_CONFIG_FILE],
    ["page_default", defaults.socialImage, pageFile],
    ["site_default", site.default_social_image, SEO_CONFIG_FILE],
  ]);

  const reasons = indexingReasons(ctx, route, override, path);
  const indexing: Indexing = reasons.length === 0 ? "index" : "noindex";
  const url = joinUrl(ctx.origin, path);

  const alternates = resolveAlternates(ctx, route, routePath);

  const sourceRefs = [title.ref, description.ref, image.ref].filter(Boolean) as SourceRef[];
  sourceRefs.push({
    field: "indexing",
    source: override?.indexing && override.indexing !== "inherit" ? "route_override" : "site_default",
    file: SEO_CONFIG_FILE,
    editable: true,
  });

  const pageTitle = title.value ?? site.name;
  return {
    route_id: route.id,
    locale,
    path,
    url,
    title: applyTitleTemplate(pageTitle, site.title_template, site.name),
    page_title: pageTitle,
    description: description.value ?? "",
    social_image: image.value ?? null,
    canonical_url: url,
    indexing,
    indexing_reasons: reasons,
    access: route.access ?? "public",
    alternates,
    source_refs: sourceRefs,
  };
}

/** Breadcrumb trail from the route path hierarchy: "/a/b/" -> ["/", "/a/", "/a/b/"]. */
export function breadcrumbPaths(path: string): string[] {
  const parts = path.split("/").filter(Boolean);
  const trail = ["/"];
  for (let i = 0; i < parts.length; i += 1) {
    trail.push(formatPagePath(`/${parts.slice(0, i + 1).join("/")}`));
  }
  return trail;
}
