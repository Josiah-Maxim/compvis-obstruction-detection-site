import { createHash, randomUUID } from "node:crypto";
import { constants, closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export const MAX_PACKAGE_BYTES = 64 * 1024 * 1024;
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const compareNames = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
export function runtimeDiagnostic(error) {
  if (/^enter\.(?:artifact|render)\.json\b/.test(error.message || "")) return "Invalid render policy/artifact; rebuild with formal Enter tooling (input values suppressed)";
  if (error instanceof SyntaxError || (error.code && error.code !== "RUNTIME_UNAVAILABLE")) return "Local file/JSON/runtime operation failed; verify contained regular build/output paths";
  return error.message;
}

export function memberName(name, allowUnicodeNames = false) {
  const characters = allowUnicodeNames && typeof name === "string" ? name.replace(/[^\x00-\x7f]/gu, "_") : name;
  if (typeof name !== "string" || !name || Buffer.byteLength(name) > 1024 || !/^[A-Za-z0-9/._~@+!%$()-]+$/.test(characters)) throw new Error("Runtime member must have a bounded relative safe path");
  const parts = name.split("/");
  for (const part of parts) {
    let decoded;
    try { decoded = decodeURIComponent(part); } catch { throw new Error("Invalid runtime member percent encoding"); }
    if (!part || Buffer.byteLength(part) > 255 || decoded === "." || decoded === ".." || /[/%\\?#\s\p{C}]/u.test(decoded)) throw new Error("Runtime member traversal, separators or ambiguous encoding rejected");
  }
  return parts.map(decodeURIComponent).join("/");
}

export function containedPath(root, relative, { missing = false } = {}) {
  memberName(relative);
  const base = realpathSync(root);
  let current = base;
  const parts = relative.split("/");
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    let stat;
    try { stat = lstatSync(current); } catch (error) { if (missing && error.code === "ENOENT") continue; throw error; }
    if (stat.isSymbolicLink() || (index < parts.length - 1 && !stat.isDirectory())) throw new Error("Runtime paths must not contain symlinks or non-directory ancestors");
  }
  return current;
}

export function regularBytes(filename, maxBytes = MAX_PACKAGE_BYTES) {
  const input = lstatSync(filename);
  if (!input.isFile() || input.isSymbolicLink() || input.size > maxBytes) throw new Error("Runtime input must be a bounded regular file without symlinks");
  const fd = openSync(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > maxBytes) throw new Error("Runtime input must be a bounded regular file");
    const data = readFileSync(fd);
    if (data.length > maxBytes) throw new Error("Runtime input exceeds its byte limit");
    return data;
  } finally { closeSync(fd); }
}

export function regularTree(directory, { omitMaps = true, maxBytes = MAX_PACKAGE_BYTES, maxFiles = 20000, allowUnicodeNames = false } = {}) {
  const files = []; const seen = new Set(); let bytes = 0;
  function walk(current, prefix) {
    const stat = lstatSync(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("Runtime tree must contain regular directories without symlinks");
    for (const name of readdirSync(current).sort(compareNames)) {
      const relative = prefix ? `${prefix}/${name}` : name;
      const key = memberName(relative, allowUnicodeNames);
      if (seen.has(key)) throw new Error("Duplicate runtime member");
      seen.add(key);
      if (seen.size > maxFiles) throw new Error("Runtime file inventory exceeds its bound");
      const filename = path.join(current, name);
      const stat = lstatSync(filename);
      if (stat.isSymbolicLink()) throw new Error("Runtime members must not be symlinks");
      if (stat.isDirectory()) walk(filename, relative);
      else {
        if (!stat.isFile()) throw new Error("Runtime members must be regular files");
        if (omitMaps && /\.map$/i.test(relative)) continue;
        bytes += stat.size;
        if (bytes > maxBytes) throw new Error("Runtime tree exceeds 64 MiB input bound");
        files.push({ name: relative, filename, size: stat.size });
      }
    }
  }
  walk(directory, "");
  return files;
}

const mimeTypes = {
  ".html": "text/html", ".txt": "text/plain", ".css": "text/css", ".js": "application/javascript", ".mjs": "application/javascript", ".json": "application/json", ".xml": "application/xml", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".png": "image/png", ".apng": "image/apng", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf", ".eot": "application/vnd.ms-fontobject", ".wasm": "application/wasm", ".pdf": "application/pdf", ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".ogg": "audio/ogg",
};
export const assetContentType = (name) => mimeTypes[path.extname(name).toLowerCase()] || "application/octet-stream";
export function moduleContentType(name) {
  const ext = path.extname(name).toLowerCase();
  if ([".js", ".mjs"].includes(ext)) return "application/javascript+module";
  if (ext === ".cjs") return "application/javascript";
  if (ext === ".wasm") return "application/wasm";
  if ([".txt", ".html", ".sql"].includes(ext)) return "text/plain";
  if (ext === ".bin") return "application/octet-stream";
  throw new Error("Unsupported Wrangler module type; extend the platform-owned module contract before packaging");
}

export function publicAssetPaths(assets) {
  return assets.map((asset) => asset.path).filter((name) => {
    // The dispatcher's public inventory uses canonical, unescaped URL paths.
    if (typeof name !== "string" || !name.startsWith("/") || /[%\\?#\s\p{C}]/u.test(name)) return false;
    const lower = name.toLowerCase();
    if (name.slice(1).split("/").some(part => !part || part.startsWith("."))) return false;
    if (/^\/(?:_enter(?:[/-]|$)|cdn-cgi(?:\/|$)|cgi-bin(?:\/|$)|node_modules(?:\/|$))/.test(lower) ||
        (!lower.startsWith("/_next/static/") && /(?:^|\/)(?:__next|__opennext|cache|cachepayload|cache-payload|internal)(?:[./_-]|$)/.test(lower))) return false;
    if (!lower.startsWith("/_next/static/") && (lower.includes("/cdn-cgi/") || lower.includes("/cgi-bin/"))) return false;
    if (!/\.(?:css|js|mjs|wasm|svg|ico|png|apng|jpe?g|gif|webp|avif|woff2?|ttf|otf|eot|pdf|mp4|webm|mp3|ogg)$/i.test(name)) return false;
    return !lower.startsWith("/_next/") || lower.startsWith("/_next/static/");
  }).sort(compareNames);
}

export function writeContainedFile(root, relative, bytes) {
  const filename = containedPath(root, relative, { missing: true });
  if (existsSync(filename) && !lstatSync(filename).isFile()) throw new Error("Runtime output must be a regular file");
  mkdirSync(path.dirname(filename), { recursive: true });
  const staged = path.join(path.dirname(filename), `.enter-write-${randomUUID()}`);
  try { writeFileSync(staged, bytes, { flag: "wx", mode: 0o600 }); renameSync(staged, filename); }
  finally { rmSync(staged, { force: true }); }
  return filename;
}
