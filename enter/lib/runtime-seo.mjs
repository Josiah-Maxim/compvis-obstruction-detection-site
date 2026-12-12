import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseHTML } from "linkedom";
import { isLanguageEntryPage, readHead } from "./pages.mjs";
import { readArtifact, validateBuiltArtifact } from "./artifact.mjs";
import { loadRenderPolicy, validateRoutePath } from "./render-policy.mjs";
import { matchingRoutes, renderPolicyAllowsSeo, routeKey } from "./render-policy-values.mjs";
import { loadSiteContext } from "./site-context.mjs";
import { unassessedRuntimeReport } from "./runtime-report.mjs";
import { makeIssue, sortIssues, summarize } from "./seo/catalogue.mjs";
import { runChecks } from "./seo/report.mjs";
import { CHECKS } from "./seo/checks/index.mjs";
import { evaluation, unassessedBrowserChecks } from "./seo/evaluations.mjs";
import { observeSiteFiles } from "./seo/site-files.mjs";
import { metadataChecks } from "./seo/checks/metadata.mjs";
import { contentCheck, languageCheck, robotsCheck } from "./seo/checks/document.mjs";
import { structuredDataChecks } from "./seo/checks/structured-data.mjs";
import { localeFromPath } from "./seo/dom.mjs";
import { createCheckProgress } from "./seo/progress.mjs";

export const RUNTIME_RULES = ["runtime.response.failed", "runtime.social.incomplete"];
export const RUNTIME_LIMITS = { paths: 16, requests: 32, response_bytes: 1048576, total_bytes: 16777216, request_ms: 5000, total_ms: 30000 };
export const RUNTIME_SCAN_LIMITS = { ...RUNTIME_LIMITS, paths: 256, requests: 512 };
export const RUNTIME_AGENTS = [
  { name: "document", value: "Enter-Local-SEO/1.0" },
  { name: "link-preview", value: "Twitterbot/1.0" },
];

