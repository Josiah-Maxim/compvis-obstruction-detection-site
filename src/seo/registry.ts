// Lookup helpers over the route registry.

import { fillPath, localizedPath, routeParameter } from "./resolve.ts";
import type { LocaleRouting } from "../../enter/lib/site-env.mjs";
import { routes } from "./routes.ts";
import type { RouteDefinition, RouteEntry } from "./types.ts";

const registry: readonly RouteDefinition[] = routes;

export function getRoute(id: string): RouteDefinition {
  const route = registry.find((candidate) => candidate.id === id);
  if (!route) {
    throw new Error(`Route "${id}" is not registered in src/seo/routes.ts`);
  }
  return route;
}

export function allRoutes(): readonly RouteDefinition[] {
  return registry;
}

/** Param sets for a route; static routes yield a single empty set. */
export async function routeEntries(route: RouteDefinition): Promise<RouteEntry[]> {
  if (!route.path.includes("[")) return [{ params: {} }];
  if (!route.entries) {
    throw new Error(`Dynamic route "${route.id}" (${route.path}) must define entries() in src/seo/routes.ts`);
  }
  return await route.entries();
}

/** Convert registry strings to the scalar and array params Next expects. */
export async function staticParamsFor(id: string): Promise<Record<string, string | string[]>[]> {
  const route = getRoute(id);
  const parameters = route.path.split("/").map(routeParameter).filter((param) => param?.rest);
  return (await routeEntries(route)).map(({ params }) => {
    const output: Record<string, string | string[]> = { ...params };
    for (const param of parameters) {
      const value = Object.hasOwn(params, param.name) ? params[param.name] : undefined;
      if (value) output[param.name] = value.split("/");
      else if (param.optional) output[param.name] = [];
      else throw new Error(`Missing route param "${param.name}" for ${route.path}`);
    }
    return output;
  });
}

/** Most URLs listed per dynamic route in the editor's route picker. */
const PREVIEW_ENTRIES_PER_ROUTE = 20;

export type PreviewRoute = { name: string; path: string };

/**
 * Pages of one language for the Enter editor's route picker (exposed as
 * `window.__routers__` in dev servers and preview builds). Dynamic routes
 * list their first entries.
 */
export async function previewRoutes(lang: string, routing?: LocaleRouting): Promise<PreviewRoute[]> {
  const list: PreviewRoute[] = [];
  for (const route of registry) {
    const entries = route.path.includes("[")
      ? (await routeEntries(route)).slice(0, PREVIEW_ENTRIES_PER_ROUTE)
      : [{ params: {} }];
    for (const entry of entries) {
      const params = Object.values(entry.params);
      list.push({
        name: params.length ? `${route.id} (${params.join(", ")})` : route.id,
        path: localizedPath(lang, fillPath(route.path, entry.params), routing),
      });
    }
  }
  return list;
}
