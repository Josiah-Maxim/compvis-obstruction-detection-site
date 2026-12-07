// robots.txt generated at build time. Non-production builds disallow all
// crawling; production follows seo.config.json `indexing` and `ai`.
// Restricted routes are not disallowed here: they carry `noindex`, which
// crawlers can only see when they are allowed to fetch the page.

import type { MetadataRoute } from "next";
import { AI_CRAWLERS } from "@/seo/ai-crawlers";
import { resolveContext, siteIndexable } from "@/seo/config";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  const ctx = resolveContext();
  if (!siteIndexable(ctx)) {
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }

  const policy = (allowed: boolean) => (allowed ? { allow: "/" } : { disallow: "/" });

  return {
    rules: [
      { userAgent: [...AI_CRAWLERS.training], ...policy(ctx.config.ai.ai_train) },
      { userAgent: [...AI_CRAWLERS.search], ...policy(ctx.config.ai.search) },
      { userAgent: [...AI_CRAWLERS.user], ...policy(ctx.config.ai.ai_input) },
      { userAgent: "*", allow: "/" },
    ],
    sitemap: `${ctx.origin}/sitemap.xml`,
  };
}
