import { mayHavePublicPaths } from "./public-route-policy.ts";
import { fillPath, routeParameter } from "./resolve.ts";
import { renderPolicyAllowsSeo, routeIndexingReasons } from "../../enter/lib/render-policy-values.mjs";
import type { ChangeFrequency, RouteDefinition, RouteEntry } from "./types.ts";

export const PUBLIC_SITEMAP_LIMITS = { sources: 8, source_bytes: 1048576, source_ms: 3000, total_ms: 10000, entries: 128, urls: 512 };

export type PublicUrlSource = {
  id: string;
  access: "public";
  freshness: "request";
  /** Explicitly approved anonymous data origin, never derived from request headers. */
  origin: string;
  path: string;
  /** Map a public JSON listing to known route params, not arbitrary URLs. */
  entries: (value: unknown) => RouteEntry[];
};
export type PublicSitemapItem = { url: string; lastModified?: string | Date; changeFrequency?: ChangeFrequency; priority?: number; alternates?: { languages: Record<string, string> } };

export function approvedPublicOrigin(value: string) {
  const url = new URL(value);
  if (url.origin !== value || url.username || url.password || (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname)))) throw new Error("Public sitemap requires an explicit HTTPS or loopback origin without credentials");
  return url.origin;
}
function concretePath(value: string) {
  if (!value.startsWith("/") || value.startsWith("//") || value.length > 2048 || /[?#\\\s\u0000-\u001f]/.test(value)) throw new Error("Invalid public sitemap path");
  const decoded = decodeURIComponent(value);
  if (/[?#%\\\s\u0000-\u001f]/.test(decoded) || /%(?:2f|5c)/i.test(value) || decoded.split("/").some((part) => part === "." || part === "..")) throw new Error("Public sitemap path traversal or delimiters rejected");
  return value;
}
function checkedEntry(route: RouteDefinition, entry: RouteEntry) {
  if (!entry || !entry.params || typeof entry.params !== "object" || Array.isArray(entry.params)) throw new Error("Public URL source must return route params");
  const parameters = route.path.split("/").map(routeParameter);
  for (const [name, value] of Object.entries(entry.params)) {
    const param = parameters.find(candidate => candidate?.name === name);
    if (!param) throw new Error("Public URL source params must match the registered route");
    if (param.optional && value === "") continue;
    if (typeof value !== "string" || value.length > 256 || !value || (value.includes("/") && !param.rest) || value.split("/").some((part) => !part || part === "." || part === ".." || !/^[\p{L}\p{N}._~-]+$/u.test(part))) throw new Error("Unsafe public URL source param");
  }
  concretePath(fillPath(route.path, entry.params));
  if (entry.lastModified !== undefined && !Number.isFinite(new Date(entry.lastModified).getTime())) throw new Error("Invalid public URL lastModified");
  return entry;
}

export class PublicSourceHTTPError extends Error {
  readonly status: number;
  constructor(status: number) {
    super("Public sitemap source must return 200 application/json without redirects");
    this.status = status;
  }
}

export async function fetchPublicJson(origin: string, pathname: string, { deadline = Date.now() + PUBLIC_SITEMAP_LIMITS.source_ms, signal }: { deadline?: number; signal?: AbortSignal } = {}): Promise<unknown> {
  approvedPublicOrigin(origin); concretePath(pathname);
  if (Date.now() >= deadline) throw new Error("Public sitemap source time budget exhausted");
  const timeout = AbortSignal.timeout(Math.max(1, Math.min(PUBLIC_SITEMAP_LIMITS.source_ms, deadline - Date.now())));
  const response = await fetch(`${origin}${pathname}`, { method: "GET", cache: "no-store", credentials: "omit", redirect: "manual", headers: { Accept: "application/json" }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (response.status !== 200 || !response.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    await response.body?.cancel(); throw new PublicSourceHTTPError(response.status);
  }
  if (Number(response.headers.get("content-length")) > PUBLIC_SITEMAP_LIMITS.source_bytes) { await response.body?.cancel(); throw new Error("Public sitemap source exceeds 1 MiB"); }
  const chunks: Uint8Array[] = []; let bytes = 0;
  if (!response.body) throw new Error("Public sitemap source body is missing");
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      bytes += value.byteLength;
      if (bytes > PUBLIC_SITEMAP_LIMITS.source_bytes) throw new Error("Public sitemap source exceeds 1 MiB");
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  const payload = new Uint8Array(bytes); let offset = 0;
  for (const chunk of chunks) { payload.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payload));
}

export async function collectPublicSitemap({ routes, origin, indexable, urlsFor, policy, signal, patternsFor = route => routeIndexingReasons(route).length ? [] : [route.path] }: {
  routes: readonly RouteDefinition[];
  origin: string | null;
  indexable: boolean;
  urlsFor: (route: RouteDefinition, entry: RouteEntry) => PublicSitemapItem[];
  patternsFor?: (route: RouteDefinition) => string[];
  policy?: Parameters<typeof renderPolicyAllowsSeo>[0];
  signal?: AbortSignal;
}) {
  const coverage = { status: "partial" as const, complete: false as const, sources: 0, urls: 0, truncated: false, omitted_dynamic_routes: [] as string[] };
  const items: PublicSitemapItem[] = [];
  if (!indexable || !origin || (policy && (!policy.seo || policy.visibility === "private" || !policy.routes.some(route => route.seo && route.access === "public")))) return { items, coverage };
  approvedPublicOrigin(origin);
  const deadline = Date.now() + PUBLIC_SITEMAP_LIMITS.total_ms;
  const seen = new Set<string>(); const sources = new Set<string>();
  for (const route of routes) {
    signal?.throwIfAborted();
    if ((route.access ?? "public") !== "public") continue;
    if (!mayHavePublicPaths(patternsFor(route), policy)) continue;
    let entries: RouteEntry[] = [{ params: {} }];
    if (route.path.includes("[")) {
      const source = route.publicSource;
      if (!source) { coverage.omitted_dynamic_routes.push(route.id); continue; }
      if (source.access !== "public" || source.freshness !== "request" || !source.id || sources.has(source.id)) throw new Error("Public URL sources require unique identities, public access and request freshness");
      if (coverage.sources >= PUBLIC_SITEMAP_LIMITS.sources || Date.now() >= deadline) { coverage.truncated = true; coverage.omitted_dynamic_routes.push(route.id); continue; }
      sources.add(source.id); coverage.sources += 1;
      entries = source.entries(await fetchPublicJson(source.origin, source.path, { deadline, signal }));
      if (!Array.isArray(entries)) throw new Error("Public URL source entries must be an array");
      if (entries.length > PUBLIC_SITEMAP_LIMITS.entries) coverage.truncated = true;
      entries = entries.slice(0, PUBLIC_SITEMAP_LIMITS.entries);
    }
    for (const entry of entries) {
      checkedEntry(route, entry);
      for (const item of urlsFor(route, entry)) {
        const url = new URL(item.url);
        if (url.origin !== origin || url.username || url.password || url.search || url.hash) throw new Error("Public sitemap URLs must use the approved canonical origin");
        concretePath(url.pathname);
        if (!renderPolicyAllowsSeo(policy, url.pathname)) continue;
        if (seen.has(url.href)) throw new Error("Duplicate public sitemap URL");
        if (items.length >= PUBLIC_SITEMAP_LIMITS.urls) { coverage.truncated = true; return { items, coverage: { ...coverage, urls: items.length } }; }
        seen.add(url.href); items.push(item);
      }
    }
  }
  coverage.urls = items.length;
  return { items, coverage };
}
