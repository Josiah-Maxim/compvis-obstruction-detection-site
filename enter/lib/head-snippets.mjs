// Optional project-level <head> snippets (for example the Google Analytics tag
// the platform's integration adds). A static export has no index.html to edit,
// so the platform writes the raw HTML to enter/head-snippets.html and the
// postbuild step places it before </head> in every exported document.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const HEAD_SNIPPETS_FILE = "enter/head-snippets.html";

const HEAD_CLOSE = /<\/head\s*>/i;

export function readHeadSnippets(root) {
  const file = path.join(root, HEAD_SNIPPETS_FILE);
  if (!existsSync(file)) return "";
  return readFileSync(file, "utf8").trim();
}

function* htmlFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "_next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(full);
    else if (entry.isFile() && entry.name.endsWith(".html")) yield full;
  }
}

export function injectHeadSnippets(distDir, snippet) {
  if (!snippet) return 0;
  let injected = 0;
  for (const file of htmlFiles(distDir)) {
    const html = readFileSync(file, "utf8");
    const match = HEAD_CLOSE.exec(html);
    if (!match || html.includes(snippet)) continue;
    writeFileSync(file, `${html.slice(0, match.index)}${snippet}\n${html.slice(match.index)}`);
    injected += 1;
  }
  return injected;
}
