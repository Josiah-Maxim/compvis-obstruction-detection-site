// Head metadata checks: canonical, hreflang, title, description, Open Graph.

import { renderPolicyAllowsSeo, routeIndexingReasons } from "../../render-policy-values.mjs";
import { pathKey } from "../../pages.mjs";
import { appPagePath, prefixedLanguages } from "../../site-env.mjs";
import { displayLength, textOf, urlKey } from "../dom.mjs";

export const canonicalCheck = {
  name: "canonical",
  applies: { page: (page) => page.shouldIndex || "page_not_indexable" },
  rules: ["meta.canonical.missing", "meta.canonical.cross_origin", "meta.canonical.mismatch"],
  page({ head, path: pagePath, shouldIndex }, ctx, artifact, add) {
    if (!shouldIndex) return;
    if (!head.canonical) {
      add("meta.canonical.missing");
      return;
    }
    try {
      const canonical = new URL(head.canonical);
      if (ctx.origin && canonical.origin !== new URL(ctx.origin).origin) add("meta.canonical.cross_origin", { evidence: head.canonical });
      else if (pathKey(canonical.pathname) !== pathKey(pagePath)) add("meta.canonical.mismatch", { evidence: head.canonical });
    } catch {
      add("meta.canonical.cross_origin", { evidence: head.canonical });
    }
  },
};

export const hreflangCheck = {
  name: "hreflang",
  applies: { page: (page, ctx) => (page.shouldIndex && ctx.languages.length > 1) || "multilingual_indexing_not_applicable", site: (pages) => pages.some(page => !page.head.noindex && page.head.canonical && Object.keys(page.head.alternates).length) || "alternates_absent" },
  rules: ["meta.hreflang.incomplete", "meta.hreflang.not_reciprocal"],
  page({ head, shouldIndex, path: pathname }, ctx, artifact, add) {
    if (!shouldIndex || ctx.languages.length < 2) return;
    const segments = pathname.split("/").filter(Boolean);
    if (prefixedLanguages(ctx).includes(segments[0])) segments.shift();
    const eligible = ctx.languages.filter(language => {
      const target = appPagePath(language, `/${segments.join("/")}`, ctx);
      return !artifact.noindexPaths?.has(pathKey(target)) && !routeIndexingReasons({}, ctx.seo?.route_overrides?.[head.routeId]?.[language]).length && renderPolicyAllowsSeo(ctx.renderPolicy, target);
    });
    const missing = eligible.filter((language) => !head.alternates[language]);
    if (missing.length) add("meta.hreflang.incomplete", { evidence: missing.join(",") });
  },
  /** hreflang is only honoured when both pages list each other. */
  site(pages, ctx, artifact, add) {
    const byUrl = new Map();
    for (const page of pages) if (page.head.canonical) byUrl.set(urlKey(page.head.canonical), page);
    for (const page of pages) {
      if (page.head.noindex || !page.head.canonical) continue;
      const self = urlKey(page.head.canonical);
      for (const [language, href] of Object.entries(page.head.alternates)) {
        const other = byUrl.get(urlKey(href));
        if (!other || urlKey(href) === self || other.head.noindex) continue;
        const back = Object.values(other.head.alternates).map(urlKey);
        if (!back.includes(self)) add("meta.hreflang.not_reciprocal", { page: page.path, file: page.file, evidence: `${language} ${href}` });
      }
    }
  },
};

// Compared within one language: hreflang alternates may legitimately share text.
// "/" is the x-default language entry page; it legitimately repeats the site title.
function duplicates(pages, field, ruleId, add) {
  const groups = new Map();
  for (const page of pages) {
    const value = page.head[field];
    if (page.isEntry || !value || page.head.noindex) continue;
    const key = `${page.head.lang}\u0000${value}`;
    if (!groups.has(key)) groups.set(key, { value, paths: [] });
    groups.get(key).paths.push(page.path);
  }
  for (const { value, paths } of groups.values()) {
    if (paths.length < 2) continue;
    for (const pagePath of paths) add(ruleId, { page: pagePath, evidence: `${value} (${paths.join(", ")})` });
  }
}

