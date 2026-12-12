// Browser checks over the exported site in dist/ (run a build first):
// accessibility (axe-core), hydration and runtime errors on every page, and
// lab measurements (LCP, CLS, blocking time) on up to LAB_PAGE_LIMIT
// representative pages under Lighthouse's mobile throttling, in headless Chrome.
//   pnpm check:browser                   summary, merged into reports/seo/report.json
//   pnpm check:browser --report=<file>   merge into <file> instead
//   pnpm check:browser --json            full report on stdout
//   pnpm check:browser --strict          exit 1 when blockers or errors exist
//   pnpm check:browser --pages=/en/,/en/about/   pages to check (all are measured)
// Needs Node 22+ and a Chrome/Chromium (CHROME_PATH, PATH or Playwright's cache).
// Page code can reach only the served dist/ (GET/HEAD through an owned loopback proxy).
// Lab values come from one throttled run; CrUX field data is the real signal.

import { artifactDigest } from "./lib/seo/audit-network.mjs";
import { requireCurrentReport } from "./lib/seo/audit.mjs";
import { isMain } from "./lib/cli.mjs";
import { readArtifact } from "./lib/artifact.mjs";
import { loadRenderPolicy } from "./lib/render-policy.mjs";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { browserAssessment, LAB_DEVICE, OBSERVER_SCRIPT, selectLabPages, summarizeVitals } from "./lib/browser-metrics.mjs";
import { Cdp, findChrome, launchConfinedChrome, serveDist } from "./lib/cdp.mjs";
import { isLanguageEntryPage, listPages, parsePage, readHead } from "./lib/pages.mjs";
import { mergeIssues } from "./lib/seo-rules.mjs";
import { loadSiteContext } from "./lib/site-context.mjs";
import { parseArgs, printReport } from "./seo-check.mjs";
import { createCheckProgress } from "./lib/seo/progress.mjs";
import { BROWSER_CHECKS } from "./lib/seo/evaluations.mjs";

const LOAD_TIMEOUT_MS = 20000;
const SETTLE_MS = 2500;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const AXE_RUN = `axe.run(document, { resultTypes: ["violations", "passes", "incomplete", "inapplicable"], runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] } })
  .then((result) => JSON.stringify({ rules: [...new Set(["violations", "passes", "incomplete", "inapplicable"].flatMap(key => result[key].map(rule => "a11y." + rule.id)))], incomplete: result.incomplete.length, violations: result.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, url: v.helpUrl, nodes: v.nodes.length, target: v.nodes[0] ? v.nodes[0].target.join(" ") : "" })) }))`;

async function evaluate(cdp, sessionId, expression, awaitPromise = false) {
  const { result, exceptionDetails } = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise }, sessionId);
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
  return result.value;
}

async function throttle(cdp, sessionId, enabled) {
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: enabled ? LAB_DEVICE.cpuSlowdown : 1 }, sessionId);
  await cdp.send(
    "Network.emulateNetworkConditions",
    enabled ? LAB_DEVICE.network : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 },
    sessionId,
  );
}

/** Loads one page; `measure` applies lab throttling for the load and returns its vitals. */
async function checkPage(cdp, url, origin, axeSource, { measure }) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const events = [];
  const failed = new Map();
  const stop = cdp.on((message) => {
    if (message.sessionId !== sessionId) return;
    const params = message.params;
    if (message.method === "Runtime.exceptionThrown") events.push({ kind: "exception", text: params.exceptionDetails.exception?.description || params.exceptionDetails.text });
    if (message.method === "Runtime.consoleAPICalled" && params.type === "error") events.push({ kind: "console", text: params.args.map((arg) => arg.value ?? arg.description ?? "").join(" ") });
    if (message.method === "Network.responseReceived" && params.response.status >= 400 && params.response.url.startsWith(origin)) {
      events.push({ kind: "request_failed", status: params.response.status, url: params.response.url.slice(origin.length) });
    }
    if (message.method === "Network.requestWillBeSent") failed.set(params.requestId, params.request.url);
  });
  try {
    for (const method of ["Page.enable", "Runtime.enable", "Network.enable"]) await cdp.send(method, {}, sessionId);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: LAB_DEVICE.width, height: LAB_DEVICE.height, deviceScaleFactor: LAB_DEVICE.scale, mobile: true }, sessionId);
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVER_SCRIPT }, sessionId);
    if (measure) await throttle(cdp, sessionId, true);
    const loaded = new Promise((resolve) => {
      const off = cdp.on((message) => {
        if (message.sessionId === sessionId && message.method === "Page.loadEventFired") {
          off();
          resolve();
        }
      });
    });
    await cdp.send("Page.navigate", { url }, sessionId);
    await Promise.race([loaded, sleep(LOAD_TIMEOUT_MS).then(() => { throw new Error("Browser page load timed out"); })]);
    await sleep(SETTLE_MS);

    const vitals = measure ? summarizeVitals(JSON.parse(await evaluate(cdp, sessionId, "JSON.stringify(window.__enterLab || {})"))) : null;
    if (measure) await throttle(cdp, sessionId, false);
    await evaluate(cdp, sessionId, axeSource);
    const accessibility = JSON.parse(await evaluate(cdp, sessionId, AXE_RUN, true));
    const observed = measure ? await evaluate(cdp, sessionId, "window.__enterLab?.supported || []") : [];
    return { vitals, accessibility, observed, events };
  } finally {
    stop();
    await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
  }
}

