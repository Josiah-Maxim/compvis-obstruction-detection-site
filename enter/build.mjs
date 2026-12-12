import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { isMain } from "./lib/cli.mjs";
import { ARTIFACT_FILE } from "./lib/artifact.mjs";
import { loadRenderPolicy } from "./lib/render-policy.mjs";
import { buildEnvironment, loadSiteContext } from "./lib/site-context.mjs";
import { missingProductionOrigin } from "./lib/site-env.mjs";
import { legacyEntryError } from "./lib/legacy-entry.mjs";
import { publicLinkError } from "./lib/public-links.mjs";
import { postbuild } from "./postbuild.mjs";
import { postbuildServer } from "./server-postbuild.mjs";
import { printReport } from "./seo-check.mjs";

const require = createRequire(import.meta.url);
export function build(options = {}) {
  const root = options.root || process.cwd();
  try { return buildAttempt(options); }
  catch (error) {
    rmSync(path.join(root, ARTIFACT_FILE), { force: true });
    throw error;
  }
}

function buildAttempt({ root = process.cwd(), mode, config = "wrangler.jsonc", quiet = false } = {}) {
  // No failed attempt may leave an earlier descriptor looking like fresh output.
  rmSync(path.join(root, ARTIFACT_FILE), { force: true });
  rmSync(path.join(root, "reports/seo/report.json"), { force: true });
  const legacy = legacyEntryError(root);
  if (legacy) throw new Error(legacy);
  const links = publicLinkError(root);
  if (links) throw new Error(links);
  const policy = loadRenderPolicy(root);
  const deployment = policy?.deployment ?? "static";
  if (mode && mode !== deployment) throw new Error(`Requested '${mode}' build but enter.render.json selects '${deployment}'. Set a deliberate policy before changing build mode.`);
  const scratch = path.join(root, ".test-runtime");
  mkdirSync(scratch, { recursive: true });
  const env = { ...process.env, TMPDIR: scratch, ENTER_SITE_ENV: process.env.ENTER_SITE_ENV || "preview", NEXT_TELEMETRY_DISABLED: "1", WRANGLER_SEND_METRICS: "false" };
  // Fail before compiling rather than publish a production site noindex.
  const site = loadSiteContext({ root, env: { ...buildEnvironment(root), ENTER_SITE_ENV: env.ENTER_SITE_ENV }, fromBuild: false });
  const missingOrigin = missingProductionOrigin({ environment: site.environment, origin: site.origin, indexing: site.siteIndexing });
  if (missingOrigin) throw new Error(missingOrigin);
  const run = (args) => {
    const pnpmExecPath = process.env.npm_execpath;
    const pnpmExtension = pnpmExecPath ? path.extname(pnpmExecPath).toLowerCase() : "";
    const pnpmIsScript = [".cjs", ".js", ".mjs"].includes(pnpmExtension);
    const command = pnpmExecPath
      ? pnpmIsScript ? process.execPath : pnpmExecPath
      : process.platform === "win32" ? "pnpm.cmd" : "pnpm";
    const commandArgs = pnpmIsScript ? [pnpmExecPath, "exec", ...args] : ["exec", ...args];
    const result = spawnSync(command, commandArgs, {
      cwd: root,
      env,
      stdio: "inherit",
      shell: process.platform === "win32" && (!pnpmExecPath || [".bat", ".cmd"].includes(pnpmExtension)),
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`${args[0]} build failed (${result.status ?? result.signal})`);
  };
  if (deployment === "server") {
    const version = JSON.parse(readFileSync(path.resolve(path.dirname(require.resolve("@opennextjs/cloudflare")), "../../package.json"), "utf8")).version;
    if (version !== "1.20.13") throw new Error(`Server pilot requires @opennextjs/cloudflare 1.20.13; installed ${version}. Restore the frozen lockfile.`);
    // OpenNext and Wrangler resolve their configuration and its relative paths
    // from the project root. Static projects do not carry these files; a
    // server build puts the platform's copies in place and keeps existing ones.
    for (const name of ["open-next.config.ts", config]) {
      const source = path.join(root, "enter/server", name);
      if (!existsSync(path.join(root, name)) && existsSync(source)) copyFileSync(source, path.join(root, name));
    }
    if (!existsSync(path.join(root, "open-next.config.ts")) || !existsSync(path.join(root, config))) throw new Error("Server build needs open-next.config.ts and a local Wrangler config; restore enter/server/ from the platform template.");
    run(["opennextjs-cloudflare", "build", "--config", config]);
  } else {
    // Next can export directly to dist with distDir. Neither output from a
    // previous build may qualify a compile that produced no static export.
    for (const directory of ["out", "dist"]) {
      rmSync(path.join(root, directory), { recursive: true, force: true });
    }
    run(["next", "build"]);
  }
  // Only this compiler-success path identifies its fresh export as Next output.
  // The compiler ran with this explicit environment; a `.env*` value must not replace it afterwards.
  const explicit = process.env.ENTER_SITE_ENV;
  process.env.ENTER_SITE_ENV = env.ENTER_SITE_ENV;
  let result;
  try { result = deployment === "server" ? postbuildServer(root) : postbuild(root, { adapter: "next-export" }); }
  finally { if (explicit === undefined) delete process.env.ENTER_SITE_ENV; else process.env.ENTER_SITE_ENV = explicit; }
  if (process.env.ENTER_SEO_STRICT === "1" && result.report.summary.blocker > 0) throw new Error("SEO blockers found (ENTER_SEO_STRICT=1)");
  console.log(`enter build: ${deployment} artifact ready; ${result.report.coverage.checked_pages} page(s) assessed`);
  if (!quiet) printReport(result.report, { reportFile: result.reportFile });
  return result;
}

if (isMain(import.meta.url)) {
  try {
    const options = {};
    for (const arg of process.argv.slice(2)) {
      if (arg === "--quiet") options.quiet = true;
      else if (/^--mode=(static|server)$/.test(arg)) options.mode = arg.slice(7);
      else if (/^--config=[A-Za-z0-9_.-]+$/.test(arg)) options.config = arg.slice(9);
      else throw new Error("Usage: node enter/build.mjs [--mode=static|server] [--config=wrangler.jsonc] [--quiet]");
    }
    build(options);
  } catch (error) {
    console.error(`enter build: ${error.message}`);
    process.exitCode = 1;
  }
}
