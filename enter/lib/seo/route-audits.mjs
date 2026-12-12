import { canonicalAuditPath } from "./audit-path.mjs";
import { attachAudit } from "./audit.mjs";
import { AUDIT_LIMITS, runAudit } from "./audit-runner.mjs";

export const ROUTE_REPORT_BYTES = 16 * 1024 * 1024;
const MAX_ROUTE_BUDGET_MS = 600000;
const reportBytes = report => Buffer.byteLength(JSON.stringify(report)) + 1;

// An attempted route has a full independent v2 result, even if both engines failed.
// Failures here describe routes that never produced a typed audit.
export async function runRouteAudits({ report, target, paths, failures = [], timeoutMs = AUDIT_LIMITS.engine_ms,
  budgetMs = Number(process.env.ENTER_SEO_ROUTE_BUDGET_MS ?? MAX_ROUTE_BUDGET_MS), signal, onProgress, ...options }, measure = runAudit) {
  if (!Number.isInteger(budgetMs) || budgetMs < 1000 || budgetMs > MAX_ROUTE_BUDGET_MS) throw new Error("Route audit budget must be 1000..600000 milliseconds");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > AUDIT_LIMITS.engine_ms) throw new Error("Audit timeout must be 1000..180000 milliseconds");
  const hostDeadline = process.env.ENTER_SEO_ROUTE_DEADLINE_MS || undefined;
  if (hostDeadline !== undefined && (!/^\d+$/.test(hostDeadline) || !Number.isSafeInteger(Number(hostDeadline)))) throw new Error("Host route deadline must be a Unix timestamp in milliseconds");
  const deadline = Math.min(Date.now() + budgetMs, hostDeadline === undefined ? Infinity : Number(hostDeadline));
  const audits = [];
  const inventoryPaths = new Map();
  const routeFailures = [...failures];
  for (const pathname of paths) {
    signal?.throwIfAborted();
    const remaining = deadline - Date.now();
    if (remaining < 1000) {
      routeFailures.push({ path: pathname, reason: "Route audit time budget exhausted before measurement" });
      continue;
    }
    const budgetSignal = AbortSignal.timeout(remaining);
    const routeSignal = signal ? AbortSignal.any([signal, budgetSignal]) : budgetSignal;
    try {
      const encoded = canonicalAuditPath(pathname);
      const audit = await measure({ ...options, url: target + encoded, timeoutMs: Math.min(timeoutMs, remaining), signal: routeSignal, onProgress });
      audits.push(audit);
      inventoryPaths.set(audit.url, pathname);
    } catch (error) {
      signal?.throwIfAborted();
      routeFailures.push({ path: pathname, reason: budgetSignal.aborted ? "Route audit time budget exhausted during measurement" :
        (error.code?.startsWith?.("AUDIT_") ? error.message : "Route audit failed before producing a result") });
    }
    signal?.throwIfAborted();
  }
  const representative = audits.find(audit => audit.status === "completed") || audits.find(audit => audit.dimensions.length) || audits[0];
  const result = attachAudit(report, representative);
  if (!representative) delete result.audit;
  result.route_audits = audits;
  result.route_audit_failures = routeFailures;

  // Keep the report within the host read boundary, preserving the representative and
  // an explicit outcome for each additional route. Raw measurements remain on disk.
  let bytes = reportBytes(result);
  for (let index = audits.length - 1; bytes > ROUTE_REPORT_BYTES && index >= 0; index--) {
    const audit = audits[index];
    if (audit === representative) continue;
    const failure = { path: inventoryPaths.get(audit.url), reason: "Route audit exceeds the scan report size limit; raw results retained locally" };
    audits.splice(index, 1);
    routeFailures.push(failure);
    bytes -= reportBytes(audit) - reportBytes(failure) - 1;
  }
  if (bytes > ROUTE_REPORT_BYTES && reportBytes(result) > ROUTE_REPORT_BYTES) throw new Error("Engineering findings and representative audit exceed the 16 MiB scan report limit");
  return result;
}

export function runtimeAuditRoutes(samples) {
  const paths = [], failures = [];
  for (const sample of samples) {
    if (sample.agent !== "document") continue;
    if (sample.status === "checked" && Number.isInteger(sample.http_status) && sample.http_status >= 200 && sample.http_status < 300) paths.push(sample.path);
    else failures.push({ path: sample.path, reason: sample.reason || (sample.http_status ? `Runtime document returned HTTP ${sample.http_status}` : "Runtime document could not be assessed") });
  }
  return { paths, failures };
}
