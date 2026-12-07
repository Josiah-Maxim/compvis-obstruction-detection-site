// Static exports keep build-time registry entries. Server mode enumerates only
// explicitly wired public sources at request time; neither implies full discovery.

import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { resolveContext, siteIndexable } from "@/seo/config";
import { collectPublicSitemap } from "@/seo/public-sitemap";
import { allRoutes, routeEntries } from "@/seo/registry";
import { localizedPublicPatterns } from "@/seo/public-route-policy";
import { resolvePage } from "@/seo/resolve";

export const revalidate = false;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const server = process.env.ENTER_RENDER_DEPLOYMENT === "server";
  if (server) await headers();
  const ctx = resolveContext();
  if (!ctx.origin) return [];
  if (server) {
    const result = await collectPublicSitemap({
      patternsFor: route => localizedPublicPatterns(route, ctx),
      routes: allRoutes(), origin: ctx.origin, indexable: siteIndexable(ctx), policy: ctx.renderPolicy,
      urlsFor: (route, entry) => ctx.languages.flatMap((lang) => {
        const page = resolvePage(ctx, route, lang, entry.params);
        return page.indexing === "index" && page.url ? [{ url: page.url, lastModified: entry.lastModified, changeFrequency: route.changeFrequency, priority: route.priority, alternates: { languages: page.alternates } }] : [];
      }),
    });
    return result.items;
  }

  const items: MetadataRoute.Sitemap = [];
  for (const route of allRoutes()) {
    for (const entry of await routeEntries(route)) {
      for (const lang of ctx.languages) {
        const page = resolvePage(ctx, route, lang, entry.params);
        if (page.indexing !== "index" || !page.url) continue;
        items.push({
          url: page.url,
          lastModified: entry.lastModified,
          changeFrequency: route.changeFrequency,
          priority: route.priority,
          alternates: { languages: page.alternates },
        });
      }
    }
  }
  return items;
}