export function selectBrowserPaths(distDir, only, ctx) {
  const paths = only?.length ? only : listPages(distDir).map(page => page.path);
  if (!paths.includes("/")) return paths;
  const head = readHead(parsePage(distDir, "index.html").document);
  return isLanguageEntryPage("/", head, ctx) ? paths.filter(pathname => pathname !== "/") : paths;
}

export async function runBrowserChecks({ root = process.cwd(), pages: only, reportFile = path.join(root, "reports", "seo", "report.json") } = {}) {
  if (loadRenderPolicy(root)?.deployment === "server" || readArtifact(root)?.kind === "server") throw Object.assign(new Error("Static browser checks cannot assess a server artifact. Run pnpm seo:runtime against the built local Worker; browser hydration coverage remains unassessed."), { exitCode: 2 });
  const distDir = path.join(root, "dist");
  if (!existsSync(path.join(distDir, "index.html"))) throw Object.assign(new Error("dist/ not found — run `pnpm build` first"), { exitCode: 2 });
  if (!existsSync(reportFile)) throw Object.assign(new Error(`${path.relative(root, reportFile)} not found — a build or \`pnpm seo:check --out\` writes it`), { exitCode: 2 });
  if (typeof WebSocket === "undefined") throw Object.assign(new Error("Node 22+ is required (global WebSocket)"), { exitCode: 3 });
  const chrome = findChrome();
  if (!chrome) throw Object.assign(new Error("Chrome/Chromium not found — set CHROME_PATH"), { exitCode: 3 });

  const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
  const ctx = loadSiteContext({ root });
  const targets = selectBrowserPaths(distDir, only, ctx);
  const measured = new Set(only?.length ? targets : selectLabPages(targets, ctx.languages, ctx.fallbackLanguage));
  const base = JSON.parse(readFileSync(reportFile, "utf8"));
  requireCurrentReport(base);
  if (base.audit && base.audit.provenance.artifact_sha256 !== artifactDigest(distDir)) throw new Error("The input report belongs to a different build. Generate fresh engineering checks.");
  const progress = createCheckProgress({ root, phase: "build_and_checks", total: (base.checks || []).filter(check => check.source !== "browser").length + BROWSER_CHECKS.length * targets.length, resume: true });
  const server = await serveDist(distDir);
  let browser;
  let cdp;
  try {
    // Project code runs in this browser: it may reach only the served build, through an owned proxy.
    browser = await launchConfinedChrome(chrome, server.origin, { limits: { requests: 2048 * targets.length, bytes: 64 * 1024 * 1024 * targets.length } });
    cdp = await Cdp.connect(browser.endpoint);
    const results = [];
    const issues = [];
    const checks = [];
    for (const pagePath of targets) {
      const measure = measured.has(pagePath);
      const { vitals, accessibility, observed, events } = await checkPage(cdp, `${server.origin}${pagePath}`, server.origin, axeSource, { measure });
      const assessment = browserAssessment(pagePath, { vitals, accessibility, observed, events }, measure);
      issues.push(...assessment.issues);
      checks.push(...assessment.checks);
      for (const check of assessment.checks) progress.receipt(check, assessment.issues.filter(issue => check.issue_rule_ids.includes(issue.rule_id)).map(issue => ({ ...issue, source: "browser" })));
      if (vitals) results.push({ path: pagePath, ...vitals, a11y_violations: accessibility.violations.length });
    }
    const report = {
      ...mergeIssues(base, issues, "browser"),
      checks: [...(base.checks || []).filter(check => check.source !== "browser" || !targets.includes(check.page)), ...checks],
      lab: { generated_at: new Date().toISOString(), device: LAB_DEVICE.label, engine: "headless Chrome (CDP) + axe-core", pages: results },
    };
    report.engineering = { ...report.engineering, checks: report.checks };
    mkdirSync(path.dirname(reportFile), { recursive: true });
    writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
    return { report, reportFile };
  } finally {
    try {
      cdp?.close();
    } finally {
      try { await browser?.close(); }
      finally { await server.close(); }
    }
  }
}

if (isMain(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  try {
    const { report, reportFile } = await runBrowserChecks({
      pages: typeof options.pages === "string" ? options.pages.split(",").filter(Boolean) : undefined,
      reportFile: typeof options.report === "string" ? path.resolve(options.report) : undefined,
    });
    if (options.json) console.log(JSON.stringify(report, null, 2));
    else {
      printReport(report, { reportFile });
      for (const page of report.lab.pages) {
        console.log(`  lab ${page.path}: LCP ${page.lcp_ms ?? "n/a"} ms · CLS ${page.cls} · blocking ${page.tbt_ms} ms · a11y ${page.a11y_violations}`);
      }
      console.log(`  (${report.lab.device})`);
    }
    if (options.strict && (report.summary.blocker > 0 || report.summary.error > 0)) process.exit(1);
  } catch (error) {
    console.error(`enter browser-check: ${error.message}`);
    process.exit(error.exitCode || 1);
  }
}
