// Runs the registered checks over the exported artifact and assembles the
// report (schema_version 1). The rules live in ./checks, metadata in
// ./catalogue.mjs.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { isLanguageEntryPage, listPages, markdownFileFor, parsePage, pathKey, readHead } from "../pages.mjs";
import { makeIssue, SEO_CHECKER_VERSION, sortIssues, summarize } from "./catalogue.mjs";
import { CHECKS } from "./checks/index.mjs";
import { localeFromPath } from "./dom.mjs";
import { auditScore, engineeringFindings } from "./audit.mjs";
import { BROWSER_CHECKS, evaluation, unassessedBrowserChecks } from "./evaluations.mjs";
import { observeSiteFiles } from "./site-files.mjs";
import { createCheckProgress } from "./progress.mjs";

function loadPages(distDir, ctx) {
  const markdown = new Map();
  const pages = listPages(distDir).map(({ file, path: pagePath }) => {
    const { document } = parsePage(distDir, file);
    const markdownFile = markdownFileFor(file);
    const markdownPath = path.join(distDir, markdownFile);
    if (existsSync(markdownPath)) markdown.set(markdownFile, readFileSync(markdownPath, "utf8"));
    const head = readHead(document);
    return {
      file,
      path: pagePath,
      document,
      head,
      isEntry: isLanguageEntryPage(pagePath, head, ctx),
      locale: localeFromPath(pagePath, ctx),
      shouldIndex: ctx.indexable && !head.noindex,
    };
  });
  return { pages, artifact: { distDir, markdown, noindexPaths: new Set(pages.filter(page => page.head.noindex).map(page => pathKey(page.path))) } };
}

/** Runs every check; page checks get `page`/`file` filled in, site checks set their own. */
export function runChecks(pages, ctx, artifact, checks = CHECKS, { evaluations = [], source = "static", agent, onCheck } = {}) {
  const issues = [];
  const record = (receipt, found = []) => { evaluations.push(receipt); onCheck?.(receipt, found); };
  const run = (check, scope, input, page = null) => {
    const applies = check.applies?.[scope];
    let applicability;
    try { applicability = typeof applies === "function" ? applies(input, ctx, artifact) : applies; }
    catch (error) {
      record(evaluation(check, { source, scope, page: page?.path ?? null, agent, status: "unassessed", reason: "check_execution_failed" }));
      const failure = error instanceof Error ? error : new Error("Check execution failed", { cause: error });
      failure.checkExecution = true; throw failure;
    }
    if (applicability !== true) {
      record(evaluation(check, { source, scope, page: page?.path ?? null, agent,
        status: typeof applicability === "string" ? "not_applicable" : "unassessed",
        reason: typeof applicability === "string" ? applicability : "applicability_not_declared" }));
      // Preserve legacy custom check callers, without turning no findings into a pass.
      if (applicability !== undefined) return;
    }
    const found = [];
    try {
      check[scope](input, ctx, artifact, (ruleId, extra) => found.push(makeIssue(ruleId, { ...(page ? { page: page.path, file: page.file } : {}), ...extra })));
    } catch (error) {
      record(evaluation(check, { source, scope, page: page?.path ?? null, agent, status: "unassessed", reason: "check_execution_failed" }));
      const failure = error instanceof Error ? error : new Error("Check execution failed", { cause: error });
      failure.checkExecution = true;
      throw failure;
    }
    issues.push(...found);
    if (applicability === true) record(evaluation(check, { source, scope, page: page?.path ?? null, agent, status: found.length ? "issues" : "passed", issueRuleIds: found.map(issue => issue.rule_id) }), found);
  };
  for (const check of checks) {
    if (check.page) for (const page of pages) run(check, "page", page, page);
    if (check.site) run(check, "site", pages);
  }
  return sortIssues(issues);
}

/**
 * Runs every check over dist/ and returns the artifact report.
 * @param {string} distDir
 * @param {ReturnType<import("../site-context.mjs").loadSiteContext>} ctx
 */
export function checkArtifact(distDir, ctx) {
  const { pages, artifact } = loadPages(distDir, ctx);
  const files = observeSiteFiles(distDir);
  const checks = [];
  const planned = CHECKS.reduce((count, check) => count + (check.page ? pages.length : 0) + (check.site ? 1 : 0), 0) + BROWSER_CHECKS.length * pages.filter(page => !page.isEntry).length;
  const progress = createCheckProgress({ root: ctx.root, phase: "build_and_checks", total: planned });
  const issues = runChecks(pages, ctx, artifact, CHECKS, { evaluations: checks, onCheck: progress.receipt });

  const report = {
    schema_version: 1,
    scope: "artifact",
    generated_at: new Date().toISOString(),
    generator: { name: "enter-seo-check", version: SEO_CHECKER_VERSION },
    source: { commit: ctx.sourceCommit ?? null },
    site: {
      origin: ctx.origin,
      origin_source: ctx.originSource,
      environment: ctx.environment,
      indexable: ctx.indexable,
      languages: ctx.languages,
    },
    coverage: { target_pages: pages.length, checked_pages: pages.length, coverage_complete: true },
    files,
    checks: [...checks, ...unassessedBrowserChecks(pages.map(page => page.path))],
    pages: pages.map((page) => ({
      path: page.path,
      file: page.file,
      route_id: page.head.routeId,
      page_name: page.head.pageName,
      lang: page.head.lang,
      title: page.head.title,
      description: page.head.description,
      canonical: page.head.canonical,
      indexing: page.head.noindex ? "noindex" : "index",
      og_image: page.head.ogImage,
      og_title: page.head.ogTitle,
      og_description: page.head.ogDescription,
      og_site_name: page.head.ogSiteName,
      structured_data: page.head.jsonLd.length,
      issue_count: issues.filter((item) => item.page === page.path).length,
    })),
    summary: summarize(issues),
    score: auditScore(null, "artifact", ctx),
    issues,
  };
  report.engineering = engineeringFindings(report);
  return report;
}

/**
 * Replaces the issues of one source (e.g. "browser") in a report and recomputes
 * summary, per-page issue counts and the score. Static issues have no source.
 */
export function mergeIssues(report, issues, source) {
  const kept = report.issues.filter((item) => item.source !== source);
  const merged = sortIssues([...kept, ...issues.map((item) => ({ ...item, source }))]);
  const updated = {
    ...report,
    issues: merged,
    summary: summarize(merged),
    pages: report.pages.map((page) => ({ ...page, issue_count: merged.filter((item) => item.page === page.path).length })),
    score: auditScore(report.audit, report.scope, report.site),
  };
  updated.engineering = engineeringFindings(updated);
  return updated;
}
