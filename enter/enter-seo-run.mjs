import path from "node:path";
import { realpathSync } from "node:fs";
import { isMain } from "./lib/cli.mjs";
import { readArtifact, validateBuiltArtifact } from "./lib/artifact.mjs";
import { loadRenderPolicy } from "./lib/render-policy.mjs";
import { renderPolicyAllowsSeo } from "./lib/render-policy-values.mjs";
import { checkArtifact } from "./lib/seo/report.mjs";
import { loadSiteContext } from "./lib/site-context.mjs";
import { serveDist } from "./lib/cdp.mjs";
import { containedPath, regularBytes, writeContainedFile } from "./lib/runtime-files.mjs";
import { parseStrictJson } from "./lib/strict-json.mjs";
import { requireCurrentReport } from "./lib/seo/audit.mjs";
import { artifactDigest, exactLoopbackUrl, verifiedLogicalOrigin } from "./lib/seo/audit-network.mjs";
import { ROUTE_REPORT_BYTES, runRouteAudits, runtimeAuditRoutes } from "./lib/seo/route-audits.mjs";
import { listPages } from "./lib/pages.mjs";
import { printReport } from "./seo-check.mjs";
import { cliCancellation } from "./lib/runtime-process.mjs";

export function auditRunOptions(argv) {
  const options = {};
  const values = ["project-root", "url", "report", "out", "output-dir", "timeout-ms", "commit"];
  for (let i = 0; i < argv.length; i++) {
    const match = /^--([a-z-]+)(?:=(.*))?$/.exec(argv[i]);
    if (!match || Object.hasOwn(options, match[1]) || ![...values, "progress", "json"].includes(match[1])) throw new Error("Usage: pnpm seo:audit [--project-root=<frozen>] [--report=<engineering.json>] [--out=reports/seo/report.json] [--output-dir=reports/seo/enter-seo] [--timeout-ms=180000] [--progress] [--json]");
    if (values.includes(match[1])) {
      const value = match[2] ?? argv[++i]; if (!value || value.startsWith("--")) throw new Error(`Missing --${match[1]} value`);
      options[match[1]] = value;
    } else { if (match[2] !== undefined) throw new Error("Flags do not take values"); options[match[1]] = true; }
  }
  if (options.commit && !/^[a-f0-9]{40}$/.test(options.commit)) throw new Error("--commit must be the exact 40-character frozen source revision");
  return options;
}

