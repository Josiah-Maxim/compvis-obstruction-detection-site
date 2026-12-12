// Pure helpers for the browser checks: thresholds, vitals summary and the
// mapping from axe violations and runtime events to report issues.

import { makeIssue } from "./seo-rules.mjs";
import { BROWSER_CHECKS, evaluation } from "./seo/evaluations.mjs";

export const LAB_THRESHOLDS = { lcp_ms: 2500, cls: 0.1, tbt_ms: 300 };

/**
 * Lighthouse's mobile preset applied through DevTools: Slow 4G (562.5 ms
 * request latency, 1.47 Mbps down, 675 kbps up) and a 4x CPU slowdown, so
 * lab values are comparable with the Core Web Vitals thresholds.
 */
export const LAB_DEVICE = {
  width: 412,
  height: 823,
  scale: 2,
  cpuSlowdown: 4,
  network: { offline: false, latency: 562.5, downloadThroughput: (1474.56 * 1024) / 8, uploadThroughput: (675 * 1024) / 8 },
  label: "mobile 412x823, Slow 4G, 4x CPU slowdown",
};

/** Pages measured in the throttled lab run; accessibility and runtime checks still cover every page. */
export const LAB_PAGE_LIMIT = 3;

/** Rule ids emitted by the browser checks (the a11y.* ids come from axe-core). */
export const BROWSER_RULES = ["perf.lab.lcp", "perf.lab.cls", "perf.lab.long_tasks", "runtime.hydration_error", "runtime.js_error", "runtime.resource_failed"];

/**
 * Representative pages for the lab run: the fallback language home, then its
 * content pages (shallowest first), then the other language homes.
 */
export function selectLabPages(paths, languages, fallbackLanguage, limit = LAB_PAGE_LIMIT) {
  const home = (language) => `/${language}/`;
  const depth = (value) => value.split("/").filter(Boolean).length;
  const fallbackPages = paths
    .filter((value) => value !== home(fallbackLanguage) && value.startsWith(home(fallbackLanguage)))
    .sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
  const ordered = [home(fallbackLanguage), ...fallbackPages, ...languages.filter((language) => language !== fallbackLanguage).map(home), ...paths];
  return [...new Set(ordered)].filter((value) => paths.includes(value)).slice(0, limit);
}

/** Script installed before any page script; collects LCP, CLS (session windows) and long tasks. */
export const OBSERVER_SCRIPT = `(() => {
  const state = (window.__enterLab = { lcp: 0, cls: 0, long: [], supported: [] });
  let windowValue = 0;
  let windowEntries = [];
  const observe = (type, handle) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(handle)).observe({ type, buffered: true });
    } catch (_) {}
  };
  observe("largest-contentful-paint", (entry) => { state.lcp = entry.startTime; });
  observe("layout-shift", (entry) => {
    if (entry.hadRecentInput) return;
    const first = windowEntries[0];
    const last = windowEntries[windowEntries.length - 1];
    if (windowEntries.length && entry.startTime - last.startTime < 1000 && entry.startTime - first.startTime < 5000) {
      windowValue += entry.value;
      windowEntries.push(entry);
    } else {
      windowValue = entry.value;
      windowEntries = [entry];
    }
    if (windowValue > state.cls) state.cls = windowValue;
  });
  observe("longtask", (entry) => { state.long.push(entry.duration); });
})();`;

/** Lighthouse-style total blocking time: the part of every long task beyond 50 ms. */
export function blockingTime(durations) {
  return durations.reduce((sum, duration) => sum + Math.max(0, duration - 50), 0);
}

export function summarizeVitals(raw) {
  const long = raw.long || [];
  return {
    lcp_ms: raw.lcp ? Math.round(raw.lcp) : null,
    cls: Math.round((raw.cls || 0) * 1000) / 1000,
    tbt_ms: Math.round(blockingTime(long)),
    long_tasks: long.length,
  };
}

const IMPACT_LEVEL = { critical: "warning", serious: "warning", moderate: "info", minor: "info" };

/** axe violations -> report issues. Accessibility findings never block publishing. */
export function axeIssues(violations, page) {
  return violations.map((violation) => ({
    rule_id: `a11y.${violation.id}`,
    level: IMPACT_LEVEL[violation.impact] || "info",
    category: "quality",
    owner: "project_code",
    message: violation.help,
    page,
    evidence: `${violation.nodes} element(s)${violation.target ? `: ${violation.target}` : ""}`,
    help_url: violation.url,
  }));
}

export function labIssues(vitals, page) {
  const issues = [];
  if (vitals.lcp_ms !== null && vitals.lcp_ms > LAB_THRESHOLDS.lcp_ms) issues.push(makeIssue("perf.lab.lcp", { page, evidence: `${vitals.lcp_ms} ms` }));
  if (vitals.cls > LAB_THRESHOLDS.cls) issues.push(makeIssue("perf.lab.cls", { page, evidence: String(vitals.cls) }));
  if (vitals.tbt_ms > LAB_THRESHOLDS.tbt_ms) issues.push(makeIssue("perf.lab.long_tasks", { page, evidence: `${vitals.tbt_ms} ms over ${vitals.long_tasks} task(s)` }));
  return issues;
}

const HYDRATION = /hydrat|did not match|text content does not match|Minified React error #(418|423|425)/i;

/**
 * Runtime events -> issues. `events` holds uncaught exceptions, console errors
 * and failed same-origin requests collected while the page loaded.
 */
export function runtimeIssues(events, page) {
  const issues = [];
  const seen = new Set();
  const add = (ruleId, evidence) => {
    const key = `${ruleId}|${evidence}`;
    if (seen.has(key)) return;
    seen.add(key);
    issues.push(makeIssue(ruleId, { page, evidence: String(evidence).slice(0, 200) }));
  };
  for (const event of events) {
    if (event.kind === "exception" || event.kind === "console") {
      if (HYDRATION.test(event.text)) add("runtime.hydration_error", event.text);
      else if (event.kind === "exception") add("runtime.js_error", event.text);
    } else if (event.kind === "request_failed") {
      add("runtime.resource_failed", `${event.status} ${event.url}`);
    }
  }
  return issues;
}

/** Map only completed browser invocations; an unavailable observer is not a pass. */
export function browserAssessment(page, { vitals, accessibility, observed, events }, measure) {
  const axe = axeIssues(accessibility.violations, page), runtime = runtimeIssues(events, page), lab = vitals ? labIssues(vitals, page) : [];
  const assessment = (check, findings, status, reason) => evaluation(check, { source: "browser", scope: "page", page, status: findings.length ? "issues" : status, reason, issueRuleIds: findings.map(issue => issue.rule_id) });
  const measuredAll = vitals && vitals.lcp_ms !== null && ["largest-contentful-paint", "layout-shift", "longtask"].every(type => observed.includes(type));
  return {
    issues: [...lab, ...axe, ...runtime],
    checks: [
      assessment({ ...BROWSER_CHECKS[0], rules: accessibility.rules }, axe, accessibility.incomplete ? "unassessed" : "passed", accessibility.incomplete ? "axe_incomplete_results" : undefined),
      assessment(BROWSER_CHECKS[1], runtime, "passed"),
      assessment(BROWSER_CHECKS[2], lab, measuredAll ? "passed" : "unassessed", measuredAll ? undefined : measure ? "lab_observation_incomplete" : "not_selected_for_lab"),
    ],
  };
}
