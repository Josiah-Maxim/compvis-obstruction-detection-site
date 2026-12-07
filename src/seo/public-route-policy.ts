import { localizedPath } from "./resolve.ts";
import { routeIndexingReasons, routeKey } from "../../enter/lib/render-policy-values.mjs";
import type { ResolveContext, RouteDefinition, SeoConfig } from "./types.ts";

type Policy = ResolveContext["renderPolicy"];
const parts = (path: string): string[] => routeKey(path).split("/").filter(Boolean);
const rest = (part: string) => /^\[\[?\.\.\./.test(part);
const optional = (part: string) => part.startsWith("[[...");
const parameter = (part: string) => part.startsWith("[");

function intersection(a: string[], b: string[]): string[] | null {
  const result: string[] = [];
  let i = 0;
  for (; i < a.length && i < b.length; i++) {
    if (rest(a[i]) || rest(b[i])) {
      if (rest(a[i]) && rest(b[i])) return [...result, optional(a[i]) ? b[i] : a[i]];
      const tail = rest(a[i]) ? b.slice(i) : a.slice(i);
      const catchAll = rest(a[i]) ? a[i] : b[i];
      if (!optional(catchAll) && tail.length === 1 && optional(tail[0])) tail[0] = catchAll;
      return [...result, ...tail];
    }
    if (!parameter(a[i]) && !parameter(b[i]) && a[i] !== b[i]) return null;
    result.push(parameter(a[i]) ? b[i] : a[i]);
  }
  const remaining = a.length > i ? a.slice(i) : b.slice(i);
  return !remaining.length || (remaining.length === 1 && optional(remaining[0])) ? result : null;
}

function covers(pattern: string[], candidate: string[]): boolean {
  for (let i = 0; i < pattern.length; i++) {
    if (rest(pattern[i])) return optional(pattern[i]) || (candidate.length > i && !(candidate.length === i + 1 && optional(candidate[i])));
    if (i >= candidate.length || rest(candidate[i])) return false;
    if (!parameter(pattern[i]) && (parameter(candidate[i]) || pattern[i] !== candidate[i])) return false;
  }
  return pattern.length === candidate.length;
}

// Conservative source admission; concrete URL policy remains authoritative after enumeration.
export function mayHavePublicPaths(patterns: string[], policy: Policy): boolean {
  if (!patterns.length) return false;
  if (!policy) return true;
  if (!policy.seo || policy.visibility === "private") return false;
  const denied = policy.routes.filter(route => !route.seo || route.access !== "public").map(route => parts(route.path));
  return patterns.some(pattern => policy.routes.some(rule => {
    if (!rule.seo || rule.access !== "public") return false;
    const candidate = intersection(parts(pattern), parts(rule.path));
    return candidate !== null && !denied.some(block => covers(block, candidate));
  }));
}

type PublicPatternContext = Pick<ResolveContext, "languages" | "defaultLocaleAtRoot" | "fallbackLanguage"> & {
  config: Pick<SeoConfig, "route_overrides">;
};

export function localizedPublicPatterns(route: Pick<RouteDefinition, "id" | "path" | "access" | "indexing">, ctx: PublicPatternContext): string[] {
  return ctx.languages.filter(language => !routeIndexingReasons(route, ctx.config.route_overrides?.[route.id]?.[language]).length).map(language => localizedPath(language, route.path, ctx));
}
