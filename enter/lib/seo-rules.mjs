// Public entry of the SEO checks, kept for existing imports (postbuild,
// seo-check, browser checks, tests). The implementation lives in ./seo/:
// catalogue.mjs (rule metadata), checks/ (one module per concern),
// report.mjs (engine and report).

export { RULES, SEO_CHECKER_VERSION, makeIssue } from "./seo/catalogue.mjs";
export { CHECKS } from "./seo/checks/index.mjs";
export { displayLength } from "./seo/dom.mjs";
export { checkArtifact, mergeIssues, runChecks } from "./seo/report.mjs";
