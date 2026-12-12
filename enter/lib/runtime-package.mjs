import { existsSync } from "node:fs";
import path from "node:path";
import { readArtifact, validateBuiltArtifact } from "./artifact.mjs";
import { loadRenderPolicy } from "./render-policy.mjs";
import { parseStrictJson } from "./strict-json.mjs";
import { runtimeRelease } from "./runtime-release.mjs";
import { assetContentType, containedPath, MAX_PACKAGE_BYTES, moduleContentType, publicAssetPaths, regularBytes, regularTree, sha256 } from "./runtime-files.mjs";
import { minimalRuntimeConfig, wranglerDryRun, writeRuntimeConfig } from "./runtime-process.mjs";

export function serverBuild(root) {
  root = path.resolve(root);
  for (const relative of ["enter.render.json", "enter.artifact.json"]) {
    const filename = containedPath(root, relative, { missing: true });
    if (existsSync(filename)) regularBytes(filename, 1048576);
  }
  const policy = loadRenderPolicy(root);
  const artifact = readArtifact(root);
  if (policy?.deployment !== "server" || artifact?.kind !== "server") throw new Error("Runtime packaging/scanning requires an explicit server policy and successful server build; static artifacts cannot be packaged as servers");
  if (policy.routes.some(route => route.rendering === "ssr" && route.access !== "public")) throw new Error("The anonymous runtime pilot does not support authenticated SSR");
  validateBuiltArtifact(root, artifact, policy);
  for (const relative of ["enter.artifact.json", "enter.render.json", artifact.entry, artifact.assets]) containedPath(root, relative);
  const buildId = regularBytes(containedPath(root, ".next/BUILD_ID"), 256).toString("utf8").trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(buildId)) throw new Error("Missing or invalid built Next build ID; rebuild first");
  let release = { release_id: null, asset_prefix: null };
  const metadata = containedPath(root, ".open-next/enter-runtime.json", { missing: true });
  if (existsSync(metadata)) {
    const value = parseStrictJson(regularBytes(metadata, 4096), "built runtime identity");
    if (!value || Object.keys(value).sort().join(",") !== "asset_prefix,build_id,release_id,schema_version" || value.schema_version !== 1 || value.build_id !== buildId) throw new Error("Runtime identity does not match the built Next artifact");
    release = runtimeRelease({ ENTER_RELEASE_ID: value.release_id ?? undefined, ENTER_ASSET_PREFIX: value.asset_prefix ?? undefined });
  }
  const compiledConfig = containedPath(root, ".next/required-server-files.json", { missing: true });
  if (existsSync(compiledConfig)) {
    const prefix = parseStrictJson(regularBytes(compiledConfig, 1048576), "compiled Next config").config?.assetPrefix || "";
    if (prefix !== (release.asset_prefix || "")) throw new Error("Compiled Next assetPrefix differs from recorded runtime identity; rebuild with the host release ID");
  }
  return { root, artifact, policy, buildId, ...release };
}

export function packageDigest(value) {
  const payload = {
    schema_version: value.schema_version, main_module: value.main_module,
    modules: value.modules, assets: value.assets, build_id: value.build_id,
    release_id: value.release_id, asset_prefix: value.asset_prefix, public_asset_paths: value.public_asset_paths,
  };
  return sha256(JSON.stringify(payload));
}

export function collectRuntimePackage(build, bundle, metafile) {
  const { root, artifact, buildId } = build;
  const metadata = parseStrictJson(regularBytes(metafile, 8 * 1024 * 1024), "Wrangler bundle metadata");
  const entries = Object.entries(metadata.outputs || {}).filter(([, output]) => output.entryPoint && path.resolve(path.dirname(bundle), output.entryPoint) === path.join(root, artifact.entry));
  if (entries.length !== 1) throw new Error("Wrangler dry-run must emit exactly one verified main module");
  const mainFile = path.resolve(path.dirname(bundle), entries[0][0]);
  const mainModule = path.relative(bundle, mainFile).split(path.sep).join("/");
  containedPath(bundle, mainModule);
  let encodedBytes = 0;
  const encode = (filename, contentType, name, asset, size) => {
    if (encodedBytes + 4 * Math.ceil(size / 3) > MAX_PACKAGE_BYTES) throw new Error("Runtime package JSON exceeds 64 MiB host bound");
    const content = regularBytes(filename);
    const entry = { [asset ? "path" : "name"]: name, content_type: contentType, content_base64: content.toString("base64") };
    encodedBytes += Buffer.byteLength(JSON.stringify(entry)) + 1;
    if (encodedBytes > MAX_PACKAGE_BYTES) throw new Error("Runtime package JSON exceeds 64 MiB host bound");
    return entry;
  };
  const modules = regularTree(bundle).filter((file) => file.name !== "README.md").map((file) => encode(file.filename, moduleContentType(file.name), file.name, false, file.size));
  if (!modules.some((module) => module.name === mainModule && module.content_type === "application/javascript+module")) throw new Error("Wrangler main module must be an emitted ES module");
  const assets = regularTree(containedPath(root, artifact.assets)).map((file) => encode(file.filename, assetContentType(file.name), `/${file.name}`, true, file.size));
  const value = {
    schema_version: 1, main_module: mainModule, modules, assets, build_id: buildId,
    release_id: build.release_id, asset_prefix: build.asset_prefix, public_asset_paths: publicAssetPaths(assets),
  };
  value.artifact_sha256 = packageDigest(value);
  const json = `${JSON.stringify(value)}\n`;
  if (Buffer.byteLength(json) > MAX_PACKAGE_BYTES) throw new Error("Runtime package JSON exceeds 64 MiB host bound");
  return { value, json };
}

export async function prepareRuntimePackage(root, directory, signal) {
  const build = serverBuild(root);
  const bundle = path.join(directory, "bundle");
  const metafile = path.join(directory, "bundle-meta.json");
  const config = writeRuntimeConfig(directory, minimalRuntimeConfig(path.join(build.root, build.artifact.entry)));
  const tooling = await wranglerDryRun(["deploy", "--dry-run", "--config", config, "--outdir", bundle, "--metafile", metafile], directory, signal);
  signal?.throwIfAborted();
  const packaged = collectRuntimePackage(build, bundle, metafile);
  return { ...packaged, build, bundle, tooling };
}
