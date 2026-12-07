// Public route registry: the single list of pages the site exposes.
//
// Every public page must be registered here with a stable `id`.
// The id keys seo.config.json overrides and stays the same when the URL
// changes. Dynamic paths ("/blog/[slug]") must provide `entries` so the
// static export, sitemap and hreflang alternates know every public URL.
// In server mode, dynamic sitemap entries use an explicit anonymous `publicSource`
// (see public-sitemap.ts); build-only entries() is not a runtime discovery source.
// Use `access: "restricted"` (or `indexing: "noindex"`) for pages that need
// login or should stay out of search results.

import type { RouteDefinition } from "./types.ts";

export const routes = [
  {
    id: "home",
    name: "Field audit",
    path: "/",
    changeFrequency: "weekly",
    priority: 1,
  },
] satisfies RouteDefinition[];

export type RouteId = (typeof routes)[number]["id"];
