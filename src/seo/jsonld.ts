// Structured data builders bound to the build-time SEO context.
// The pure implementations live in ./jsonld-core.ts.

import { resolveContext } from "./config.ts";
import {
  buildArticleJsonLd,
  buildBreadcrumbJsonLd,
  buildOrganizationJsonLd,
  buildWebsiteJsonLd,
  type ArticleInput,
  type BreadcrumbItem,
  type JsonLd,
} from "./jsonld-core.ts";

export type { ArticleInput, BreadcrumbItem };

export function websiteJsonLd(lang: string): JsonLd | null {
  return buildWebsiteJsonLd(resolveContext(), lang);
}

export function organizationJsonLd(lang?: string): JsonLd | null {
  return buildOrganizationJsonLd(resolveContext(), lang);
}

export function breadcrumbJsonLd(items: BreadcrumbItem[]): JsonLd | null {
  return buildBreadcrumbJsonLd(resolveContext(), items);
}

/** Use only for content with a real author and publish date. */
export function articleJsonLd(input: ArticleInput): JsonLd | null {
  return buildArticleJsonLd(resolveContext(), input);
}
