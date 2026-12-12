// Static performance checks over the artifact (Core Web Vitals risks).

import { statSync } from "node:fs";
import { attr } from "../../pages.mjs";
import { contentRoot, distFile, gzipBytes, textOf } from "../dom.mjs";

const JS_BUDGET_GZIP_BYTES = 250 * 1024;
const OVERSIZED_IMAGE_BYTES = 400 * 1024;

export const imageCheck = {
  name: "images",
  applies: { page: (page) => page.document.querySelectorAll("img").length > 0 || "no_images" },
  rules: ["perf.img.dimensions_missing", "perf.img.lazy_above_fold", "perf.img.priority_missing", "perf.img.lazy_missing", "perf.img.oversized"],
  page({ document }, ctx, { distDir }, add) {
    for (const img of document.querySelectorAll("img")) {
      const style = img.getAttribute("style") || "";
      if (!(img.hasAttribute("width") && img.hasAttribute("height")) && !/(width|height|aspect-ratio)\s*:/.test(style)) {
        add("perf.img.dimensions_missing", { evidence: img.getAttribute("src") });
      }
    }

    const mainImages = [...(document.querySelector("main") || document.body).querySelectorAll("img")];
    const hero = mainImages[0];
    if (hero) {
      if ((attr(hero, "loading") || "").toLowerCase() === "lazy") add("perf.img.lazy_above_fold", { evidence: hero.getAttribute("src") });
      else if ((attr(hero, "fetchpriority") || "").toLowerCase() !== "high") add("perf.img.priority_missing", { evidence: hero.getAttribute("src") });
    }
    const eager = mainImages.slice(2).find((img) => (attr(img, "loading") || "").toLowerCase() !== "lazy");
    if (eager) add("perf.img.lazy_missing", { evidence: eager.getAttribute("src") });

    for (const img of document.querySelectorAll("img")) {
      const file = distFile(distDir, img.getAttribute("src"));
      if (file && statSync(file).size > OVERSIZED_IMAGE_BYTES) {
        add("perf.img.oversized", { evidence: `${img.getAttribute("src")} (${Math.round(statSync(file).size / 1024)} KB)` });
        return;
      }
    }
  },
};

export const scriptCheck = {
  name: "scripts",
  applies: { page: (page) => page.document.querySelectorAll("script[src]").length > 0 || "no_external_scripts" },
  rules: ["perf.js.first_load_budget", "perf.script.blocking"],
  page({ document }, ctx, { distDir }, add) {
    const scripts = new Set();
    for (const script of document.querySelectorAll("script[src]")) {
      const file = distFile(distDir, script.getAttribute("src"));
      if (file) scripts.add(file);
    }
    const scriptBytes = [...scripts].reduce((sum, file) => sum + gzipBytes(file), 0);
    if (scriptBytes > JS_BUDGET_GZIP_BYTES) add("perf.js.first_load_budget", { evidence: `${Math.round(scriptBytes / 1024)} KB gzip across ${scripts.size} scripts` });

    for (const script of document.querySelectorAll("script[src]")) {
      const src = script.getAttribute("src") || "";
      if (/^https?:\/\//.test(src) && !script.hasAttribute("async") && !script.hasAttribute("defer") && script.getAttribute("type") !== "module") {
        add("perf.script.blocking", { evidence: src });
      }
    }
  },
};

export const renderCheck = {
  name: "render",
  applies: { page: true },
  rules: ["perf.initial_opacity_zero", "perf.font.render_blocking"],
  page({ document }, ctx, artifact, add) {
    const root = contentRoot(document);
    const early = root ? [...root.querySelectorAll("*")].slice(0, 25) : [];
    const faded = early.find((node) => /(^|;)\s*opacity\s*:\s*0(\.0+)?\s*(;|$)/.test(node.getAttribute("style") || ""));
    if (faded) add("perf.initial_opacity_zero", { evidence: `<${faded.tagName.toLowerCase()}> ${textOf(faded).slice(0, 60)}` });

    for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
      if (/fonts\.googleapis\.com/.test(link.getAttribute("href") || "")) {
        add("perf.font.render_blocking", { evidence: link.getAttribute("href") });
        return;
      }
    }
  },
};

export const performanceChecks = [imageCheck, scriptCheck, renderCheck];
