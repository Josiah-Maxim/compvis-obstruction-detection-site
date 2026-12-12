// Next copies public/ into the build by following symbolic links, so a link
// there publishes whatever it points at (a host file, .env, another project).
// Every link is rejected, not only those leaving the project: a link inside
// the project can still expose files that were never meant to be public.

import { existsSync, lstatSync, readdirSync } from "node:fs";
import path from "node:path";

const MAX_REPORTED = 10;

/** Relative paths of symbolic links under root/public (public itself included). */
export function publicLinks(root = process.cwd()) {
  const top = path.join(root, "public");
  if (!existsSync(top) && !isLink(top)) return [];
  if (isLink(top)) return ["public"];
  const found = [];
  const pending = [top];
  while (pending.length) {
    const directory = pending.pop();
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) found.push(path.relative(root, filename).split(path.sep).join("/"));
      else if (entry.isDirectory()) pending.push(filename);
    }
  }
  return found.sort();
}

function isLink(filename) {
  try { return lstatSync(filename).isSymbolicLink(); } catch { return false; }
}

/** Actionable error naming the symbolic links under public/, or null. */
export function publicLinkError(root = process.cwd()) {
  const links = publicLinks(root);
  if (links.length === 0) return null;
  const shown = links.slice(0, MAX_REPORTED).join(", ") + (links.length > MAX_REPORTED ? ` and ${links.length - MAX_REPORTED} more` : "");
  return [
    `${shown} ${links.length === 1 ? "is a symbolic link" : "are symbolic links"}.`,
    "The build copies the link target into the published site, so links in public/ could publish host or project files.",
    "Replace each link with a regular file or folder holding only what should be public (for example `cp -L <link> <tmp> && mv <tmp> <link>`), or delete it; then rebuild.",
  ].join("\n");
}
