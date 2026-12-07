// Pure structured-data builders. They take the resolved context explicitly so
// they run under `node --test`; src/seo/jsonld.ts binds them to the build context.
// Only describe what the page visibly shows; see .enter/skills/enter-seo-structured-data.md.

import { absoluteUrl, localizedPath, siteForLocale } from "./resolve.ts";
import type { ResolveContext } from "./types.ts";

export type JsonLd = Record<string, unknown>;

export type BreadcrumbItem = { name: string; path: string };

export type ArticleInput = {
  headline: string;
  description?: string;
  path: string;
  datePublished: string;
  dateModified?: string;
  authorName: string;
  image?: string;
};

export function buildWebsiteJsonLd(ctx: ResolveContext, lang: string): JsonLd | null {
  if (!ctx.origin) return null;
  const site = siteForLocale(ctx.config, lang);
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: site.name,
    description: site.description,
    // Same URL as the page's canonical (trailing slash included).
    url: `${ctx.origin}${localizedPath(lang, "/", ctx)}`,
    inLanguage: lang,
  };
}

/** `lang` picks the localized site name; omit it for the site-wide default name. */
export function buildOrganizationJsonLd(ctx: ResolveContext, lang?: string): JsonLd | null {
  if (!ctx.origin) return null;
  const site = siteForLocale(ctx.config, lang ?? "");
  const logo = absoluteUrl(ctx.config.site.logo, ctx.origin);
  const sameAs = ctx.config.site.same_as;
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: site.name,
    url: ctx.origin,
    ...(logo ? { logo } : {}),
    ...(sameAs?.length ? { sameAs } : {}),
  };
}

export function buildBreadcrumbJsonLd(ctx: ResolveContext, items: BreadcrumbItem[]): JsonLd | null {
  if (!ctx.origin || items.length < 2) return null;
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: `${ctx.origin}${item.path}`,
    })),
  };
}

/** Use only for content with a real author and publish date. */
export function buildArticleJsonLd(ctx: ResolveContext, input: ArticleInput): JsonLd | null {
  if (!ctx.origin) return null;
  const image = absoluteUrl(input.image, ctx.origin);
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: input.headline,
    ...(input.description ? { description: input.description } : {}),
    mainEntityOfPage: `${ctx.origin}${input.path}`,
    datePublished: input.datePublished,
    dateModified: input.dateModified ?? input.datePublished,
    author: { "@type": "Person", name: input.authorName },
    ...(image ? { image } : {}),
  };
}
