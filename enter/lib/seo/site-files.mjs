// Bounded observations of the exact built artifact, never a remote URL.
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import path from "node:path";

export const SITE_FILE_MAX_BYTES = 256 * 1024;

function observeFile(directory, name) {
  const file = path.join(directory, name);
  let before;
  try { before = lstatSync(file); } catch (error) {
    if (error.code === "ENOENT") return { name, present: false, bytes: 0, truncated: false, content: null };
    throw error;
  }
  if (!before.isFile() || before.isSymbolicLink()) throw new Error(`Built ${name} must be a regular file`);
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (stat.dev !== before.dev || stat.ino !== before.ino || !stat.isFile()) throw new Error(`Built ${name} changed before reading`);
    const bytes = Math.min(stat.size, SITE_FILE_MAX_BYTES);
    const buffer = Buffer.alloc(bytes);
    let read = 0;
    while (read < bytes) {
      const count = readSync(fd, buffer, read, bytes - read, read);
      if (!count) throw new Error(`Built ${name} changed while reading`);
      read += count;
    }
    const after = fstatSync(fd);
    const current = lstatSync(file);
    if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs || current.ino !== stat.ino || current.dev !== stat.dev || !current.isFile()) throw new Error(`Built ${name} changed while reading`);
    const truncated = stat.size > SITE_FILE_MAX_BYTES;
    // A final partial UTF-8 code point is omitted only for a bounded prefix.
    const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer, { stream: truncated });
    return { name, present: true, bytes: stat.size, truncated, content };
  } finally { closeSync(fd); }
}

export function observeSiteFiles(directory) {
  if (lstatSync(directory).isSymbolicLink() || !lstatSync(directory).isDirectory()) throw new Error("Built assets must be a regular directory");
  const root = realpathSync(directory);
  return { sitemap: observeFile(root, "sitemap.xml"), robots: observeFile(root, "robots.txt") };
}
