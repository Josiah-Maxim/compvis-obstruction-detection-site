// Loads and validates seo.config.json and derives the build-time SEO context.
// Server-only: imported by metadata, sitemap and robots modules. Environment,
// origin and site-wide indexing come from enter/lib/site-env.mjs, the same
// implementation the postbuild and the SEO checks use.

import rawSeoConfig from "../../seo.config.json";
import { resolveSiteOrigin, siteEnvironment as environmentOf } from "../../enter/lib/site-env.mjs";
import { localeRouting, supportedLngs } from "@/i18n/util";
import { seoConfigSchema } from "./schema.ts";
import { siteIndexable as siteIndexableOf } from "./site-indexable.ts";
import type { ResolveContext, SeoConfig, SiteEnvironment } from "./types.ts";

function loadSeoConfig(): SeoConfig {
  const parsed = seoConfigSchema.safeParse(rawSeoConfig);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    throw new Error(`seo.config.json is invalid:\n- ${issues.join("\n- ")}`);
  }
  return parsed.data;
}

export const seoConfig = loadSeoConfig();

// Literal process.env reads: Next.js inlines the values withEnter() sets.
function buildEnv() {
  return {
    ENTER_SITE_ENV: process.env.ENTER_SITE_ENV,
    ENTER_SITE_ORIGIN: process.env.ENTER_SITE_ORIGIN,
    ENTER_SEO_VERIFY: process.env.ENTER_SEO_VERIFY,
    CLOUDFLARE_PROJECT_NAME: process.env.CLOUDFLARE_PROJECT_NAME,
  };
}

export function siteEnvironment(): SiteEnvironment {
  return environmentOf(buildEnv());
}

export function siteOrigin(): string | null {
  return resolveSiteOrigin({ env: buildEnv(), configOrigin: seoConfig.site.origin }).origin;
}

export function resolveContext(): ResolveContext {
  return {
    config: seoConfig,
    languages: supportedLngs,
    ...localeRouting,
    environment: siteEnvironment(),
    origin: siteOrigin(),
    renderPolicy: process.env.ENTER_RENDER_POLICY ? JSON.parse(process.env.ENTER_RENDER_POLICY) : null,
  };
}

/** True when the site as a whole may be indexed (routes can still opt out). */
export function siteIndexable(ctx: ResolveContext = resolveContext()): boolean {
  return siteIndexableOf(ctx);
}