export function trustedLocalTarget(value, source) {
  if (source !== "local-workerd") throw new Error("--source=local-workerd is required; remote origins and arbitrary sources are not trusted runtime targets");
  const url = new URL(value);
  if (url.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(url.hostname) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("--url must be an explicit loopback HTTP origin, for example http://127.0.0.1:8787 (no credentials, path, query or fragment)");
  return url.origin;
}

export function validateRuntimePaths(paths, limit = RUNTIME_LIMITS.paths) {
  if (!Array.isArray(paths) || !paths.length || paths.length > limit) throw new Error(`Supply 1 to ${limit} explicit concrete paths`);
  const seen = new Set();
  for (const pathname of paths) {
    validateRoutePath(pathname, { concrete: true });
    if (seen.has(routeKey(pathname))) throw new Error("Duplicate runtime paths are not allowed");
    seen.add(routeKey(pathname));
  }
  return paths;
}

async function boundedResponse(url, agent, budget, signal) {
  if (budget.requests >= budget.maxRequests || budget.bytes >= RUNTIME_LIMITS.total_bytes || Date.now() >= budget.deadline) throw new Error("Runtime request/time budget exhausted");
  budget.requests += 1;
  const response = await fetch(url, {
    redirect: "manual",
    headers: { Accept: "text/html", "User-Agent": agent.value },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(Math.min(RUNTIME_LIMITS.request_ms, Math.max(1, budget.deadline - Date.now())))]) : AbortSignal.timeout(Math.min(RUNTIME_LIMITS.request_ms, Math.max(1, budget.deadline - Date.now()))),
  });
  if (response.status !== 200 || !response.headers.get("content-type")?.toLowerCase().includes("text/html")) {
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status}; expected 200 text/html without redirects`);
  }
  const declaredSize = Number(response.headers.get("content-length"));
  if (declaredSize > RUNTIME_LIMITS.response_bytes) { await response.body?.cancel(); throw new Error("Response exceeds 1 MiB body limit"); }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length; budget.bytes += chunk.length;
    if (size > RUNTIME_LIMITS.response_bytes || budget.bytes > RUNTIME_LIMITS.total_bytes) throw new Error("Runtime response/total body limit exceeded");
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  return { html: body.toString("utf8"), bytes: size, sha256: createHash("sha256").update(body).digest("hex"), robots: response.headers.get("x-robots-tag"), cacheControl: response.headers.get("cache-control") };
}

export async function checkRuntime({ root = process.cwd(), url, source, paths, signal, scanInventory = false }) {
  const limits = scanInventory ? RUNTIME_SCAN_LIMITS : RUNTIME_LIMITS;
  const target = trustedLocalTarget(url, source);
  validateRuntimePaths(paths, limits.paths);
  const policy = loadRenderPolicy(root);
  const artifact = readArtifact(root);
  if (!policy || artifact?.kind !== "server") throw new Error("Runtime SEO requires an explicit server render policy and successful built server artifact");
  validateBuiltArtifact(root, artifact, policy);
  const ctx = loadSiteContext({ root });
  const report = unassessedRuntimeReport(root, artifact, ctx);
  const files = observeSiteFiles(path.resolve(root, artifact.assets));
  const budget = { requests: 0, maxRequests: limits.requests, bytes: 0, deadline: Date.now() + RUNTIME_LIMITS.total_ms };
  const issues = [];
  const evaluations = [];
  const checks = [...metadataChecks, contentCheck, languageCheck, robotsCheck, ...structuredDataChecks];
  const eligiblePaths = paths.filter(pathname => renderPolicyAllowsSeo(policy, pathname));
  const total = eligiblePaths.length * (RUNTIME_AGENTS.length * (checks.filter(check => check.page).length + 1) + RUNTIME_AGENTS.filter(agent => agent.name === "link-preview").length) + RUNTIME_AGENTS.length * checks.filter(check => check.site).length;
  const progress = createCheckProgress({ root, phase: "runtime_checks", total });
  const record = (receipt, found = []) => { evaluations.push(receipt); progress.receipt(receipt, found.map(issue => ({ ...issue, source: "runtime", ...(receipt.agent ? { agent: receipt.agent } : {}) }))); };
  const responseCheck = { name: "runtime-response", rules: ["runtime.response.failed"] };
  const socialCheck = { name: "runtime-social", rules: ["runtime.social.incomplete"] };
  const pages = [];
  const samples = [];
  const checkedPages = new Map(RUNTIME_AGENTS.map(agent => [agent.name, []]));
  let excluded = 0;
  for (const pathname of paths) {
    if (!renderPolicyAllowsSeo(policy, pathname)) { excluded += 1; continue; }
    for (const agent of RUNTIME_AGENTS) {
      const evidence = { path: pathname, agent: agent.name, checked_at: new Date().toISOString() };
      signal?.throwIfAborted();
      try {
        const response = await boundedResponse(`${target}${pathname}`, agent, budget, signal);
        const { document } = parseHTML(response.html);
        const head = readHead(document);
        head.noindex ||= /\b(?:noindex|none)\b/i.test(response.robots || "");
        const page = { file: null, path: pathname, document, head, isEntry: isLanguageEntryPage(pathname, head, ctx), locale: localeFromPath(pathname, ctx), shouldIndex: ctx.indexable && !head.noindex };
        issues.push(...runChecks([page], ctx, {}, checks.map(check => ({ ...check, site: undefined })), { evaluations, source: "runtime", agent: agent.name, onCheck: (receipt, found) => progress.receipt(receipt, found.map(issue => ({ ...issue, source: "runtime", agent: agent.name }))) }).map(issue => ({ ...issue, source: "runtime", agent: agent.name })));
        checkedPages.get(agent.name).push(page);
        record(evaluation(responseCheck, { source: "runtime", scope: "page", page: pathname, agent: agent.name, status: "passed" }));
        // The language selector at "/" is never shared; the static open-graph check exempts it the same way.
        if (agent.name === "link-preview" && page.isEntry) record(evaluation(socialCheck, { source: "runtime", scope: "page", page: pathname, agent: agent.name, status: "not_applicable", reason: "language_entry_page" }));
        else if (agent.name === "link-preview") {
          const incomplete = !head.title || !head.description || !head.ogTitle || !head.ogDescription || ["title", "description", "card"].some(field => !document.querySelector(`meta[name="twitter:${field}"]`)?.getAttribute("content")?.trim());
          if (incomplete) issues.push(makeIssue("runtime.social.incomplete", { page: pathname, source: "runtime", agent: agent.name }));
          record(evaluation(socialCheck, { source: "runtime", scope: "page", page: pathname, agent: agent.name, status: incomplete ? "issues" : "passed", issueRuleIds: incomplete ? socialCheck.rules : [] }), incomplete ? [makeIssue("runtime.social.incomplete", { page: pathname })] : []);
        }
        if (agent.name === "document") pages.push({
          path: pathname,
          file: null,
          route_id: head.routeId,
          page_name: head.pageName,
          lang: head.lang,
          title: head.title,
          description: head.description,
          canonical: head.canonical,
          indexing: head.noindex ? "noindex" : "index",
          og_image: head.ogImage,
          og_title: head.ogTitle,
          og_description: head.ogDescription,
          og_site_name: head.ogSiteName,
          structured_data: head.jsonLd.length,
        });
        samples.push({ ...evidence, status: "checked", http_status: 200, body_bytes: response.bytes, body_sha256: response.sha256, x_robots_tag: response.robots, cache_control: response.cacheControl });
      } catch (error) {
        signal?.throwIfAborted();
        if (error.checkExecution) throw error;
        const reason = error.name === "TimeoutError" || error.name === "AbortError" ? "Request timed out within the bounded runtime budget" : error.message;
        issues.push(makeIssue("runtime.response.failed", { page: pathname, source: "runtime", agent: agent.name, evidence: reason }));
        samples.push({ ...evidence, status: "unassessed", reason });
        record(evaluation(responseCheck, { source: "runtime", scope: "page", page: pathname, agent: agent.name, status: "unassessed", reason: "runtime_response_unavailable", issueRuleIds: responseCheck.rules }), [makeIssue("runtime.response.failed", { page: pathname, evidence: reason })]);
        for (const check of checks.filter(check => check.page)) record(evaluation(check, { source: "runtime", scope: "page", page: pathname, agent: agent.name, status: "unassessed", reason: "runtime_response_unavailable" }));
        if (agent.name === "link-preview") record(evaluation(socialCheck, { source: "runtime", scope: "page", page: pathname, agent: agent.name, status: "unassessed", reason: "runtime_response_unavailable" }));
      }
    }
  }
  for (const [agent, agentPages] of checkedPages) {
    issues.push(...runChecks(agentPages, ctx, {}, checks.map(check => ({ ...check, page: undefined })), { evaluations, source: "runtime", agent, onCheck: (receipt, found) => progress.receipt(receipt, found.map(issue => ({ ...issue, source: "runtime", agent }))) }).map(issue => ({ ...issue, source: "runtime", agent })));
  }
  const publicRoutes = policy.routes.filter((route) => renderPolicyAllowsSeo(policy, route.path));
  const unassessed = publicRoutes.map((route) => ({
    path: route.path,
    rendering: artifact.routes.find((fact) => routeKey(fact.path) === routeKey(route.path))?.rendering ?? "unknown",
    reason: route.path.includes("[") ? "Dynamic parameter space is unknown; concrete URL samples do not establish complete coverage" : samples.filter((sample) => matchingRoutes({ routes: [route] }, sample.path).length && sample.status === "checked").length === RUNTIME_AGENTS.length ? null : "No complete document and link-preview sample",
  })).filter((route) => route.reason);
  report.coverage = {
    ...report.coverage, status: pages.length > 0 ? "partial" : "unknown",
    reason: "EXPLICIT_RUNTIME_SAMPLES_ONLY", requested_samples: paths.length, excluded_paths: excluded,
    checked_pages: pages.length, checked_responses: samples.filter((sample) => sample.status === "checked").length,
    requests: budget.requests, body_bytes: budget.bytes, limits, unassessed_routes: unassessed,
    unassessed_checks: ["complete dynamic URL discovery", "sitemap enumeration", "browser hydration", "AI Markdown twins", "production CDN behavior"],
  };
  report.coverage.known_routes = publicRoutes.length;
  report.coverage.sampled_urls = [...new Set(samples.map(sample => sample.path))];
  report.coverage.limitations = report.coverage.unassessed_checks;
  report.provenance = { ...report.provenance, checked_at: new Date().toISOString(), target, source, policy_sha256: createHash("sha256").update(readFileSync(path.join(root, "enter.render.json"))).digest("hex"), user_agents: RUNTIME_AGENTS };
  report.files = files;
  const unrun = CHECKS.filter(check => !checks.includes(check));
  report.checks = [...evaluations, ...unassessedBrowserChecks(pages.map(page => page.path)),
    ...unrun.flatMap(check => [
      ...(check.site ? [evaluation(check, { source: "runtime", scope: "site", status: "unassessed", reason: "requires_static_artifact_checks" })] : []),
      ...(check.page ? pages.map(page => evaluation(check, { source: "runtime", scope: "page", page: page.path, status: "unassessed", reason: "requires_static_artifact_checks" })) : []),
    ])];
  report.samples = samples;
  report.issues = sortIssues(issues);
  report.summary = summarize(issues);
  report.pages = pages.map((page) => ({ ...page, issue_count: issues.filter((issue) => issue.page === page.path).length }));
  return report;
}
