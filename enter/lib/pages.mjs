// Exported-page discovery and HTML parsing for the static artifact in dist/.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseHTML } from "linkedom";

import { encodeUnicodePath } from "./seo/audit-path.mjs";

export { markdownUrlPath } from "./site-env.mjs";

// Not-found documents are served by Cloudflare Pages from the top-level 404.html.
const NON_PAGE_HTML = new Set(["404.html", "_not-found.html"]);
const NON_PAGE_DIRS = new Set(["_next", "404", "_not-found"]);

function walk(dir, base, out) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = path.posix.join(base, name);
    if (statSync(full).isDirectory()) {
      if (NON_PAGE_DIRS.has(rel)) continue;
      walk(full, rel, out);
    } else if (name.endsWith(".html") && !NON_PAGE_HTML.has(rel)) {
      out.push(rel);
    }
  }
  return out;
}

/** "index.html" -> "/", "en/index.html" -> "/en/", "en/about.html" -> "/en/about". */
export function htmlFileToPath(file) {
  if (file === "index.html") return "/";
  if (file.endsWith("/index.html")) return `/${file.slice(0, -"index.html".length)}`;
  return `/${file.replace(/\.html$/, "")}`;
}

// Older localized templates used an unregistered language entry at "/".
export function isLanguageEntryPage(pathname, head, ctx) {
  return pathname === "/" && !ctx?.defaultLocaleAtRoot && !head.publicRoot && !head.routeId;
}

/** Path comparison key that ignores the trailing slash. */
export function pathKey(value) {
  return encodeUnicodePath(value).replace(/\/+$/, "") || "/";
}

/** Markdown twin file of an exported page: "en/about/index.html" -> "en/about/index.md". */
export function markdownFileFor(file) {
  return file.replace(/\.html$/, ".md");
}

export function listPages(distDir) {
  return walk(distDir, "", [])
    .sort()
    .map((file) => ({ file, path: htmlFileToPath(file) }));
}

export function parsePage(distDir, file) {
  const html = readFileSync(path.join(distDir, file), "utf8");
  const { document } = parseHTML(html);
  return { html, document };
}

// linkedom keeps attribute names as authored (React emits hrefLang, charSet), and
// attribute selectors are case-sensitive: read attributes through this helper.
export function attr(node, name) {
  if (!node) return null;
  const match = node.getAttributeNames().find((candidate) => candidate.toLowerCase() === name);
  return match ? node.getAttribute(match) : null;
}

/** Head facts used by the checks, Markdown frontmatter and llms.txt. */
export function readHead(document) {
  const meta = (selector) => attr(document.querySelector(selector), "content");
  const robots = [...document.querySelectorAll("meta")]
    .filter(node => attr(node, "name")?.toLowerCase() === "robots")
    .map(node => attr(node, "content") || "")
    .join(", ");
  const alternates = {};
  for (const link of document.querySelectorAll('link[rel="alternate"]')) {
    const hreflang = attr(link, "hreflang");
    if (hreflang) alternates[hreflang] = attr(link, "href");
  }
  const jsonLd = [];
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    jsonLd.push(script.textContent || "");
  }
  return {
    lang: attr(document.documentElement, "lang"),
    publicRoot: attr(document.documentElement, "data-enter-public-root") === "true",
    title: (document.querySelector("title")?.textContent || "").trim(),
    description: meta('meta[name="description"]'),
    canonical: attr(document.querySelector('link[rel="canonical"]'), "href"),
    robots,
    noindex: /(?:^|[,\s])(?:noindex|none)(?=$|[,\s])/i.test(robots),
    ogTitle: meta('meta[property="og:title"]'),
    ogDescription: meta('meta[property="og:description"]'),
    ogSiteName: meta('meta[property="og:site_name"]'),
    ogUrl: meta('meta[property="og:url"]'),
    ogImage: meta('meta[property="og:image"]'),
    markdownAlternate: attr(document.querySelector('link[rel="alternate"][type="text/markdown"]'), "href"),
    // Set by buildPageMetadata (src/seo/metadata.ts) on every registered page.
    routeId: meta('meta[name="enter-route"]'),
    pageName: meta('meta[name="enter-page-name"]'),
    // "index" or "noindex" as the page would be in production; preview builds are noindex throughout.
    indexingIntent: meta('meta[name="enter-indexing"]'),
    alternates,
    jsonLd,
  };
}
