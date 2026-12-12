// Receipts describe check invocations, not inferred success of every sub-rule.
import { RULES } from "./catalogue.mjs";

export function evaluation(check, { source = "static", scope, page = null, agent, status, reason, issueRuleIds = [] } = {}) {
  const rules = check.rules || [];
  const categories = [...new Set(rules.map(id => RULES[id]?.[1]).filter(Boolean))];
  const owners = [...new Set(rules.map(id => RULES[id]?.[2]).filter(Boolean))];
  const category = check.category || (categories.length === 1 ? categories[0] : null);
  const owner = check.owner || (owners.length === 1 ? owners[0] : "mixed");
  if (!category) throw new Error(`Check ${check.name} must declare one category`);
  return {
    check_id: [source, check.name, scope, encodeURIComponent(page || ""), agent || ""].join(":"),
    name: check.name, source, scope, page, ...(agent ? { agent } : {}), category, owner,
    rule_ids: [...rules], issue_rule_ids: [...new Set(issueRuleIds)].sort(), status, ...(reason ? { reason } : {}),
  };
}

export const BROWSER_CHECKS = [
  { name: "accessibility", rules: [], category: "quality", owner: "project_code" },
  { name: "browser-runtime", rules: ["runtime.hydration_error", "runtime.js_error", "runtime.resource_failed"] },
  { name: "lab-performance", rules: ["perf.lab.lcp", "perf.lab.cls", "perf.lab.long_tasks"] },
];

export function unassessedBrowserChecks(paths) {
  return paths.flatMap(page => BROWSER_CHECKS.map(check => evaluation(check, { source: "browser", scope: "page", page, status: "unassessed", reason: "browser_no_completed_receipt" })));
}
