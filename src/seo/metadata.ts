// Builds Next.js Metadata from the resolved page record. Every page calls
// buildPageMetadata from its generateMetadata so title, description,
// canonical, hreflang, Open Graph, Twitter and robots stay in one place.

import type { Metadata } from "next";
import { resolveContext, seoConfig } from "./config.ts";
import { getRoute } from "./registry.ts";
import { absoluteUrl, markdownUrlPath, openGraphLocale, resolvePage, siteForLocale, socialImageSize } from "./resolve.ts";
import type { PageDefaults, PageRouteParams, ResolvedPage } from "./types.ts";

export type PageMetadataInput = {
  routeId: string;
  lang: string;
  params?: PageRouteParams;
  defaults?: PageDefaults;
  /** Source file that owns `defaults`, shown to editors as the source of truth. */
  file?: string;
};

export function resolvePageRecord(input: PageMetadataInput, ctx = resolveContext()): ResolvedPage {
  return resolvePage(
    ctx,
    getRoute(input.routeId),
    input.lang,
    input.params ?? {},
    input.defaults ?? {},
    input.file,
  );
}

/** Marks the page as registered so the SEO checks can find pages that skip buildPageMetadata. */
export const ROUTE_META_NAME = "enter-route";

/** Whether the page is meant to be indexed once published, independent of the build environment. */
export const INDEXING_META_NAME = "enter-indexing";

export function buildPageMetadata(input: PageMetadataInput): Metadata {
  const ctx = resolveContext();
  const { origin } = ctx;
  const page = resolvePageRecord(input, ctx);
  const image = absoluteUrl(page.social_image, origin);
  const site = siteForLocale(seoConfig, page.locale);
  const pageName = getRoute(input.routeId).name;

  return {
    metadataBase: origin ? new URL(origin) : undefined,
    title: { absolute: page.title },
    description: page.description,
    applicationName: site.name,
    alternates: origin
      ? {
          canonical: page.canonical_url,
          languages: page.alternates,
          // enter/postbuild.mjs writes the Markdown twin only for indexable pages.
          types: page.indexing === "index" && ctx.renderPolicy?.deployment !== "server" ? { "text/markdown": `${origin}${markdownUrlPath(page.path)}` } : undefined,
        }
      : undefined,
    robots: page.indexing === "index" ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: {
      type: "website",
      siteName: site.name,
      title: page.page_title,
      description: page.description,
      url: page.url ?? undefined,
      locale: openGraphLocale(page.locale),
      images: image ? [{ url: image, alt: page.page_title, ...socialImageSize(seoConfig, page.social_image) }] : undefined,
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title: page.page_title,
      description: page.description,
      images: image ? [image] : undefined,
      site: seoConfig.site.twitter_handle || undefined,
    },
    other: { [ROUTE_META_NAME]: page.route_id, [INDEXING_META_NAME]: page.indexing_reasons.every((reason) => reason.startsWith("environment:") || reason === "origin:unknown") ? "index" : "noindex", ...(pageName ? { "enter-page-name": pageName } : {}) },
  };
}
