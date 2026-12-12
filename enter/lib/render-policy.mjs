import { existsSync } from "node:fs";
import path from "node:path";
import { routeKey } from "./render-policy-values.mjs";
import { parseStrictJson } from "./strict-json.mjs";
import { containedPath, regularBytes } from "./runtime-files.mjs";

export const POLICY_FILE = "enter.render.json";
export const POLICY_LIMITS = { bytes: 1048576, routes: 1024, path: 2048, reason: 4096, maxAge: 31536000 };
const fail = (location, message) => { throw new Error(`${POLICY_FILE} ${location}: ${message}`); };

function object(value, fields, location) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(location, "must be an object");
  for (const field of Object.keys(value)) if (!fields.includes(field)) fail(location, `unknown field '${field}'`);
}
function required(value, fields, location) {
  for (const field of fields) if (!Object.hasOwn(value, field)) fail(location, `missing required field '${field}'`);
}
function enumeration(value, choices, location) {
  if (!choices.includes(value)) fail(location, `must be one of ${choices.join(", ")}`);
}
function boolean(value, location) {
  if (typeof value !== "boolean") fail(location, "must be a boolean");
}
function reason(value, location) {
  if (typeof value !== "string" || !value.trim() || value.includes("\0") || Buffer.byteLength(value, "utf8") > POLICY_LIMITS.reason) fail(location, `must be nonempty, contain no NUL, and fit ${POLICY_LIMITS.reason} UTF-8 bytes`);
}

