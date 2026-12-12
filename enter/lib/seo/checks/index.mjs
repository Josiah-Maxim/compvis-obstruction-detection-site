// Registered SEO checks. A check declares the rule ids it may emit and
// implements `page(page, ctx, artifact, add)`, `site(pages, ctx, artifact, add)`
// or both. Adding a rule means a catalogue entry plus a check here; the engine
// in ../report.mjs stays unchanged.

import { aiChecks } from "./ai.mjs";
import { documentChecks } from "./document.mjs";
import { metadataChecks } from "./metadata.mjs";
import { performanceChecks } from "./performance.mjs";
import { semanticChecks } from "./semantics.mjs";
import { siteChecks } from "./site.mjs";
import { structuredDataChecks } from "./structured-data.mjs";

export const CHECKS = [
  ...documentChecks,
  ...metadataChecks,
  ...semanticChecks,
  ...performanceChecks,
  ...structuredDataChecks,
  ...aiChecks,
  ...siteChecks,
];
