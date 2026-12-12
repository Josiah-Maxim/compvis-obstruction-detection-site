import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { isMain } from "./lib/cli.mjs";
import { checkRuntime, RUNTIME_SCAN_LIMITS, validateRuntimePaths } from "./lib/runtime-seo.mjs";
import { DOMParser } from "linkedom";
import { isInternalNextRoute } from "./lib/artifact.mjs";
import { loadSiteContext } from "./lib/site-context.mjs";
import { renderPolicyAllowsSeo } from "./lib/render-policy-values.mjs";
import { containedPath, regularBytes, regularTree, runtimeDiagnostic, sha256, writeContainedFile } from "./lib/runtime-files.mjs";
import { prepareRuntimePackage, serverBuild } from "./lib/runtime-package.mjs";
import { cliCancellation, createRuntimeJob, minimalRuntimeConfig, RUNTIME_COMPATIBILITY_DATE, RUNTIME_COMPATIBILITY_FLAGS, startWrangler, writeRuntimeConfig } from "./lib/runtime-process.mjs";
import { parseStrictJson } from "./lib/strict-json.mjs";
import { printReport, remainingRules } from "./seo-check.mjs";
import { RULES } from "./lib/seo/catalogue.mjs";
import { runRouteAudits, runtimeAuditRoutes } from "./lib/seo/route-audits.mjs";
import { verifiedLogicalOrigin } from "./lib/seo/audit-network.mjs";

export async function freeLoopbackPort() {
  const server = createServer();
  try {
    await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    return server.address().port;
  } finally { if (server.listening) await new Promise((resolve) => server.close(resolve)); }
}

export function builtPublicPaths(build) {
  const candidates = [];
  const manifest = containedPath(build.root, ".next/prerender-manifest.json", { missing: true });
  if (existsSync(manifest)) {
    const routes = parseStrictJson(regularBytes(manifest, 8 * 1024 * 1024), "Next prerender routes").routes || {};
    for (const [pathname, route] of Object.entries(routes)) {
      if (route.routeType !== "route" && !isInternalNextRoute(pathname)) candidates.push(pathname);
    }
  }
  const origin = loadSiteContext({ root: build.root }).origin;
  if (origin) for (const file of regularTree(containedPath(build.root, build.artifact.assets))) {
    if (!file.name.startsWith(`cdn-cgi/_next_cache/${build.buildId}/route-cache/APP_ROUTE/`) || !file.name.endsWith("/$/sitemap.xml.cache")) continue;
    const cache = parseStrictJson(regularBytes(file.filename, 1048576), "built registry sitemap cache");
    if (cache.type !== "route" || cache.meta?.status !== 200 || typeof cache.body !== "string") continue;
    const document = new DOMParser().parseFromString(cache.body, "application/xml");
    for (const loc of document.querySelectorAll("url > loc")) {
      const url = new URL(loc.textContent);
      if (url.origin === origin && !url.username && !url.password && !url.search && !url.hash) candidates.push(url.pathname);
    }
  }
  return candidates.filter((pathname) => renderPolicyAllowsSeo(build.policy, pathname));
}

export function runtimeSamplePaths(policy, explicit, builtPaths = []) {
  if (explicit) return validateRuntimePaths(explicit, RUNTIME_SCAN_LIMITS.paths);
  const candidates = [...policy.routes.filter((route) => !route.path.includes("[")).map((route) => route.path), ...builtPaths];
  const seen = new Set();
  const paths = candidates.filter((pathname) => {
    const key = pathname.replace(/\/+$/, "") || "/";
    if (!renderPolicyAllowsSeo(policy, pathname) || seen.has(key)) return false;
    seen.add(key); return true;
  });
  if (!paths.length) throw Object.assign(new Error("UNSUPPORTED_PUBLIC_RUNTIME_SAMPLES: no concrete public SEO policy routes; supply explicit public dynamic samples"), { code: "RUNTIME_UNAVAILABLE" });
  return validateRuntimePaths(paths, Infinity);
}

