// SEO check over the exported site in dist/ (run a build first).
//   pnpm seo:check                 human-readable summary
//   pnpm seo:check --json          full report on stdout
//   pnpm seo:check --out=<file>    also write the full report to <file>
//   pnpm seo:check --strict        exit 1 when blockers or errors exist
//   pnpm seo:check --rules=a,b     exit 1 while any of these rule ids is reported
// `pnpm seo:verify` builds in production mode first so the production-only
// rules (canonical, hreflang, sitemap, social image) run too; use it to
// confirm a fix. The same rule ids are referenced by the Agent skills.

import { requireCurrentReport } from "./lib/seo/audit.mjs";
import { isMain } from "./lib/cli.mjs";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkArtifact } from "./lib/seo-rules.mjs";
import { loadSiteContext } from "./lib/site-context.mjs";
import { readArtifact, validateBuiltArtifact } from "./lib/artifact.mjs";
import { loadRenderPolicy } from "./lib/render-policy.mjs";
import { unassessedRuntimeReport } from "./lib/runtime-report.mjs";

export function printReport(report, { reportFile } = {}) {
  requireCurrentReport(report);
  const { score, summary, site } = report;
  console.log(
    `enter-seo ${score.total === null ? "unassessed" : `${score.total}/100`} · ${site.environment} · origin ${site.origin ?? "unknown"} · ` +
      `${report.coverage.checked_pages} page(s) · blocker ${summary.blocker}, error ${summary.error}, warning ${summary.warning}, info ${summary.info}`,
  );
  for (const item of report.issues.filter((entry) => entry.level !== "info").slice(0, 25)) {
    console.log(`  [${item.level}] ${item.rule_id}${item.page ? ` ${item.page}` : ""}: ${item.message}${item.evidence ? ` (${item.evidence})` : ""}`);
  }
  const audits = report.route_audits || (report.audit ? [report.audit] : []);
  for (const audit of audits) {
    console.log(`  ${audit.method} · ${audit.url} · ${audit.status}`);
    for (const dimension of audit.dimensions) console.log(`    ${dimension.title}: ${dimension.score}/100`);
    for (const engine of Object.values(audit.engines || {})) if (engine.code) console.log(`    ${engine.code}: ${engine.message}`);
  }
  for (const failure of report.route_audit_failures || []) console.log(`  ${failure.path} · unassessed · ${failure.reason}`);
  if (report.scope === "runtime") console.log("  URL samples do not establish a site-wide score.");
  else if (!report.audit) console.log("  Run pnpm seo:audit to measure this build with Lighthouse and SEOmator.");
  if (reportFile) console.log(`  full report: ${path.relative(process.cwd(), reportFile)}`);
}

/** Parses `--name=value` options; bare `--flag` maps to true. */
export function parseArgs(argv) {
  const options = {};
  for (const arg of argv) {
    if (!arg.startsWith("--")) continue;
    const [name, ...rest] = arg.slice(2).split("=");
    options[name] = rest.length ? rest.join("=") : true;
  }
  return options;
}

/** Rule ids from `--rules` that are still reported. */
export function remainingRules(report, rules) {
  const wanted = new Set(String(rules || "").split(",").map((rule) => rule.trim()).filter(Boolean));
  return [...new Set(report.issues.map((item) => item.rule_id).filter((id) => wanted.has(id)))];
}

export function writeReportFile(file, report) {
  mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
}

if (isMain(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  const root = process.cwd();
  let report;
  try {
    const policy = loadRenderPolicy(root);
    const artifact = readArtifact(root);
    if (artifact) validateBuiltArtifact(root, artifact, policy);
    if (artifact?.kind === "server" || policy?.deployment === "server") {
      if (!artifact || artifact.kind !== "server") throw new Error("Server policy has no matching successful server build; run pnpm build first");
      report = unassessedRuntimeReport(root, artifact, loadSiteContext({ root }));
      writeReportFile(path.join(root, "reports/seo/report.json"), report);
    } else {
      const distDir = path.join(root, artifact?.assets || "dist");
      if (!existsSync(path.join(distDir, "index.html"))) throw new Error("dist/ not found — run pnpm build, pnpm build:prod or pnpm seo:verify first");
      report = checkArtifact(distDir, loadSiteContext({ root }));
    }
  } catch (error) {
    console.error(`enter-seo: ${error.message}`);
    process.exit(2);
  }
  if (typeof options.out === "string") writeReportFile(options.out, report);
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else printReport(report);
  let failed = false;
  if ((options.strict || options.rules) && report.scope === "runtime" && !report.coverage.checked_pages) failed = true;
  if (options.strict && (report.summary.blocker > 0 || report.summary.error > 0)) failed = true;
  if (options.rules) {
    const remaining = remainingRules(report, options.rules);
    if (remaining.length) {
      if (!options.json) console.log(`  still reported: ${remaining.join(", ")}`);
      failed = true;
    } else if (!options.json) {
      console.log(`  fixed: ${options.rules}`);
    }
  }
  if (failed) process.exit(1);
}
