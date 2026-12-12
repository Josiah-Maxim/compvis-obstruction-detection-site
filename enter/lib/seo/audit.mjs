import { isDeepStrictEqual } from "node:util";
import { canonicalLogicalOrigin, exactLoopbackUrl } from "./audit-network.mjs";

// Port of Concat's seomator_common/aggregate/merge/filter pipeline at the pinned reference.
export const CONCAT_REFERENCE_COMMIT = "8bf9a6584156bb8ed6906690d0c9d34e4bc45fbc";
export const AUDIT_SCHEMA_VERSION = 2;
export const AUDIT_ENGINE = "enter-seo";
export const AUDIT_METHOD = "enter-seo-lighthouse-seomator-v1";
export const DIMENSION_ORDER = ["seo", "performance", "best-practices", "accessibility"];
export const DIMENSION_TITLES = { seo: "SEO", performance: "Performance", "best-practices": "Best Practices", accessibility: "Accessibility" };
export const MERGE_GROUPS = { seo: ["core", "content", "schema", "links"], performance: ["perf", "images", "js"], best_practices: ["security", "technical", "redirect", "htmlval"], accessibility: ["a11y", "mobile"] };
export const SEOMATOR_CATEGORIES = [...new Set(Object.values(MERGE_GROUPS).flat())].join(",");
export const CONCAT_FORMULA = "(pass - error) / (pass + error + warning)";
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
// Python's isinstance(value, (int, float)) includes bool.
const numeric = value => typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
const text = value => value == null ? "" : String(value);
const rank = item => item.status === "fail" ? 0 : item.status === "warn" ? 1 : 2;
const issueOrder = (a, b) => rank(a) - rank(b) || (numeric(a.score) ? Number(a.score) : 101) - (numeric(b.score) ? Number(b.score) : 101);
const codepointOrder = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function pythonRound4(value) {
  const bytes = new DataView(new ArrayBuffer(8)); bytes.setFloat64(0, Math.abs(value));
  const bits = bytes.getBigUint64(0), exponent = Number((bits >> 52n) & 2047n);
  const significand = (bits & ((1n << 52n) - 1n)) + (exponent ? 1n << 52n : 0n);
  const shift = (exponent || 1) - 1023 - 52;
  const numerator = significand * 10000n * (shift > 0 ? 1n << BigInt(shift) : 1n);
  const denominator = shift < 0 ? 1n << BigInt(-shift) : 1n;
  let rounded = numerator / denominator; const remainder = numerator % denominator;
  if (remainder * 2n > denominator || (remainder * 2n === denominator && rounded % 2n === 1n)) rounded++;
  return Math.sign(value) * Number(rounded) / 10000;
}

export function scoreFromRuleCounts(pass, warning, error) {
  const total = pass + warning + error;
  return total === 0 ? null : (pass - error) / total;
}

export function collectBucketStats(data, categoryIds, group) {
  const result = { pass: 0, warning: 0, error: 0, passes: [], warnings: [], errors: [], score: null, categories_used: [], categories_missing: [] };
  for (const category of data.categoryResults || []) {
    if (!object(category) || !categoryIds.includes(text(category.categoryId || ""))) continue;
    const categoryId = text(category.categoryId); result.categories_used.push(categoryId);
    for (const item of category.results || []) {
      if (!object(item) || !["pass", "warn", "fail"].includes(item.status)) continue;
      const status = item.status, id = text(item.ruleId || "unknown-rule"), message = text(item.message || "").trim();
      const score = numeric(item.score) ? Number(item.score) : null;
      const impact = status === "fail" ? "high" : status === "warn" ? "medium" : score !== null && score < 50 ? "high" : score !== null && score < 80 ? "medium" : "low";
      const record = { id, title: id, category: group, seomator_category: categoryId, status, score, impact,
        recommendation: message ? [...message].slice(0, 220).join("") : `Review SEOmator rule \`${id}\` and fix the underlying page issue.` };
      const key = status === "pass" ? "pass" : status === "warn" ? "warning" : "error";
      result[key]++; result[status === "pass" ? "passes" : status === "warn" ? "warnings" : "errors"].push(record);
    }
  }
  result.warnings.sort(issueOrder); result.errors.sort(issueOrder);
  result.passes.sort((a, b) => codepointOrder(a.id, b.id));
  result.categories_missing = categoryIds.filter(id => !result.categories_used.includes(id));
  const raw = scoreFromRuleCounts(result.pass, result.warning, result.error);
  result.score = raw === null ? null : pythonRound4(raw);
  return result;
}

