import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { emitArtifact } from "./lib/artifact.mjs";
import { loadRenderPolicy } from "./lib/render-policy.mjs";
import { readHeadSnippets } from "./lib/head-snippets.mjs";
import { loadSiteContext } from "./lib/site-context.mjs";
import { unassessedRuntimeReport } from "./lib/runtime-report.mjs";
import { writeBuildContext } from "./postbuild.mjs";
import { publicAssetPaths, regularTree } from "./lib/runtime-files.mjs";
import { runtimeRelease } from "./lib/runtime-release.mjs";

export function populatePrebuiltAssetsCache(root) {
  const output = path.join(root, ".open-next");
  const source = path.join(output, "cache");
  const assets = path.join(output, "assets");
  const namespace = path.join(assets, "cdn-cgi");
  const target = path.join(namespace, "_next_cache");
  function existsWithoutFollowingSymlinks(filename) {
    try { lstatSync(filename); return true; }
    catch (error) { if (error.code === "ENOENT") return false; throw error; }
  }
  function assertDirectory(directory) {
    const stat = lstatSync(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`Prebuilt cache directory must not be a symlink: ${directory}`);
  }
  function assertRegularTree(directory) {
    assertDirectory(directory);
    for (const entry of readdirSync(directory)) {
      const filename = path.join(directory, entry);
      const stat = lstatSync(filename);
      if (stat.isDirectory()) assertRegularTree(filename);
      else if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Prebuilt cache member must be a regular file: ${filename}`);
    }
  }
  assertDirectory(output);
  assertDirectory(assets);
  assertRegularTree(source);
  if (existsWithoutFollowingSymlinks(namespace)) assertDirectory(namespace);
  if (existsWithoutFollowingSymlinks(target)) assertRegularTree(target);
  rmSync(target, { recursive: true, force: true });
  // This is the pinned adapter's populateStaticAssetsIncrementalCache copy step.
  cpSync(source, target, { recursive: true });
}

export function writeWorkerEnvelope(root, policy, ctx) {
  const output = path.join(root, ".open-next");
  const entry = path.join(output, "worker.js");
  const generated = path.join(output, "worker.generated.js");
  if (!existsSync(entry)) throw new Error("OpenNext worker.js missing; complete the adapter build before postbuild");
  if (existsSync(generated)) throw new Error("Worker envelope already exists; rebuild instead of wrapping stale output");
  renameSync(entry, generated);
  copyFileSync(new URL("./lib/render-policy-values.mjs", import.meta.url), path.join(output, "enter-policy.mjs"));
  const publicAssets = publicAssetPaths(regularTree(path.join(output,"assets")).map(file => ({ path: "/" + file.name })));
  const snippets = readHeadSnippets(root);
  const flag = (value) => value ? "yes" : "no";
  const signal = `search=${flag(ctx.ai.search)}, ai-input=${flag(ctx.ai.ai_input)}, ai-train=${flag(ctx.ai.ai_train)}`;
  const code = `import worker from "./worker.generated.js";
import { matchingRoutes, renderPolicyAllowsSeo } from "./enter-policy.mjs";
export * from "./worker.generated.js";
const policy = ${JSON.stringify(policy)};
const indexable = ${JSON.stringify(ctx.indexable)};
const snippets = ${JSON.stringify(snippets)};
const publicAssets = new Set(${JSON.stringify(publicAssets)});
export default {
  async fetch(request, env, context) {
    const pathname = new URL(request.url).pathname;
    try { decodeURIComponent(pathname); }
    catch { return new Response("Bad request", { status: 400, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } }); }
    const routes = matchingRoutes(policy, pathname);
    const allowed = indexable && renderPolicyAllowsSeo(policy, pathname);
    let response;
    if (["GET", "HEAD"].includes(request.method) && publicAssets.has(decodeURIComponent(pathname))) response = await env.ASSETS.fetch(request);
    else response = await worker.fetch(request, env, context);
    const headers = new Headers(response.headers);
    if (!allowed) headers.set("X-Robots-Tag", "noindex");
    headers.set("Content-Signal", ${JSON.stringify(signal)});
    if (pathname === "/sitemap.xml") headers.set("X-Enter-Sitemap-Coverage", "partial");
    if (pathname === "/sitemap.xml" || !routes.length || routes.some(route => route.access === "authenticated" || route.rendering !== "ssg")) headers.set("Cache-Control", "private, no-store, max-age=0");
    response = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    if (snippets && headers.get("content-type")?.includes("text/html")) response = new HTMLRewriter().on("head", { element(element) { element.append(snippets, { html: true }); } }).transform(response);
    return response;
  }
};
`;
  writeFileSync(entry, code);
  const headersFile = path.join(output, "assets/_headers");
  const existing = existsSync(headersFile) ? readFileSync(headersFile, "utf8") : "";
  writeFileSync(headersFile, `${existing.trimEnd()}\n\n# Enter server asset rules\n/*\n  Content-Signal: ${signal}\n${!ctx.indexable ? "  X-Robots-Tag: noindex\n" : ""}`);
}

export function postbuildServer(root = process.cwd()) {
  const policy = loadRenderPolicy(root);
  if (policy?.deployment !== "server") throw new Error("Server postbuild requires enter.render.json deployment: 'server'");
  const ctx = loadSiteContext({ root, fromBuild: false });
  rmSync(path.join(root, "enter.artifact.json"), { force: true });
  populatePrebuiltAssetsCache(root);
  writeWorkerEnvelope(root, policy, ctx);
  const buildId = readFileSync(path.join(root, ".next/BUILD_ID"), "utf8").trim();
  const release = runtimeRelease();
  const compiledPrefix = JSON.parse(readFileSync(path.join(root, ".next/required-server-files.json"), "utf8")).config.assetPrefix || "";
  if (compiledPrefix !== (release.asset_prefix || "")) {
    throw new Error("Server assetPrefix must match the host release identity; rebuild with ENTER_RELEASE_ID and ENTER_ASSET_PREFIX");
  }
  writeFileSync(path.join(root, ".open-next/enter-runtime.json"), `${JSON.stringify({ schema_version: 1, build_id: buildId, ...release })}\n`);
  const artifact = emitArtifact(root, "server", policy);
  writeBuildContext(root, ctx);
  const report = unassessedRuntimeReport(root, artifact, ctx);
  const reportFile = path.join(root, "reports/seo/report.json");
  mkdirSync(path.dirname(reportFile), { recursive: true });
  writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
  return { ctx, report, reportFile, artifact };
}
