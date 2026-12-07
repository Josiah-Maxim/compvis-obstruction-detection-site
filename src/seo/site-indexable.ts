// Site-wide indexability, pure so the build and `node --test` share it.
// Per-page decisions live in resolve.ts; this module answers the narrower
// question the root layout asks before a page builds its own metadata.

import { siteIndexingReasons } from "../../enter/lib/site-env.mjs";
import type { ResolveContext } from "./types.ts";

/** True when the site as a whole may be indexed; routes can still opt out. */
export function siteIndexable(ctx: ResolveContext): boolean {
  return (
    ctx.renderPolicy?.seo !== false &&
    ctx.renderPolicy?.visibility !== "private" &&
    siteIndexingReasons({
      environment: ctx.environment,
      origin: ctx.origin,
      indexing: ctx.config.indexing,
    }).length === 0
  );
}

/**
 * Default `robots` for pages that do not build their own metadata. A public
 * production page is indexable, so a new route stays discoverable instead of
 * silently shipping noindex. Site-wide restrictions still win, and pages
 * registered in src/seo/routes.ts override this through buildPageMetadata.
 */
export function defaultPageRobots(ctx: ResolveContext): { index: boolean; follow: true } {
  return { index: siteIndexable(ctx), follow: true };
}