export function aggregateSeomator(data, { sourceReport = "tmp.json", exitCode = null, issueLimit = 12 } = {}) {
  if (!object(data) || data.error === true) throw new Error("Invalid SEOmator report");
  const scores = {}, counts = {}, details = {}, buckets = {}, categoryScores = {};
  for (const category of data.categoryResults || []) if (object(category) && category.categoryId && numeric(category.score)) categoryScores[text(category.categoryId)] = Number(category.score);
  for (const [group, ids] of Object.entries(MERGE_GROUPS)) {
    const stats = collectBucketStats(data, ids, group);
    scores[group] = stats.score;
    counts[group] = { pass: stats.pass, warning: stats.warning, error: stats.error };
    details[group] = { score: stats.score, ...counts[group], formula: CONCAT_FORMULA, categories_used: stats.categories_used, categories_missing: stats.categories_missing };
    buckets[group] = { ...counts[group], passes: stats.passes, warnings: stats.warnings, errors: stats.errors };
  }
  return { url: data.url ?? null, overall_score: numeric(data.overallScore) ? data.overallScore : null,
    scores, counts_by_group: counts, scores_detail: details, seomator_scores: categoryScores, issues_by_group: buckets,
    top_issues: Object.values(buckets).flatMap(bucket => [...bucket.errors, ...bucket.warnings]).sort(issueOrder).slice(0, issueLimit),
    crawled_pages: data.crawledPages ?? null, timestamp: data.timestamp ?? null, seomator_exit_code: exitCode, source_report: sourceReport };
}

export function sanitizeAuditId(value) { return text(value).trim().replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "seomator-rule"; }
export function lighthouseAuditFromSeomatorIssue(issue) {
  const score = issue.status === "pass" ? 1 : numeric(issue.score) ? Math.max(0, Math.min(1, Number(issue.score) / 100)) : issue.status === "warn" ? 0.5 : 0;
  return { title: text(issue.title || issue.id || "SEOmator rule"), description: text(issue.recommendation || issue.message || ""), score, scoreDisplayMode: score === 0 || score === 1 ? "binary" : "numeric" };
}

export function mergeSeomatorIntoPc(pc, final, { issueLimit = 40, passLimit = 50 } = {}) {
  if (!object(pc?.categories) || !object(pc?.audits)) throw new Error("Invalid Lighthouse report");
  const merged = structuredClone(pc), group = final.issues_by_group?.seo || {}, existing = merged.categories.seo || {};
  const category = { ...existing, title: text(existing.title || "").trim() || "SEO" };
  if (numeric(final.scores?.seo)) category.score = Number(final.scores.seo);
  const issues = [...(Array.isArray(group.errors) ? group.errors.filter(object) : []), ...(Array.isArray(group.warnings) ? group.warnings.filter(object) : [])].slice(0, issueLimit);
  const passes = Array.isArray(group.passes) && passLimit > 0 ? group.passes.filter(object).slice(0, passLimit) : [];
  category.auditRefs = [...issues, ...passes].map(issue => {
    const id = sanitizeAuditId(issue.id || "seomator-rule");
    merged.audits[id] = lighthouseAuditFromSeomatorIssue(issue);
    return { id, weight: 1, group: text(issue.seomator_category || "seo") };
  });
  merged.categories.seo = category;
  return merged;
}

export function normalizeAuditScore(score) { return numeric(score) ? Math.floor(Math.max(0, Math.min(1, Number(score))) * 100 + 0.5) : 0; }
export function auditStatus(score) { return score >= 90 ? "passed" : score >= 60 ? "warning" : "issue"; }
export function buildAuditDimensions(pc) {
  if (!object(pc?.categories) || !object(pc?.audits)) throw new Error("Invalid Lighthouse report");
  return DIMENSION_ORDER.filter(id => object(pc.categories[id])).map(id => {
    const category = pc.categories[id];
    const refs = Array.isArray(category.auditRefs) ? category.auditRefs : [];
    const issues = refs.flatMap(ref => {
      if (!object(ref) || typeof ref.id !== "string" || !ref.id) return [];
      const audit = pc.audits[ref.id];
      if (!object(audit) || typeof audit.title !== "string" || !audit.title.trim() || audit.score == null || ["notApplicable", "manual", "informative"].includes(audit.scoreDisplayMode)) return [];
      const score = normalizeAuditScore(audit.score);
      return [{ id: ref.id, title: audit.title.trim(), status: auditStatus(score), score,
        ...(typeof audit.description === "string" && audit.description.trim() ? { description: audit.description.trim() } : {}) }];
    });
    return { id, title: typeof category.title === "string" && category.title.trim() ? category.title.trim() : DIMENSION_TITLES[id], score: normalizeAuditScore(category.score), issues };
  });
}

