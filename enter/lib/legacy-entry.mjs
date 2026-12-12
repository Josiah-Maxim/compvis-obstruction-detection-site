// Vite-era entry files that a Next.js App Router project must not carry.
// Next treats src/pages/ (or pages/) as the Pages Router: a helper file there
// breaks the build with an opaque type error and every component becomes an
// extra public page. src/App.tsx and a root index.html are never used.
// src/main.tsx is not listed: the migration skill keeps it byte-for-byte as an
// inactive protected file.

import { existsSync } from "node:fs";
import path from "node:path";

const LEGACY_ENTRIES = ["src/pages/", "pages/", "src/App.tsx", "index.html"];

/** Actionable error naming the Vite-style files found under root, or null. */
export function legacyEntryError(root = process.cwd()) {
  const found = LEGACY_ENTRIES.filter((entry) => existsSync(path.join(root, entry)));
  if (found.length === 0) return null;
  return [
    `Found Vite-style files that this Next.js App Router project must not contain: ${found.join(", ")}.`,
    "Preserve each existing URL. Use src/app/(root)/page.tsx for / and src/app/(root)/<route>/page.tsx for unprefixed paths.",
    "Use src/app/[lang]/<route>/page.tsx for paths that already include a language prefix. Register each page in src/seo/routes.ts.",
    "Next.js treats src/pages/ as the Pages Router. Move shared components to src/components/ and providers into the corresponding layout.",
    "Retire old entry files after their behavior and route guards work at the original URLs. See CodeGuideline.md \"Adding a Page\".",
  ].join("\n");
}
