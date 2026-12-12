// Site-level checks: origin, sitemap, robots.txt, not-found page, site identity.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { siteIdentity } from "../../site-env.mjs";
import { displayLength, sitemapUrls, urlKey } from "../dom.mjs";

export const originCheck = {
  name: "origin",
  applies: { site: true },
  rules: ["site.origin.missing", "site.origin.fallback", "site.origin.verify"],
  site(pages, ctx, artifact, add) {
    if (ctx.environment === "production" && !ctx.origin) add("site.origin.missing");
    if (ctx.defaultDomain === true || ctx.originSource === "platform_default") add("site.origin.fallback", { evidence: ctx.origin, action: "domain_settings" });
    if (ctx.originSource === "verify") add("site.origin.verify", { evidence: ctx.origin });
  },
};

export const sitemapCheck = {
  name: "sitemap",
  applies: { site: true },
  rules: ["site.sitemap.missing", "site.sitemap.unknown_url", "site.sitemap.page_missing"],
  site(pages, ctx, { distDir }, add) {
    const sitemapFile = path.join(distDir, "sitemap.xml");
    if (!existsSync(sitemapFile)) {
      add("site.sitemap.missing");
      return;
    }
    if (!ctx.indexable) return;
    const listedUrls = sitemapUrls(readFileSync(sitemapFile, "utf8"));
    const listed = new Set(listedUrls.map(urlKey));
    const exported = new Set(pages.map((page) => urlKey(`${ctx.origin}${page.path}`)));
    for (const url of listedUrls) {
      if (!exported.has(urlKey(url))) add("site.sitemap.unknown_url", { evidence: url });
    }
    for (const page of pages) {
      if (page.isEntry || page.head.noindex) continue;
      if (!listed.has(urlKey(`${ctx.origin}${page.path}`))) add("site.sitemap.page_missing", { page: page.path });
    }
  },
};

export const robotsFileCheck = {
  name: "robots-file",
  applies: { site: true },
  rules: ["site.robots.missing", "site.robots.sitemap_line"],
  site(pages, ctx, { distDir }, add) {
    const robotsFile = path.join(distDir, "robots.txt");
    if (!existsSync(robotsFile)) add("site.robots.missing");
    else if (ctx.indexable && !/^\s*Sitemap:/im.test(readFileSync(robotsFile, "utf8"))) add("site.robots.sitemap_line");
  },
};

export const notFoundCheck = {
  name: "not-found",
  applies: { site: true },
  rules: ["site.not_found.missing"],
  site(pages, ctx, { distDir }, add) {
    if (!existsSync(path.join(distDir, "404.html"))) add("site.not_found.missing");
  },
};

// The values every page inherits from seo.config.json `site` (per locale via
// `site.locales`). Lengths use the same display width and description bounds
// as the page metadata checks; the template's shipped placeholders count as unset.
const TEMPLATE_NAMES = new Set(["your app name", "你的应用名称"]);
const TEMPLATE_DESCRIPTIONS = new Set(["make any app yours with ease.", "轻松把任何 app 变成你的作品。"]);
const COPY_MARKER = /\bcopy\b|副本|复制|拷贝|\(1\)/i;

export const siteIdentityCheck = {
  name: "site-identity",
  applies: { site: (pages, ctx) => Boolean(ctx.seo?.site) || "site_config_absent" },
  rules: ["site.name.content", "site.name.length", "site.description.content", "site.description.length", "site.description.missing_name"],
  site(pages, ctx, artifact, add) {
    // One issue per rule and value, listing every locale that resolves to it.
    const found = new Map();
    const flag = (ruleId, locale, value) => {
      const key = `${ruleId}\u0000${value}`;
      if (!found.has(key)) found.set(key, { ruleId, value, locales: [] });
      found.get(key).locales.push(locale);
    };
    for (const locale of ctx.languages?.length ? ctx.languages : [ctx.fallbackLanguage]) {
      const site = siteIdentity(ctx.seo.site, locale);
      const name = String(site.name ?? "").trim();
      const description = String(site.description ?? "").trim();
      const realName = name && !TEMPLATE_NAMES.has(name.toLowerCase()) && !COPY_MARKER.test(name);
      if (!realName) flag("site.name.content", locale, name);
      else if (displayLength(name) < 2 || displayLength(name) > 30) flag("site.name.length", locale, name);
      if (!description || TEMPLATE_DESCRIPTIONS.has(description.toLowerCase())) {
        flag("site.description.content", locale, description);
        continue;
      }
      if (displayLength(description) < 50 || displayLength(description) > 160) flag("site.description.length", locale, description);
      if (realName && !description.toLowerCase().includes(name.toLowerCase())) flag("site.description.missing_name", locale, description);
    }
    for (const { ruleId, value, locales } of found.values()) add(ruleId, { evidence: `${locales.join(", ")}: ${value || "(empty)"}` });
  },
};

export const siteChecks = [originCheck, sitemapCheck, robotsFileCheck, notFoundCheck, siteIdentityCheck];
