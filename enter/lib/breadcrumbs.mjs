// BreadcrumbList JSON-LD for nested pages (RFC 6.3.2: generated from the route
// tree and the page titles). Runs in postbuild over the exported pages, so it
// needs no page code: a page two or more levels below its language home gets a
// trail of the exported ancestors, unless it already ships a BreadcrumbList.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { listPages, parsePage, pathKey, readHead } from "./pages.mjs";
import { siteForLocale } from "./site-context.mjs";
import { prefixedLanguages } from "./site-env.mjs";

const HEAD_CLOSE = /<\/head>/i;

function segments(pagePath) {
  return pagePath.split("/").filter(Boolean);
}

function hasBreadcrumb(jsonLd) {
  return jsonLd.some((text) => /"@type"\s*:\s*(?:\[[^\]]*)?"BreadcrumbList"/.test(text));
}

function headingText(document) {
  return (document.querySelector("h1")?.textContent || "").replace(/\s+/g, " ").trim();
}

/** Visible name of a page: its h1, then og:title, then <title>. */
function pageName(entry) {
  return entry.h1 || entry.head.ogTitle || entry.head.title || "";
}

function absoluteUrl(entry, origin) {
  return entry.head.canonical || `${origin}${entry.path}`;
}

/**
 * Trail for one page, or null when it is not nested enough, has no origin or
 * resolves to fewer than two named levels.
 * @param {{ path: string, head: any, h1: string }} entry
 * @param {Map<string, { path: string, head: any, h1: string }>} byPath
 */
export function breadcrumbTrail(entry, byPath, ctx) {
  if (!ctx.origin || entry.head.noindex || hasBreadcrumb(entry.head.jsonLd)) return null;
  const parts = segments(entry.path);
  const locale = prefixedLanguages(ctx).includes(parts[0]) ? parts[0] : null;
  const rest = locale ? parts.slice(1) : parts;
  if (rest.length < 2) return null;

  const base = locale ? `/${locale}/` : "/";
  const trail = [];
  const home = byPath.get(pathKey(base));
  if (home) trail.push({ name: siteForLocale(ctx, locale || ctx.fallbackLanguage).name || pageName(home), url: absoluteUrl(home, ctx.origin) });
  for (let depth = 1; depth < rest.length; depth += 1) {
    const ancestor = byPath.get(pathKey(`${base}${rest.slice(0, depth).join("/")}`));
    if (ancestor && pageName(ancestor)) trail.push({ name: pageName(ancestor), url: absoluteUrl(ancestor, ctx.origin) });
  }
  const own = pageName(entry);
  if (!own) return null;
  trail.push({ name: own, url: absoluteUrl(entry, ctx.origin) });
  if (trail.length < 2) return null;

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((item, index) => ({ "@type": "ListItem", position: index + 1, name: item.name, item: item.url })),
  };
}

/** Writes a BreadcrumbList script before </head> of every eligible page; returns the count. */
export function injectBreadcrumbs(distDir, ctx) {
  if (!ctx.origin) return 0;
  const entries = listPages(distDir).map(({ file, path: pagePath }) => {
    const { document } = parsePage(distDir, file);
    return { file, path: pagePath, head: readHead(document), h1: headingText(document) };
  });
  const byPath = new Map(entries.map((entry) => [pathKey(entry.path), entry]));
  let injected = 0;
  for (const entry of entries) {
    const data = breadcrumbTrail(entry, byPath, ctx);
    if (!data) continue;
    const file = path.join(distDir, entry.file);
    const html = readFileSync(file, "utf8");
    const match = HEAD_CLOSE.exec(html);
    if (!match) continue;
    const script = `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
    writeFileSync(file, `${html.slice(0, match.index)}${script}${html.slice(match.index)}`);
    injected += 1;
  }
  return injected;
}
