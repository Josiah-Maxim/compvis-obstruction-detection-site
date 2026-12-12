import path from "node:path";
import { rmSync } from "node:fs";
import { isMain } from "./lib/cli.mjs";
import { containedPath, runtimeDiagnostic, writeContainedFile } from "./lib/runtime-files.mjs";
import { cliCancellation, createRuntimeJob } from "./lib/runtime-process.mjs";
import { prepareRuntimePackage, serverBuild } from "./lib/runtime-package.mjs";

export async function packageRuntime({ root = process.cwd(), output = ".enter-runtime/package.json", signal } = {}) {
  root = path.resolve(root);
  if (!output.startsWith(".enter-runtime/") || !output.endsWith(".json")) throw new Error("--output must be a contained .enter-runtime/*.json path");
  const filename = containedPath(root, output, { missing: true });
  // A failed attempt invalidates this output; callers must never reuse a stale release package.
  rmSync(filename, { force: true });
  serverBuild(root);
  const job = createRuntimeJob(root);
  try {
    const result = await prepareRuntimePackage(root, job.directory, signal);
    writeContainedFile(root, output, result.json);
    return result.value;
  } finally { job.close(); }
}

if (isMain(import.meta.url)) {
  const cancellation = cliCancellation();
  try {
    const args = process.argv.slice(2);
    if (args.length > 1 || args.some((arg) => !/^--output=.+$/.test(arg))) throw new Error("Usage: node enter/runtime-package.mjs [--output=.enter-runtime/package.json]");
    const output = args[0]?.slice(9) || ".enter-runtime/package.json";
    const value = await packageRuntime({ output, signal: cancellation.signal });
    console.log(`enter runtime package: ${output}; build ${value.build_id}; ${value.modules.length} module(s), ${value.assets.length} asset(s); sha256 ${value.artifact_sha256}`);
  } catch (error) {
    console.error(`enter runtime package: ${runtimeDiagnostic(error)}`);
    process.exitCode = 2;
  } finally { cancellation.close(); }
}
