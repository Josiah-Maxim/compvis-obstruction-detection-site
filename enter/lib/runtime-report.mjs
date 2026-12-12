import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { SEO_CHECKER_VERSION } from "./seo/catalogue.mjs";
import { auditScore } from "./seo/audit.mjs";
import { containedPath, regularBytes } from "./runtime-files.mjs";

export function unassessedRuntimeReport(root, artifact, ctx) {
  const buildFile = path.join(root, ".next/BUILD_ID");
  const descriptorFile = path.join(root, "enter.artifact.json");
  const buildId = existsSync(buildFile) ? regularBytes(containedPath(root, ".next/BUILD_ID"), 256).toString("utf8").trim() : "";
  return {
    schema_version: 1,
    scope: "runtime",
    mode: "server",
    generated_at: new Date().toISOString(),
    generator: { name: "enter-runtime-seo-check", version: SEO_CHECKER_VERSION },
    source: { commit: ctx.sourceCommit ?? null },
    site: { origin: ctx.origin, origin_source: ctx.originSource, environment: ctx.environment, indexable: ctx.indexable, languages: ctx.languages },
    coverage: { status: "unknown", reason: "SEO_RUNTIME_UNAVAILABLE", target_pages: null, checked_pages: 0, coverage_complete: false, route_count: artifact.routes?.length ?? null, known_routes: null, sampled_urls: [], limitations: ["Runtime responses have not been assessed"], unassessed_routes: [] },
    provenance: {
      artifact_kind: "server", adapter: artifact.adapter, runtime: artifact.runtime,
      build_id: /^[A-Za-z0-9_-]{1,128}$/.test(buildId) ? buildId : null,
      descriptor_sha256: existsSync(descriptorFile) ? createHash("sha256").update(regularBytes(containedPath(root, "enter.artifact.json"), 1048576)).digest("hex") : null,
      checked_at: null, target: null, source: "unassessed",
    },
    pages: [],
    summary: { blocker: 0, error: 0, warning: 0, info: 0 },
    score: auditScore(null, "runtime", ctx),
    issues: [],
  };
}
