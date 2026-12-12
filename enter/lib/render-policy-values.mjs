// Pure route-policy helpers shared by metadata resolution and the Worker envelope.
export function routeKey(value) {
  return decodeURIComponent(value).replace(/\/+$/, "") || "/";
}

export function pathMatches(pattern, pathname) {
  const patternParts = routeKey(pattern).split("/").filter(Boolean);
  const parts = routeKey(pathname).split("/").filter(Boolean);
  for (let i = 0; i < patternParts.length; i += 1) {
    const segment = patternParts[i];
    if (/^\[\[\.\.\.[^\]]+\]\]$/.test(segment)) return true;
    if (/^\[\.\.\.[^\]]+\]$/.test(segment)) return parts.length > i;
    if (i >= parts.length) return false;
    if (!/^\[[^\]]+\]$/.test(segment) && segment !== parts[i]) return false;
  }
  return parts.length === patternParts.length;
}

export function matchingRoutes(policy, pathname) {
  return policy?.routes.filter((route) => pathMatches(route.path, pathname)) ?? [];
}

// Every matching restriction tightens policy; a broad public pattern cannot
// opt a more specific private route back into indexing or runtime collection.
export function renderPolicyAllowsSeo(policy, pathname) {
  if (!policy) return true;
  if (!policy.seo || policy.visibility === "private") return false;
  const matches = matchingRoutes(policy, pathname);
  return matches.length > 0 && matches.every((route) => route.seo && route.access === "public");
}

export function routeIndexingReasons(route, override) {
  const reasons = [];
  if ((route.access ?? "public") !== "public") reasons.push("route:restricted");
  if (route.indexing === "noindex" && override?.indexing !== "index") reasons.push("route:noindex");
  if (override?.indexing === "noindex") reasons.push("override:noindex");
  return reasons;
}
