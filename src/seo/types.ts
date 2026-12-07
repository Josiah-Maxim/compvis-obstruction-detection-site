// Shared SEO types. Type-only module (erased at runtime), so resolve.ts stays
// runnable under `node --test` with type stripping. The seo.config.json types
// are derived from the zod schema in ./schema.ts.

import type { z } from "zod";
import type { SiteEnvironment } from "../../enter/lib/site-env.mjs";
import type { localizedSiteSchema, pageOverrideSchema, seoConfigSchema } from "./schema.ts";

export type { SiteEnvironment };
export type Indexing = "index" | "noindex";
export type IndexingOverride = Indexing | "inherit";
export type Access = "public" | "restricted";
export type ChangeFrequency = "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";

export type PageOverride = z.output<typeof pageOverrideSchema>;
export type LocalizedSite = z.output<typeof localizedSiteSchema>;
export type SeoConfig = z.output<typeof seoConfigSchema>;

export type RouteDefinition = {
  /** Stable identity; renaming the path keeps the id. */
  id: string;
  /** Human-readable registered page name, independent of the editable title and URL. */
  name?: string;
  /** URL pattern before any locale prefix, e.g. "/", "/about", "/blog/[slug]". */
  path: string;
  access?: Access;
  /** Public-route default; explicit per-locale indexing overrides may replace it. */
  indexing?: Indexing;
  changeFrequency?: ChangeFrequency;
  priority?: number;
  /** Build-time param snapshot for static sitemap/params/editor; SSR-only routes may use () => []. */
  entries?: () => Promise<RouteEntry[]> | RouteEntry[];
  /** Anonymous bounded request-time enumeration, used only by the server sitemap. */
  publicSource?: import("./public-sitemap.ts").PublicUrlSource;
};

export type PageRouteParams = Record<string, string | readonly string[] | undefined>;

export type RouteEntry = {
  params: Record<string, string>;
  lastModified?: string | Date;
};

export type PageDefaults = {
  title?: string;
  description?: string;
  socialImage?: string;
};

export type ResolveContext = {
  config: SeoConfig;
  renderPolicy?: import("../../enter/lib/render-policy-values.mjs").RenderPolicy | null;
  languages: string[];
  fallbackLanguage: string;
  defaultLocaleAtRoot?: boolean;
  environment: SiteEnvironment;
  /** Absolute origin without trailing slash; null when unknown. */
  origin: string | null;
};

export type SourceRef = {
  field: "title" | "description" | "social_image" | "indexing";
  source: "route_override" | "page_default" | "site_default";
  file: string;
  editable: boolean;
};

export type ResolvedPage = {
  route_id: string;
  locale: string;
  path: string;
  url: string | null;
  title: string;
  /** Title before the site template is applied. */
  page_title: string;
  description: string;
  social_image: string | null;
  canonical_url: string | null;
  indexing: Indexing;
  indexing_reasons: string[];
  access: Access;
  alternates: Record<string, string>;
  source_refs: SourceRef[];
};
