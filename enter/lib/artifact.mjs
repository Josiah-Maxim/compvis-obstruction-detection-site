import { existsSync, lstatSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { normalizeAppPath } from "next/dist/shared/lib/router/utils/app-paths.js";
import { routeKey } from "./render-policy-values.mjs";
import { POLICY_LIMITS, validatePolicyFacts, validateRoutePath } from "./render-policy.mjs";
import { parseStrictJson } from "./strict-json.mjs";
import { formatPagePath } from "./site-env.mjs";
import { containedPath, regularBytes } from "./runtime-files.mjs";

export const ARTIFACT_FILE = "enter.artifact.json";
const readJson = (file) => parseStrictJson(readFileSync(file), path.basename(file));
export const isInternalNextRoute = (value) => ["/_not-found", "/_global-error", "/404", "/500", "/_app", "/_document", "/_error"].includes(routeKey(value));

function manifestPath(value) {
  return (value.replace(/\/+$/, "") || "/").split("/").map((segment) => segment.includes("[") ? segment : encodeURIComponent(decodeURIComponent(segment))).join("/");
}

function isStatic(entry) {
  return entry && entry.initialRevalidateSeconds === false && (entry.compute === undefined || entry.compute === "static");
}

// Compiler manifests describe the emitted shell. Client component boundaries
// never change an observed SSG/SSR fact into CSR.
export function observeNextRoutes(root = process.cwd()) {
  const prerender = readJson(path.join(root, ".next/prerender-manifest.json"));
  const app = readJson(path.join(root, ".next/server/app-paths-manifest.json"));
  const compiled = path.join(root, ".next/required-server-files.json");
  const trailingSlash = !existsSync(compiled) || readJson(compiled).config?.trailingSlash !== false;
  const facts = new Map();
  for (const [appPath] of Object.entries(app)) {
    const pathname = manifestPath(normalizeAppPath(appPath));
    if (isInternalNextRoute(pathname)) continue;
    const handler = appPath.endsWith("/route");
    const candidates = Object.entries(prerender.routes).filter(([url, entry]) => routeKey(entry.srcRoute || url) === routeKey(pathname));
    const closedPattern = !pathname.includes("[") || prerender.dynamicRoutes?.[pathname]?.fallback === false;
    const staticShell = closedPattern && candidates.length > 0 && candidates.every(([, entry]) => isStatic(entry));
    const hasRevalidation = candidates.some(([, entry]) => typeof entry.initialRevalidateSeconds === "number");
    if (hasRevalidation || (prerender.dynamicRoutes?.[pathname] && !closedPattern)) throw new Error(`Route '${pathname}' uses revalidation/fallback prerendering, unsupported in the no-store pilot. Use force-dynamic + cache: 'no-store' or a complete static export.`);
    facts.set(pathname, handler ? "unknown" : staticShell ? "ssg" : "ssr");
  }
  for (const [rawPath, entry] of Object.entries(prerender.routes)) {
    const pathname = manifestPath(rawPath);
    if (!isInternalNextRoute(pathname) && entry.routeType !== "route" && !facts.has(pathname)) facts.set(pathname, isStatic(entry) ? "ssg" : "unknown");
  }
  return [...facts].sort(([a], [b]) => a.localeCompare(b)).map(([pathname, rendering], index) => ({ id: `next-${index + 1}`, path: formatPagePath(pathname, trailingSlash), rendering }));
}

export function validateArtifact(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${ARTIFACT_FILE}: expected an object`);
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > POLICY_LIMITS.bytes) throw new Error(`${ARTIFACT_FILE}: descriptor exceeds 1 MiB`);
  const fields = value.kind === "server" ? ["schema_version", "kind", "adapter", "runtime", "assets", "entry", "routes"] : ["schema_version", "kind", "adapter", "assets", "routes"];
  for (const key of Object.keys(value)) if (!fields.includes(key)) throw new Error(`${ARTIFACT_FILE}: unknown field '${key}'`);
  if (value.schema_version !== 1 || !["static", "server"].includes(value.kind)) throw new Error(`${ARTIFACT_FILE}: unsupported schema_version or kind`);
  if (value.kind === "server" && (value.adapter !== "opennext" || value.runtime !== "cloudflare-workers")) throw new Error(`${ARTIFACT_FILE}: server pilot requires opennext/cloudflare-workers`);
  if (value.kind === "static" && value.adapter !== undefined && value.adapter !== "next-export") throw new Error(`${ARTIFACT_FILE}: static adapter must be next-export or omitted`);
  for (const key of value.kind === "server" ? ["assets", "entry"] : ["assets"]) {
    const relative = value[key];
    if (typeof relative !== "string" || !relative || Buffer.byteLength(relative, "utf8") > 1024 || relative.startsWith("-") || !/^[A-Za-z0-9/._@+-]+$/.test(relative) || relative.split("/").some((segment) => !segment || segment === "." || segment === ".." || Buffer.byteLength(segment, "utf8") > 255)) throw new Error(`${ARTIFACT_FILE}: ${key} must be a platform-safe relative path within 1024 bytes`);
  }
  if (value.kind === "server" && ((!value.entry.endsWith(".js") && !value.entry.endsWith(".mjs")) || value.entry === value.assets || value.entry.startsWith(`${value.assets}/`) || value.assets.startsWith(`${value.entry}/`))) throw new Error(`${ARTIFACT_FILE}: Worker entry must be a separate .js or .mjs file outside public assets`);
  if (value.routes !== undefined) {
    if (!Array.isArray(value.routes) || value.routes.length > POLICY_LIMITS.routes) throw new Error(`${ARTIFACT_FILE}: routes must contain at most 1024 entries`);
    const paths = new Set(); const ids = new Set();
    for (const route of value.routes) {
      if (!route || typeof route !== "object" || Object.keys(route).sort().join(",") !== "id,path,rendering" || typeof route.id !== "string" || !route.id || Buffer.byteLength(route.id, "utf8") > 256 || /[\s\p{C}]/u.test(route.id) || ids.has(route.id)) throw new Error(`${ARTIFACT_FILE}: route facts require a bounded unique id, path and rendering only`);
      validateRoutePath(route.path);
      if (paths.has(routeKey(route.path)) || !["ssg", "ssr", "csr", "unknown"].includes(route.rendering) || (value.kind === "static" && route.rendering === "ssr")) throw new Error(`${ARTIFACT_FILE}: duplicate path or invalid rendering fact`);
      paths.add(routeKey(route.path)); ids.add(route.id);
    }
  }
  return value;
}

export function validateBuiltArtifact(root, artifact, policy = null) {
  validateArtifact(artifact);
  const realRoot = realpathSync(root);
  for (const key of artifact.kind === "server" ? ["entry", "assets"] : ["assets"]) {
    const full = path.join(root, artifact[key]);
    if (!existsSync(full)) throw new Error(`${ARTIFACT_FILE}: ${key} '${artifact[key]}' is missing; rebuild first`);
    const stat = lstatSync(full);
    if (stat.isSymbolicLink() || !realpathSync(full).startsWith(`${realRoot}${path.sep}`) || (key === "entry" ? !stat.isFile() : !stat.isDirectory())) throw new Error(`${ARTIFACT_FILE}: ${key} must be a regular contained ${key === "entry" ? "file" : "directory"}`);
  }
  if (artifact.kind === "static" && !existsSync(path.join(root, artifact.assets, "index.html"))) throw new Error(`${ARTIFACT_FILE}: static index.html is missing`);
  validatePolicyFacts(policy, artifact);
  return artifact;
}

export function readArtifact(root = process.cwd()) {
  const filename = path.join(root, ARTIFACT_FILE);
  if (!existsSync(filename)) return null;
  if (lstatSync(filename).size > POLICY_LIMITS.bytes) throw new Error(`${ARTIFACT_FILE}: descriptor exceeds 1 MiB`);
  return validateArtifact(parseStrictJson(regularBytes(containedPath(root, ARTIFACT_FILE), POLICY_LIMITS.bytes), ARTIFACT_FILE));
}

export function emitArtifact(root, kind, policy, { adapter } = {}) {
  const artifact = kind === "server"
    ? { schema_version: 1, kind, adapter: "opennext", runtime: "cloudflare-workers", assets: ".open-next/assets", entry: ".open-next/worker.js", routes: observeNextRoutes(root) }
    : { schema_version: 1, kind, ...(adapter === undefined ? {} : { adapter }), assets: "dist", ...(policy ? { routes: observeNextRoutes(root) } : {}) };
  validateBuiltArtifact(root, artifact, policy);
  // Outside the formal build an earlier path may remain, possibly a symlink:
  // unlink the path itself and create exclusively, never following a link.
  const filename = path.join(root, ARTIFACT_FILE);
  rmSync(filename, { force: true });
  writeFileSync(filename, `${JSON.stringify(artifact, null, 2)}\n`, { flag: "wx" });
  return artifact;
}