export async function runProjectAudit({ root = process.cwd(), reportFile, out = "reports/seo/report.json", outputDir = "reports/seo/enter-seo", url, commit, timeoutMs = 180000, onProgress, signal } = {}) {
  root = realpathSync(root);
  const relative = filename => path.relative(root, path.resolve(root, filename));
  const output = relative(out); containedPath(root, output, { missing: true });
  const policy = loadRenderPolicy(root), artifact = readArtifact(root);
  if (artifact) validateBuiltArtifact(root, artifact, policy);
  let report;
  if (reportFile) {
    report = parseStrictJson(regularBytes(containedPath(root, relative(reportFile)), ROUTE_REPORT_BYTES), "engineering report");
    requireCurrentReport(report);
  }
  const isRuntime = artifact?.kind === "server" || policy?.deployment === "server";
  let server;
  try {
    let digest, target, routes;
    if (isRuntime) {
      if (!policy || artifact?.kind !== "server") throw new Error("Runtime enter-seo audit requires a successful matching server artifact and render policy");
      url = exactLoopbackUrl(url).href;
      target = report?.provenance?.target;
      const parsed = new URL(url);
      if (report?.scope !== "runtime" || parsed.origin !== target || !report.samples?.some(sample => sample.agent === "document" && sample.status === "checked" && sample.http_status >= 200 && sample.http_status < 300 && (sample.path === parsed.pathname || sample.path === decodeURIComponent(parsed.pathname))) || !renderPolicyAllowsSeo(policy, parsed.pathname)) throw new Error("Runtime enter-seo audit requires an exact checked public document sample from the current built local workerd report");
      routes = runtimeAuditRoutes(report.samples.filter(sample => renderPolicyAllowsSeo(policy, sample.path)));
      digest = report.provenance.artifact_sha256;
      if (!/^[a-f0-9]{64}$/.test(digest || "")) throw new Error("Runtime audit requires the exact current artifact digest");
    } else {
      if (url) throw new Error("Static audit owns its frozen dist listener; omit --url. Runtime --url must be a checked public workerd sample");
      const dist = containedPath(root, artifact?.assets || "dist");
      digest = artifactDigest(dist);
      if (!report) report = checkArtifact(dist, loadSiteContext({ root }));
      if (report.scope !== "artifact") throw new Error("Static audit requires an artifact engineering report");
      const builtPaths = listPages(dist).map(page => page.path);
      const inventory = new Set(builtPaths);
      if (!Array.isArray(report.pages) || report.pages.length !== inventory.size || report.pages.some(page => !inventory.delete(page.path))) {
        throw new Error("Engineering page inventory does not match the frozen static build. Generate fresh checks.");
      }
      const eligible = builtPaths.filter(pathname => renderPolicyAllowsSeo(policy, pathname));
      if (!eligible.length) throw new Error("No built public page is available for the enter-seo URL audit");
      // Preserve the previous non-entry representative when it still measures successfully.
      routes = {
        paths: [...eligible.filter(pathname => pathname !== "/"), ...eligible.filter(pathname => pathname === "/")],
        failures: builtPaths.filter(pathname => !renderPolicyAllowsSeo(policy, pathname)).map(path => ({ path, reason: "Render policy excludes this page from SEO measurement" })),
      };
      server = await serveDist(dist);
      target = server.origin;
    }
    if (report.audit && report.audit.provenance.artifact_sha256 !== digest) throw new Error("The input report belongs to a different build. Generate fresh engineering checks.");
    const sourceCommit = commit || process.env.ENTER_SEO_COMMIT || report.source?.commit || null;
    if (sourceCommit !== null && !/^[a-f0-9]{40}$/.test(sourceCommit)) throw new Error("Audit source commit must be the exact frozen 40-character revision");
    if (commit && report.source?.commit && report.source.commit !== commit) throw new Error("Engineering report belongs to another frozen revision");
    const result = await runRouteAudits({ report, target, ...routes, root, logicalOrigin: verifiedLogicalOrigin(report.site), outputDir, timeoutMs, onProgress, signal,
      source: isRuntime ? "local-workerd" : "local-dist", sourceCommit, artifactSha256: digest });
    writeContainedFile(root, output, `${JSON.stringify(result)}\n`);
    return result;
  } finally { await server?.close(); }
}

if (isMain(import.meta.url)) {
  const cancellation = cliCancellation();
  try {
    const options = auditRunOptions(process.argv.slice(2));
    const report = await runProjectAudit({ root: options["project-root"], reportFile: options.report, out: options.out, outputDir: options["output-dir"], url: options.url, commit: options.commit,
      signal: cancellation.signal, timeoutMs: options["timeout-ms"] === undefined ? undefined : Number(options["timeout-ms"]), onProgress: options.progress ? event => console.error(JSON.stringify({ type: "enter_seo_audit_phase", ...event })) : undefined });
    if (options.json) console.log(JSON.stringify(report)); else printReport(report, { reportFile: options.out || "reports/seo/report.json" });
    // A persisted typed partial/failed report is a successful collection. The host decides retry/last-good handling.
  } catch (error) { console.error(JSON.stringify({ status: "failed", code: error.code || "AUDIT_SETUP_FAILED", message: error.message })); process.exitCode = 2; }
  finally { if (cancellation.signal.aborted) process.exitCode = 130; cancellation.close(); }
}
