// DOM and artifact helpers shared by the SEO checks.

import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { pathKey } from "../pages.mjs";
import { prefixedLanguages } from "../site-env.mjs";

// Wide (CJK) characters take two columns in search result snippets.
export function displayLength(text) {
  let length = 0;
  for (const char of text) length += /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/u.test(char) ? 2 : 1;
  return length;
}

export function localeFromPath(pagePath, ctx) {
  const first = pagePath.split("/")[1];
  return prefixedLanguages(ctx).includes(first) ? first : ctx.defaultLocaleAtRoot ? ctx.fallbackLanguage : null;
}

export function textOf(node) {
  return (node?.textContent || "").replace(/\s+/g, " ").trim();
}

export function contentRoot(document) {
  return document.querySelector("main") || document.body;
}

/** Visible text of the main content: scripts, styles and hidden nodes removed. */
export function readableText(document) {
  const root = contentRoot(document)?.cloneNode(true);
  if (!root) return "";
  for (const node of root.querySelectorAll("script,style,noscript,template,[hidden],[aria-hidden='true']")) node.remove();
  return textOf(root);
}

const LOADING_TEXT = /^(?:loading|please wait|加载中|正在加载|載入中|読み込み中|로딩 중|cargando|chargement(?: en cours)?|laden|lädt|carregando)[\s.…。·]*$/i;
// Require an ellipsis for a named resource. Ordinary copy such as "Loading
// docks open at six" or a heading about loading guides stays readable content.
const LOADING_RESOURCE = /^loading(?:\s+[\p{L}\p{N}_-]+){1,3}\s*(?:…|\.{3})$/iu;
const SKELETON_CLASS = /skeleton|animate-pulse|spinner/i;

/**
 * What <main> shows besides its headings when that is only a loading state:
 * the loading text, or "(skeleton)" for placeholder blocks without any text.
 * Empty when the page prerenders real content.
 */
export function loadingPlaceholder(document) {
  const root = contentRoot(document)?.cloneNode(true);
  if (!root) return "";
  for (const node of root.querySelectorAll("script,style,noscript,template,[hidden],[aria-hidden='true']")) node.remove();
  const whole = textOf(root);
  if (LOADING_TEXT.test(whole)) return whole;
  const skeleton = root.querySelector("[aria-busy='true'],[role='progressbar']") || [...root.querySelectorAll("[class]")].some((node) => SKELETON_CLASS.test(node.getAttribute("class") || ""));
  for (const heading of root.querySelectorAll("h1,h2,h3,h4,h5,h6")) heading.remove();
  const rest = textOf(root);
  if (LOADING_TEXT.test(rest) || LOADING_RESOURCE.test(rest)) return rest;
  return !rest && skeleton ? "(skeleton)" : "";
}

/** Visible text of the whole body (header and footer included). */
export function visibleText(document) {
  const root = document.body?.cloneNode(true);
  if (!root) return "";
  for (const node of root.querySelectorAll("script,style,noscript,template,[hidden],[aria-hidden='true']")) node.remove();
  return textOf(root);
}

export function hasName(node) {
  return Boolean(node.querySelector("h1,h2,h3,h4,h5,h6") || node.getAttribute("aria-label") || node.getAttribute("aria-labelledby") || node.getAttribute("title"));
}

const NON_LIST_PARENTS = new Set(["UL", "OL", "MENU", "DL", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "SELECT", "NAV", "HEAD"]);
const REPEATABLE_BLOCKS = new Set(["DIV", "ARTICLE", "SECTION"]);

export function repeatedBlocks(root) {
  for (const parent of root.querySelectorAll("*")) {
    if (NON_LIST_PARENTS.has(parent.tagName)) continue;
    const groups = new Map();
    for (const child of parent.children) {
      if (!REPEATABLE_BLOCKS.has(child.tagName) || !child.getAttribute("class") || !textOf(child)) continue;
      const key = `${child.tagName}|${child.getAttribute("class")}`;
      groups.set(key, (groups.get(key) || 0) + 1);
    }
    for (const [key, count] of groups) {
      if (count >= 3) return `<${key.split("|")[0].toLowerCase()}> x${count} in <${parent.tagName.toLowerCase()}>`;
    }
  }
  return null;
}

/** Maps a root-relative URL from the HTML to its file in dist/; null for external or missing files. */
export function distFile(distDir, url) {
  if (!distDir || !url || !url.startsWith("/") || url.startsWith("//")) return null;
  try {
    const file = path.join(distDir, decodeURIComponent(url.split(/[?#]/)[0]));
    return file.startsWith(distDir) && existsSync(file) && statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

const gzipCache = new Map();

export function gzipBytes(file) {
  if (!gzipCache.has(file)) gzipCache.set(file, gzipSync(readFileSync(file)).length);
  return gzipCache.get(file);
}

/** URL identity for hreflang and sitemap comparisons: origin plus path without the trailing slash. */
export function urlKey(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${pathKey(parsed.pathname)}`;
  } catch {
    return url;
  }
}

const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeXmlText(value) {
  return value.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (entity, name) => {
    const named = XML_ENTITIES[name];
    if (named) return named;
    const code = name[1] === "x" ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
  });
}

export function sitemapUrls(xml) {
  return [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((match) => decodeXmlText(match[1]));
}

export function normalizeText(value) {
  return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}
