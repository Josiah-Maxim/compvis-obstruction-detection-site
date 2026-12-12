// A bounded snapshot of completed checker invocations, never simulated progress.
import { existsSync } from "node:fs";
import { containedPath, regularBytes, writeContainedFile } from "../runtime-files.mjs";

export const PROGRESS_MAX_BYTES = 256 * 1024;
export const PROGRESS_MAX_RECORDS = 256;
export const PROGRESS_MAX_CHECKS = 1000000;

export function createCheckProgress({ root = process.cwd(), phase, total, resume = false, env = process.env } = {}) {
  const file = env.ENTER_SEO_PROGRESS_FILE;
  if (!file) return { receipt() {}, enginePhase() {} };
  const scanId = env.ENTER_SEO_SCAN_ID, commit = env.ENTER_SEO_COMMIT;
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(scanId || "") || !/^[a-f0-9]{40}$/.test(commit || "") || file !== `.enter-seo-progress-${scanId}.json` || !["build_and_checks", "runtime_checks"].includes(phase) || !Number.isInteger(total) || total < 0 || total > PROGRESS_MAX_CHECKS) throw new Error("Invalid SEO progress identity or plan");
  let state = { schema_version: 1, scan_id: scanId, commit, stage: phase, sequence: 0, completed_checks: 0, total_checks: total, checks: [], issues: [], truncated: false };
  const filename = containedPath(root, file, { missing: true });
  if (resume && existsSync(filename)) {
    const previous = JSON.parse(regularBytes(filename, PROGRESS_MAX_BYTES));
    if (previous.schema_version !== 1 || previous.scan_id !== scanId || previous.commit !== commit || previous.stage !== phase || !Array.isArray(previous.checks) || !Array.isArray(previous.issues)) throw new Error("SEO progress belongs to another scan");
    state = { ...previous, total_checks: Math.max(total, previous.total_checks), stage: phase };
  }
  const receipts = new Map(state.checks.map(check => [check.check_id, check]));
  const flush = () => {
    let bytes;
    do {
      bytes = JSON.stringify(state);
      if (Buffer.byteLength(bytes) <= PROGRESS_MAX_BYTES) break;
      state.truncated = true;
      if (state.issues.length) state.issues.pop();
      else if (state.checks.length) state.checks.pop();
      else throw new Error("SEO progress envelope exceeds its bound");
    } while (true);
    writeContainedFile(root, file, bytes);
  };
  flush();
  return {
    enginePhase(name, status, routePath) {
      if (!["lighthouse", "seomator", "enter_seo_merge"].includes(name) || !["running", "completed", "failed", "unavailable"].includes(status)) throw new Error("Invalid audit engine phase");
      if (routePath) state.route_path = routePath;
      else delete state.route_path;
      state.phase = name; state.phase_status = status; state.sequence += 1;
      if (state.sequence > PROGRESS_MAX_CHECKS) throw new Error("SEO progress invocation limit exceeded");
      flush();
    },
    receipt(check, issues = []) {
      const previous = receipts.get(check.check_id);
      const executed = value => value && ["passed", "issues"].includes(value.status) ? 1 : 0;
      state.completed_checks += executed(check) - executed(previous);
      state.total_checks = Math.max(state.total_checks, state.completed_checks);
      state.sequence += 1;
      if (state.sequence > PROGRESS_MAX_CHECKS) throw new Error("SEO progress invocation limit exceeded");
      if (previous) {
        const index = state.checks.findIndex(value => value.check_id === check.check_id);
        if (index >= 0) state.checks[index] = check;
      } else if (state.checks.length < PROGRESS_MAX_RECORDS) state.checks.push(check);
      else state.truncated = true;
      receipts.set(check.check_id, check);
      for (const issue of issues) {
        if (state.issues.length < PROGRESS_MAX_RECORDS) state.issues.push(issue);
        else state.truncated = true;
      }
      flush();
    },
  };
}
