import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { prepareRuntimePackage } from "./lib/runtime-package.mjs";
import { cliCancellation, createRuntimeJob, minimalRuntimeConfig, startWrangler, writeRuntimeConfig } from "./lib/runtime-process.mjs";
import { runtimeWrapper } from "./runtime-seo-run.mjs";

const cancellation = cliCancellation();
let job, owned;
try {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some(arg => !/^--port=\d+$/.test(arg))) throw new Error("Usage: pnpm preview:server [--port=8787]");
  const port = args.length ? Number(args[0].slice(7)) : 8787;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Port must be from 1024 to 65535");
  job = createRuntimeJob(process.cwd());
  const packaged = await prepareRuntimePackage(process.cwd(), job.directory, cancellation.signal);
  const assets = path.join(job.directory, "assets"); mkdirSync(assets);
  for (const asset of packaged.value.assets) {
    const filename = path.join(assets, asset.path.slice(1));
    mkdirSync(path.dirname(filename), { recursive: true });
    writeFileSync(filename, Buffer.from(asset.content_base64, "base64"));
  }
  const wrapper = path.join(job.directory, "preview-worker.mjs");
  writeFileSync(wrapper, runtimeWrapper(path.join(packaged.bundle, packaged.value.main_module), packaged.value.asset_prefix, packaged.value.public_asset_paths, `/__enter_preview_${randomUUID()}`, randomUUID(), packaged.value.assets.map(asset => asset.path)));
  const local = path.join(job.directory, "local"); mkdirSync(local);
  const config = writeRuntimeConfig(local, minimalRuntimeConfig(wrapper, assets));
  owned = startWrangler(["dev", "--local", "--ip", "127.0.0.1", "--config", config, "--port", String(port), "--inspector-port", "0", "--persist-to", path.join(job.directory, "state")], job.directory);
  console.log(`enter preview: validated build ${packaged.value.build_id} at http://127.0.0.1:${port}`);
  const interrupted = new Promise(resolve => cancellation.signal.addEventListener("abort", () => resolve({ code: 0 }), { once: true }));
  const result = await Promise.race([owned.completed, interrupted]);
  process.exitCode = result.code ?? 1;
} catch (error) {
  if (!cancellation.signal.aborted) { console.error(`enter preview: ${error.message}`); process.exitCode = 1; }
} finally {
  try { await owned?.stop(); } finally { job?.close(); cancellation.close(); }
}
