import { isMain } from "./lib/cli.mjs";
import { loadRenderPolicy, validatePolicyFacts } from "./lib/render-policy.mjs";
import { readArtifact, validateBuiltArtifact } from "./lib/artifact.mjs";

if (isMain(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.some((arg) => !["--artifact", "--json"].includes(arg))) throw new Error("Usage: node enter/render-check.mjs [--artifact] [--json]");
    const root = process.cwd();
    const policy = loadRenderPolicy(root);
    const artifact = args.includes("--artifact") ? readArtifact(root) : null;
    if (args.includes("--artifact") && !artifact) throw new Error("enter.artifact.json is missing; run pnpm build first");
    if (artifact) { validateBuiltArtifact(root, artifact); validatePolicyFacts(policy, artifact); }
    const result = { valid: true, deployment: policy?.deployment ?? "static", policy: policy ? "explicit" : "legacy", ...(artifact ? { artifact } : {}) };
    console.log(args.includes("--json") ? JSON.stringify(result, null, 2) : `enter render: ${result.deployment} (${result.policy})${artifact ? "; build facts verified" : ""}`);
  } catch (error) {
    console.error(`enter render: ${error.message}`);
    process.exitCode = 1;
  }
}