export function buildClearAggregation(pc) {
  const clear = { schema_version: 1, dimensions: buildAuditDimensions(pc) };
  const url = [pc.finalDisplayedUrl, pc.finalUrl, pc.requestedUrl].find(value => typeof value === "string" && value.trim());
  if (url) clear.url = url.trim();
  const screenshotData = audit => audit?.details?.data || [...(Array.isArray(audit?.details?.items) ? audit.details.items : [])].reverse().find(item => typeof item?.data === "string" && item.data)?.data || "";
  const screenshot = screenshotData(pc.audits?.["final-screenshot"]) || screenshotData(pc.audits?.["screenshot-thumbnails"]) || pc.fullPageScreenshot?.screenshot?.data;
  if (typeof screenshot === "string" && screenshot) clear.screenshot_base64 = screenshot;
  return clear;
}

function requireCurrentAudit(audit) {
  if (audit?.schema_version !== AUDIT_SCHEMA_VERSION || audit.engine !== AUDIT_ENGINE || audit.method !== AUDIT_METHOD ||
      audit.scope !== "url" || audit.device !== "desktop" || !Array.isArray(audit.dimensions)) {
    throw new Error("Unsupported enter-seo audit. Run pnpm seo:audit to generate a new report.");
  }
  const p = audit.provenance;
  const logical = p?.logical_origin;
  if (!p || !Object.hasOwn(p, "logical_origin") || p.transport !== "exact-loopback" ||
      p.public_tls !== "unassessed" || p.public_cdn !== "unassessed" ||
      p.network_mapping !== (logical === null ? "exact-loopback-v1" : "verified-origin-to-owned-loopback-v1") ||
      p.logical_origin_source !== (logical === null ? "unassessed" : "host-site-origin")) {
    throw new Error("Incomplete enter-seo audit provenance. Run pnpm seo:audit to generate a new report.");
  }
  const target = new URL(audit.url);
  const transport = exactLoopbackUrl(p.transport_origin + target.pathname);
  const origin = logical === null ? transport.origin : canonicalLogicalOrigin(logical);
  if (transport.origin !== p.transport_origin || audit.url !== origin + transport.pathname ||
      audit.coverage?.sampled_urls?.length !== 1 || audit.coverage.sampled_urls[0] !== audit.url ||
      (logical === null && audit.dimensions.some(dimension => dimension.id === "seo"))) {
    throw new Error("The enter-seo audit does not match its recorded URL and origin.");
  }
}

export function auditScore(audit, scope = "artifact", { environment } = {}) {
  if (audit != null) requireCurrentAudit(audit);
  const categories = Object.fromEntries(DIMENSION_ORDER.map(id => {
    const dimension = audit?.dimensions?.find(item => item.id === id);
    return [id, { weight: 100, score: dimension?.score ?? null, evaluated: Boolean(dimension) }];
  }));
  const total = scope === "runtime" ? null : categories.seo.score;
  return { total, raw: total, partial: true, environment, method: AUDIT_METHOD, categories };
}

export function requireCurrentReport(report) {
  if (report?.schema_version !== 1 || !["artifact", "runtime"].includes(report.scope) ||
      (Object.hasOwn(report, "audit") && !report.audit)) throw new Error("Unsupported enter-seo report. Generate fresh checks for this build.");
  if (Object.hasOwn(report, "route_audits") || Object.hasOwn(report, "route_audit_failures")) {
    const paths = new Set();
    if (!Array.isArray(report.route_audits) || !Array.isArray(report.route_audit_failures)) throw new Error("Invalid enter-seo route inventory");
    for (const audit of report.route_audits) {
      requireCurrentAudit(audit);
      const pathname = new URL(audit.url).pathname;
      if (paths.has(pathname)) throw new Error("Duplicate enter-seo route outcome");
      paths.add(pathname);
    }
    for (const failure of report.route_audit_failures) {
      if (typeof failure?.path !== "string" || !failure.path.startsWith("/") || !failure.reason || paths.has(failure.path)) throw new Error("Invalid enter-seo route failure");
      paths.add(failure.path);
    }
    if (report.route_audits.length ? !report.route_audits.some(audit => isDeepStrictEqual(audit, report.audit)) : report.audit != null) throw new Error("Representative enter-seo audit must belong to its route inventory");
  }
  const expected = auditScore(report.audit, report.scope, report.site);
  if (report.score?.method !== AUDIT_METHOD || report.score.total !== expected.total || report.score.raw !== expected.raw ||
      !isDeepStrictEqual(report.score.categories, expected.categories)) {
    throw new Error("Expected current enter-seo score metadata. Generate fresh checks for this build.");
  }
}

export function engineeringFindings(report) {
  return { name: "enter-engineering-checks", scope: report.scope || "artifact", pages: report.pages || [], files: report.files || {}, checks: report.checks || [],
    issues: report.issues || [], summary: report.summary, coverage: report.coverage };
}

export function attachAudit(report, audit) {
  return { ...report, audit, engineering: engineeringFindings(report), score: auditScore(audit, report.scope, report.site) };
}