export function validateRoutePath(value, { concrete = false } = {}) {
  if (typeof value !== "string" || Buffer.byteLength(value, "utf8") > POLICY_LIMITS.path || !value.startsWith("/") || value.startsWith("//")) fail("path", "must be a rooted local path of at most 2048 UTF-8 bytes");
  if (/[?#\\\s\u0000-\u001f\u007f]/.test(value) || value.includes("//")) fail("path", "queries, fragments, URLs, whitespace and backslashes are not allowed");
  let decoded;
  try { decoded = decodeURIComponent(value); } catch { fail("path", "invalid percent encoding"); }
  if (decoded !== value && /[%?#\\\u0000-\u001f\u007f]/.test(decoded.replaceAll("/", ""))) fail("path", "encoded delimiters and double encoding are not allowed");
  if (/%(?:2f|5c|3f|23|25)/i.test(value)) fail("path", "encoded delimiters and double encoding are not allowed");
  if (!/^[\p{L}\p{Nd}/._~@+\[\]-]+$/u.test(decoded)) fail("path", "decoded path must match the platform route grammar");
  const segments = decoded.split("/").filter(Boolean);
  const names = new Set();
  for (const [index, segment] of segments.entries()) {
    if (segment === "." || segment === "..") fail("path", "traversal is not allowed");
    if (!/[\[\]]/.test(segment)) continue;
    const match = /^(?:\[([A-Za-z0-9_-]{1,256})\]|\[\.\.\.([A-Za-z0-9_-]{1,256})\]|\[\[\.\.\.([A-Za-z0-9_-]{1,256})\]\])$/.exec(segment);
    if (concrete || !match) fail("path", concrete ? "runtime paths must be concrete; supply a real public URL, not a Next pattern" : "invalid Next route parameter");
    const name = match[1] || match[2] || match[3];
    if (names.has(name)) fail("path", "duplicate route parameter");
    names.add(name);
    if ((match[2] || match[3]) && index !== segments.length - 1) fail("path", "catch-all parameters must be the final segment");
  }
  return value;
}

export function validateRenderPolicy(value) {
  const fields = ["schema_version", "deployment", "visibility", "seo", "reason", "routes"];
  object(value, fields, "(root)"); required(value, fields, "(root)");
  if (value.schema_version !== 1) fail("schema_version", "only version 1 is supported");
  enumeration(value.deployment, ["static", "server"], "deployment");
  enumeration(value.visibility, ["public", "private", "mixed"], "visibility");
  boolean(value.seo, "seo"); reason(value.reason, "reason");
  if (value.visibility === "private" && value.seo) fail("seo", "private projects cannot enable SEO");
  if (!Array.isArray(value.routes) || !value.routes.length || value.routes.length > POLICY_LIMITS.routes) fail("routes", "must contain 1 to 1024 routes");
  const seen = new Set();
  value.routes.forEach((route, index) => {
    const location = `routes[${index}]`;
    const fields = ["path", "rendering", "seo", "access", "freshness", "reason"];
    object(route, fields, location); required(route, fields, location);
    validateRoutePath(route.path);
    const key = routeKey(route.path);
    if (seen.has(key)) fail(`${location}.path`, `duplicate route '${key}' (trailing slashes are equivalent)`);
    seen.add(key);
    enumeration(route.rendering, ["ssg", "ssr", "csr"], `${location}.rendering`);
    enumeration(route.access, ["public", "authenticated"], `${location}.access`);
    boolean(route.seo, `${location}.seo`); reason(route.reason, `${location}.reason`);
    if (route.seo && (!value.seo || value.visibility === "private" || route.access === "authenticated")) fail(`${location}.seo`, "SEO requires a public route and project SEO enabled");
    if (value.visibility === "public" && route.access !== "public") fail(`${location}.access`, "public visibility requires public routes; use mixed for a private admin route");
    if (value.visibility === "private" && route.access !== "authenticated") fail(`${location}.access`, "private visibility requires authenticated routes");
    if (route.access === "authenticated" && route.rendering === "ssg") fail(`${location}.rendering`, "authenticated SSG is unsupported; use a static CSR shell or authorized request-time SSR");
    if (value.deployment === "static" && route.rendering === "ssr") fail(`${location}.rendering`, "SSR requires deployment: 'server'; static export cannot serve request-time HTML");
    object(route.freshness, ["mode", "max_age_seconds"], `${location}.freshness`); required(route.freshness, ["mode"], `${location}.freshness`);
    enumeration(route.freshness.mode, ["build", "request", "client", "revalidate"], `${location}.freshness.mode`);
    if (Object.hasOwn(route.freshness, "max_age_seconds") && (!Number.isSafeInteger(route.freshness.max_age_seconds) || route.freshness.max_age_seconds < 0 || route.freshness.max_age_seconds > POLICY_LIMITS.maxAge)) fail(`${location}.freshness.max_age_seconds`, "must be an integer from 0 to 31536000");
    if (route.freshness.mode === "revalidate") fail(`${location}.freshness.mode`, "revalidate/ISR is unsupported in this pilot; use ssr + request + no-store, or ssg + build");
    if (Object.hasOwn(route.freshness, "max_age_seconds")) fail(`${location}.freshness.max_age_seconds`, "must be absent for build/request/client freshness; revalidate is unsupported in this pilot");
    const expected = { ssg: "build", ssr: "request", csr: "client" }[route.rendering];
    if (route.freshness.mode !== expected) fail(`${location}.freshness.mode`, `${route.rendering} requires '${expected}' freshness`);
  });
  if (value.deployment === "server" && !value.routes.some((route) => route.rendering === "ssr")) {
    fail("deployment", "use static deployment for SSG and CSR; a server build requires a declared request-time page");
  }
  return value;
}

export function loadRenderPolicy(root = process.cwd()) {
  const file = path.join(root, POLICY_FILE);
  if (!existsSync(file)) return null;
  const bytes = regularBytes(containedPath(root, POLICY_FILE), POLICY_LIMITS.bytes);
  let value;
  try { value = parseStrictJson(bytes, POLICY_FILE); } catch { fail("(root)", "invalid or empty JSON (including duplicate fields); remove the file to keep legacy static behavior"); }
  return validateRenderPolicy(value);
}

export function validatePolicyFacts(policy, artifact) {
  if (!policy) return;
  if (policy.deployment !== artifact.kind) fail("deployment", `requested '${policy.deployment}', but the build emitted '${artifact.kind}'; rebuild with the formal Enter tooling`);
  const facts = new Map((artifact.routes || []).map((route) => [routeKey(route.path), route.rendering]));
  for (const route of policy.routes) {
    const observed = facts.get(routeKey(route.path));
    const allowed = route.rendering === "csr" ? ["csr", "ssg"] : [route.rendering];
    if (!observed || !allowed.includes(observed)) fail(`route '${route.path}'`, `requested ${route.rendering}, observed ${observed || "missing"}. Match the policy to Next's emitted routes; a 'use client' module does not prove pure CSR. A dynamic server shell must request ssr + request.`);
    facts.delete(routeKey(route.path));
  }
  for (const [pathname, rendering] of facts) {
    if (rendering === "ssr") fail(`route '${pathname}'`, "undeclared SSR page: prerender the page or declare its request-time requirement");
  }
}