export function runtimeWrapper(main, prefix, publicAssets, readyPath, nonce, assets = [], logicalOrigin = null) {
  const publicSet = new Set(publicAssets);
  const hiddenAssets = assets.filter(path => !publicSet.has(path));
  return `import worker from ${JSON.stringify(main)};
export * from ${JSON.stringify(main)};
const prefix = ${JSON.stringify(prefix)};
const publicAssets = new Set(${JSON.stringify(publicAssets)});
const hiddenAssets = new Set(${JSON.stringify(hiddenAssets)});
const logicalOrigin = ${JSON.stringify(logicalOrigin)};
export default { async fetch(request, env, context) {
  const url = new URL(request.url);
  if (logicalOrigin) {
    const logical = new URL(logicalOrigin); url.protocol = logical.protocol; url.hostname = logical.hostname; url.port = logical.port;
    request = new Request(url, request);
  }
  if (url.pathname === ${JSON.stringify(readyPath)}) return new Response(null, { headers: { "X-Enter-Runtime-Ready": ${JSON.stringify(nonce)} } });
  if (prefix && (url.pathname === prefix || url.pathname.startsWith(prefix + "/"))) {
    const pathname = url.pathname.slice(prefix.length);
    if (!["GET", "HEAD"].includes(request.method) || !publicAssets.has(pathname)) return new Response("Not found", { status: 404 });
    url.pathname = pathname;
    return env.ASSETS.fetch(new Request(url, request));
  }
  if (hiddenAssets.has(url.pathname) || ["/cdn-cgi/", "/_enter/", "/_next/data/", "/_next/server/"].some(path => url.pathname.startsWith(path))) return new Response("Not found", { status: 404 });
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return new Response("Bad request", { status: 400 }); }
  if (["GET", "HEAD"].includes(request.method) && publicAssets.has(pathname)) return env.ASSETS.fetch(request);
  return worker.fetch(request, env, context);
} };
`;
}

async function waitForWorker(owned, target, readyPath, nonce, signal) {
  const deadline = Date.now() + 30000;
  let exited = false;
  owned.completed.then(() => { exited = true; });
  while (Date.now() < deadline && !exited) {
    signal?.throwIfAborted();
    try {
      const response = await fetch(`${target}${readyPath}`, { redirect: "manual", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(500)]) : AbortSignal.timeout(500) });
      await response.body?.cancel();
      if (response.status === 200 && response.headers.get("x-enter-runtime-ready") === nonce) return;
    } catch { signal?.throwIfAborted(); }
    await pause(100, undefined, { signal });
  }
  throw new Error(exited ? "Local workerd exited before readiness; generated-source diagnostics suppressed" : "Local workerd did not pass its owned readiness challenge within 30 seconds");
}