export const titleCheck = {
  name: "title",
  applies: { page: true, site: (pages) => pages.filter(page => !page.isEntry && !page.head.noindex && page.head.title).length > 1 || "insufficient_comparable_pages" },
  rules: ["meta.title.missing", "meta.title.length", "meta.title.duplicate"],
  page({ head }, ctx, artifact, add) {
    if (!head.title) add("meta.title.missing");
    else if (displayLength(head.title) < 10 || displayLength(head.title) > 60) add("meta.title.length", { evidence: head.title });
  },
  site(pages, ctx, artifact, add) {
    duplicates(pages, "title", "meta.title.duplicate", add);
  },
};

export const descriptionCheck = {
  name: "description",
  applies: { page: true, site: (pages) => pages.filter(page => !page.isEntry && !page.head.noindex && page.head.description).length > 1 || "insufficient_comparable_pages" },
  rules: ["meta.description.missing", "meta.description.length", "meta.description.duplicate"],
  page({ head }, ctx, artifact, add) {
    if (!head.description) add("meta.description.missing");
    else if (displayLength(head.description) < 50 || displayLength(head.description) > 160) add("meta.description.length", { evidence: head.description });
  },
  site(pages, ctx, artifact, add) {
    duplicates(pages, "description", "meta.description.duplicate", add);
  },
};

export const openGraphCheck = {
  name: "open-graph",
  applies: { page: (page) => !page.isEntry || "language_entry_page" },
  rules: ["meta.og.incomplete", "meta.og.image_missing"],
  page({ head, isEntry, shouldIndex }, ctx, artifact, add) {
    if (isEntry) return;
    if (!head.ogTitle || !head.ogDescription || (shouldIndex && !head.ogUrl)) add("meta.og.incomplete");
    // Without an origin the image cannot be absolute; only judge published-style builds.
    if (!head.ogImage && ctx.origin) add("meta.og.image_missing");
  },
};

// i18next renders the key itself when a translation is missing, so a dotted
// identifier without spaces in visible metadata means a lost locale entry.
const TRANSLATION_KEY = /^[a-z][A-Za-z0-9_-]*(?:\.[A-Za-z][A-Za-z0-9_-]*)+$/;
const DOMAIN_LIKE = /\.(?:com|net|org|io|ai|app|dev|co|pro|tech|me|info|site|xyz|cn|jp|uk|de)$/i;

export function looksLikeTranslationKey(text) {
  const value = (text || "").trim();
  if (!TRANSLATION_KEY.test(value) || DOMAIN_LIKE.test(value) || value.startsWith("www.")) return false;
  // Two-part domain/brand names are ambiguous; require a known namespace there.
  return value.split(".").length >= 3 || /^(?:seo|home|about|nav|common|footer|header)\./.test(value);
}

export const untranslatedKeyCheck = {
  name: "untranslated-key",
  applies: { page: true },
  rules: ["content.untranslated_key"],
  page({ head, document }, ctx, artifact, add) {
    const found = [];
    for (const part of (head.title || "").split(/\s+[|\u2013\u2014-]\s+/)) {
      if (looksLikeTranslationKey(part)) found.push(`title: ${part.trim()}`);
    }
    if (looksLikeTranslationKey(head.description)) found.push(`description: ${head.description.trim()}`);
    for (const [attribute, field] of [["property", "og:title"], ["property", "og:description"], ["name", "twitter:title"], ["name", "twitter:description"]]) {
      const value = document.querySelector(`meta[${attribute}="${field}"]`)?.getAttribute("content");
      for (const part of field.endsWith("title") ? (value || "").split(/\s+[|\u2013\u2014-]\s+/) : [value]) {
        if (looksLikeTranslationKey(part)) found.push(`${field}: ${part.trim()}`);
      }
    }
    for (const heading of document.querySelectorAll("h1")) {
      const text = textOf(heading);
      if (looksLikeTranslationKey(text)) found.push(`h1: ${text}`);
    }
    if (found.length) add("content.untranslated_key", { evidence: found.join("; ") });
  },
};

export const metadataChecks = [canonicalCheck, hreflangCheck, titleCheck, descriptionCheck, openGraphCheck, untranslatedKeyCheck];
