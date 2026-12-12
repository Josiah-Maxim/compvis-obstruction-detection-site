import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { containedPath } from "./runtime-files.mjs";

const require = createRequire(import.meta.url);
export const RUNTIME_COMPATIBILITY_DATE = "2026-10-23";
export const RUNTIME_COMPATIBILITY_FLAGS = ["nodejs_compat"];

export function createRuntimeJob(root) {
  const base = containedPath(root, ".enter-runtime", { missing: true });
  mkdirSync(base, { recursive: true });
  const directory = mkdtempSync(path.join(base, "job-"));
  return { directory, close: () => rmSync(directory, { recursive: true, force: true }) };
}

export function isolatedEnvironment(directory) {
  // Agent user namespaces cannot access the passwd-derived /root home. Keep
  // Wrangler's home probes and writes inside this owned, disposable job.
  const home = containedPath(directory, "home", { missing: true });
  mkdirSync(home, { recursive: true, mode: 0o700 });
  return {
    ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    HOME: home, TMPDIR: directory, TMP: directory, TEMP: directory,
    XDG_CONFIG_HOME: path.join(directory, "config"), XDG_CACHE_HOME: path.join(directory, "cache"),
    WRANGLER_SEND_METRICS: "false", WRANGLER_LOG_PATH: path.join(directory, "wrangler.log"),
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false", CLOUDFLARE_INCLUDE_PROCESS_ENV: "false",
    WRANGLER_CI_DISABLE_CONFIG_WATCHING: "true", CI: "true", NO_COLOR: "1",
  };
}

export function minimalRuntimeConfig(entry, assets) {
  return {
    name: "enter-runtime-local", main: entry,
    compatibility_date: RUNTIME_COMPATIBILITY_DATE, compatibility_flags: RUNTIME_COMPATIBILITY_FLAGS,
    ...(assets ? { assets: { directory: assets, binding: "ASSETS", run_worker_first: true } } : {}),
  };
}

export function writeRuntimeConfig(directory, config) {
  const filename = path.join(directory, "wrangler.json");
  writeFileSync(filename, JSON.stringify(config), { flag: "wx", mode: 0o600 });
  return filename;
}

export function startOwnedProcess(command, args, { directory, env = isolatedEnvironment(directory) }) {
  const child = spawn(command, args, { cwd: directory, env, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
  // Consume diagnostics without printing generated source or credentials.
  child.stdout.resume(); child.stderr.resume();
  const completed = new Promise((resolve) => {
    child.once("error", () => resolve({ code: null, failedToStart: true }));
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  let stopped = false;
  return {
    child, completed,
    async stop() {
      if (stopped || !child.pid) return;
      stopped = true;
      const kill = (signal) => {
        try { if (process.platform === "win32") child.kill(signal); else process.kill(-child.pid, signal); }
        catch (error) { if (error.code !== "ESRCH") throw error; }
      };
      kill("SIGTERM");
      await Promise.race([completed, pause(1000)]);
      kill("SIGKILL");
      await Promise.race([completed, pause(1000)]);
    },
  };
}

export function runtimeToolchain(root) {
  let filename;
  try { filename = createRequire(path.join(root, "package.json")).resolve("wrangler/package.json"); }
  catch {
    try { filename = require.resolve("wrangler/package.json"); }
    catch { throw Object.assign(new Error("Pinned Wrangler/workerd tooling is missing"), { code: "RUNTIME_UNAVAILABLE" }); }
  }
  const pkg = JSON.parse(readFileSync(filename, "utf8"));
  const binary = path.join(path.dirname(filename), "bin/wrangler.js");
  if (pkg.version !== "4.152.0" || !existsSync(binary)) throw Object.assign(new Error("Runtime pilot requires installed Wrangler 4.152.0 and its local workerd tooling"), { code: "RUNTIME_UNAVAILABLE" });
  try {
    const miniflare = createRequire(filename).resolve("miniflare/package.json");
    const workerd = createRequire(miniflare)("workerd");
    accessSync(workerd.default, constants.X_OK);
    return { binary, wrangler_version: pkg.version, workerd_version: workerd.version, workerd_supported_date: workerd.compatibilityDate };
  } catch { throw Object.assign(new Error("Local workerd executable is missing or unsupported on this platform"), { code: "RUNTIME_UNAVAILABLE" }); }
}

export function startWrangler(args, directory) {
  const tooling = runtimeToolchain(directory);
  return { ...startOwnedProcess(process.execPath, [tooling.binary, ...args], { directory }), tooling };
}

export async function wranglerDryRun(args, directory, signal) {
  signal?.throwIfAborted();
  const owned = startWrangler(args, directory);
  const timeout = AbortSignal.timeout(60000);
  const cancelled = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let onAbort;
  try {
    const result = await Promise.race([owned.completed, new Promise((_, reject) => {
      onAbort = () => reject(new Error("Wrangler dry-run cancelled or exceeded 60 seconds; diagnostics suppressed"));
      cancelled.addEventListener("abort", onAbort, { once: true });
      if (cancelled.aborted) onAbort();
    })]);
    if (result.code !== 0) {
      throw new Error(`Wrangler dry-run failed (${result.code ?? "startup/signal"}); generated-source diagnostics suppressed`);
    }
    return owned.tooling;
  } finally { cancelled.removeEventListener("abort", onAbort); await owned.stop(); }
}

export function cliCancellation() {
  const controller = new AbortController();
  const stop = () => controller.abort(new Error("Runtime command cancelled"));
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
  return { signal: controller.signal, close() { process.off("SIGINT", stop); process.off("SIGTERM", stop); } };
}