export async function runRuntimeSeo({ root = process.cwd(), paths, out = "reports/seo/report.json", signal, onReady, audit = false, auditTimeoutMs = 180000, onAuditProgress } = {}) {
  root = path.resolve(root);
  const build = serverBuild(root);
  const explicit = Boolean(paths);
  paths = runtimeSamplePaths(build.policy, paths, explicit ? [] : builtPublicPaths(build));
  if (!paths.some((pathname) => renderPolicyAllowsSeo(build.policy, pathname))) throw new Error("No requested paths are public SEO routes; no Worker was started");
  containedPath(root, out, { missing: true });
  const job = createRuntimeJob(root);
  let owned;
  try {
    const packaged = await prepareRuntimePackage(root, job.directory, signal);
    const assets = path.join(job.directory, "assets");
    mkdirSync(assets);
    for (const asset of packaged.value.assets) {
      const filename = path.join(assets, asset.path.slice(1));
      mkdirSync(path.dirname(filename), { recursive: true });
      writeFileSync(filename, Buffer.from(asset.content_base64, "base64"));
    }
    const readyPath = `/__enter_runtime_ready_${randomUUID().replaceAll("-", "")}`;
    const nonce = randomUUID();
    const wrapper = path.join(job.directory, "scan-worker.mjs");
    const siteContext = loadSiteContext({ root });
    const logicalOrigin = audit ? verifiedLogicalOrigin({ origin: siteContext.origin, origin_source: siteContext.originSource }) : null;
    writeFileSync(wrapper, runtimeWrapper(path.join(packaged.bundle, packaged.value.main_module), packaged.value.asset_prefix, packaged.value.public_asset_paths, readyPath, nonce, packaged.value.assets.map(asset => asset.path), logicalOrigin));
    // A separate config directory prevents Wrangler from reusing build config or dotenv files.
    const local = path.join(job.directory, "local"); mkdirSync(local);
    const config = writeRuntimeConfig(local, minimalRuntimeConfig(wrapper, assets));
    const port = await freeLoopbackPort();
    const target = `http://127.0.0.1:${port}`;
    owned = startWrangler(["dev", "--local", "--ip", "127.0.0.1", "--port", String(port), "--inspector-port", "0", "--config", config, "--persist-to", path.join(job.directory, "state"), "--log-level", "error"], job.directory);
    await waitForWorker(owned, target, readyPath, nonce, signal);
    if (onReady) await onReady({ target, package: packaged.value });
    const requested = paths.slice(0, RUNTIME_SCAN_LIMITS.paths);
    const skipped = paths.slice(RUNTIME_SCAN_LIMITS.paths).filter(pathname => renderPolicyAllowsSeo(build.policy, pathname))
      .map(path => ({ path, reason: "Runtime document exceeds the 256-path scan limit" }));
    let report = await checkRuntime({ root, url: target, source: "local-workerd", paths: requested, scanInventory: true, signal });
    const routes = runtimeAuditRoutes(report.samples);
    routes.failures.push(...skipped);
    const unassessed = new Set(report.coverage.unassessed_routes.map(route => route.path));
    for (const failure of routes.failures) {
      if (!unassessed.has(failure.path)) report.coverage.unassessed_routes.push({ ...failure, rendering: "unknown" });
    }
    report.generator.name = "enter-runtime-seo-run";
    const commit = String(process.env.ENTER_SEO_COMMIT || "").trim();
    if (/^[0-9a-f]{7,64}$/i.test(commit)) report.source.commit = commit.toLowerCase();
    report.provenance = {
      ...report.provenance, artifact_sha256: packaged.value.artifact_sha256,
      release_id: packaged.value.release_id, asset_prefix: packaged.value.asset_prefix,
      compatibility_date: RUNTIME_COMPATIBILITY_DATE, compatibility_flags: RUNTIME_COMPATIBILITY_FLAGS,
      wrangler_version: owned.tooling.wrangler_version, workerd_version: owned.tooling.workerd_version, workerd_supported_date: owned.tooling.workerd_supported_date,
      runner: "isolated-local-workerd", startup_limit_ms: 30000,
      sample_selection: explicit ? "explicit-public-paths" : "public-policy-prerender-registry-sitemap",
      sample_inventory_sha256: sha256(JSON.stringify(paths)),
    };
    if (owned.tooling.workerd_supported_date < RUNTIME_COMPATIBILITY_DATE) {
      report.coverage.unassessed_checks.push(`Local workerd supports ${owned.tooling.workerd_supported_date}; configured ${RUNTIME_COMPATIBILITY_DATE} semantics require host qualification`);
      report.coverage.limitations = report.coverage.unassessed_checks;
    }
    if (audit) {
      report = await runRouteAudits({ report, target, ...routes, root, logicalOrigin: verifiedLogicalOrigin(report.site), source: "local-workerd",
        sourceCommit: report.source?.commit || null, artifactSha256: report.provenance.artifact_sha256, outputDir: path.join(path.dirname(out), "enter-seo"),
        timeoutMs: auditTimeoutMs, signal, onProgress: onAuditProgress });
    }
    writeContainedFile(root, out, `${JSON.stringify(report)}\n`);
    return report;
  } finally { try { await owned?.stop(); } finally { job.close(); } }
}

export function runtimeRunOptions(argv, root = process.cwd()) {
  const options = {};
  const values = ["paths", "paths-file", "out", "rules", "browser-timeout-ms"];
  const flags = ["json", "strict", "require-complete", "audit", "progress"];
  for (const arg of argv) {
    const match = /^--([a-z-]+)(?:=(.*))?$/.exec(arg);
    if (!match || Object.hasOwn(options, match[1]) || (!values.includes(match[1]) && !flags.includes(match[1])) || (values.includes(match[1]) ? !match[2] : match[2] !== undefined)) throw new Error("Usage: node enter/runtime-seo-run.mjs [--paths=/a/,/b/ | --paths-file=public-samples.json] [--out=reports/seo/report.json] [--audit] [--browser-timeout-ms=180000] [--progress] [--json] [--strict] [--rules=ids] [--require-complete]");
    options[match[1]] = match[2] ?? true;
  }
  if (options["browser-timeout-ms"] !== undefined && (!Number.isInteger(Number(options["browser-timeout-ms"])) || Number(options["browser-timeout-ms"]) < 1000 || Number(options["browser-timeout-ms"]) > 180000)) throw new Error("--browser-timeout-ms must be 1000..180000");
  if (options.paths && options["paths-file"]) throw new Error("Supply only one of --paths and --paths-file");
  if (options.paths) options.paths = options.paths.split(",");
  if (options["paths-file"]) {
    const value = parseStrictJson(regularBytes(containedPath(root, options["paths-file"]), 65536), "runtime public samples");
    if (!value || Object.keys(value).join(",") !== "paths") throw new Error("--paths-file must contain only {\"paths\":[\"/public/url/\"]}");
    options.paths = value.paths;
    validateRuntimePaths(options.paths, RUNTIME_SCAN_LIMITS.paths);
  }
  if (options.paths) validateRuntimePaths(options.paths, RUNTIME_SCAN_LIMITS.paths);
  if (options.rules) for (const rule of options.rules.split(",")) if (!Object.hasOwn(RULES, rule)) throw new Error("Unknown runtime SEO rule ID");
  return options;
}

if (isMain(import.meta.url)) {
  const cancellation = cliCancellation();
  try {
    const options = runtimeRunOptions(process.argv.slice(2));
    const report = await runRuntimeSeo({ paths: options.paths, out: options.out, signal: cancellation.signal, audit: Boolean(options.audit),
      auditTimeoutMs: options["browser-timeout-ms"] === undefined ? undefined : Number(options["browser-timeout-ms"]), onAuditProgress: options.progress ? event => console.error(JSON.stringify({ type: "enter_seo_audit_phase", ...event })) : undefined });
    if (options.json) console.log(JSON.stringify(report, null, 2));
    else printReport(report, { reportFile: path.resolve(options.out || "reports/seo/report.json") });
    const runtimeFailure = !report.coverage.checked_pages || report.issues.some(issue => issue.rule_id === "runtime.response.failed");
    if ((!options.audit && runtimeFailure) || (options.strict && (!report.coverage.checked_pages || report.summary.error > 0 || report.summary.blocker > 0)) || (options.rules && remainingRules(report, options.rules).length) || (options["require-complete"] && !report.coverage.coverage_complete)) process.exitCode = 1;
  } catch (error) {
    if (error.code === "RUNTIME_UNAVAILABLE") {
      console.error(JSON.stringify({ status: "unavailable", code: "RUNTIME_UNAVAILABLE", reason: error.message }));
      process.exitCode = 3;
    } else {
      console.error(`enter runtime seo run: ${runtimeDiagnostic(error)}`);
      process.exitCode = 2;
    }
  } finally { cancellation.close(); }
}
