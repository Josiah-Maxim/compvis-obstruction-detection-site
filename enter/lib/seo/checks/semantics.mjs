// Semantic HTML checks: headings, landmarks, images, links, named regions.

import { attr } from "../../pages.mjs";
import { contentRoot, hasName, repeatedBlocks, textOf } from "../dom.mjs";

export const headingCheck = {
  name: "headings",
  applies: { page: true },
  rules: ["semantic.h1.missing", "semantic.h1.multiple", "semantic.heading.skip"],
  page({ document }, ctx, artifact, add) {
    const h1 = document.querySelectorAll("h1").length;
    if (h1 === 0) add("semantic.h1.missing");
    if (h1 > 1) add("semantic.h1.multiple", { evidence: String(h1) });
    let previous = 0;
    for (const heading of document.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
      const level = Number(heading.tagName[1]);
      if (previous && level > previous + 1) {
        add("semantic.heading.skip", { evidence: `h${previous} -> h${level}: ${textOf(heading).slice(0, 60)}` });
        return;
      }
      previous = level;
    }
  },
};

export const landmarkCheck = {
  name: "landmarks",
  applies: { page: true },
  rules: ["semantic.main.missing"],
  page({ document }, ctx, artifact, add) {
    if (!document.querySelector("main")) add("semantic.main.missing");
  },
};

export const imageAltCheck = {
  name: "image-alt",
  applies: { page: (page) => page.document.querySelectorAll("img").length > 0 || "no_images" },
  rules: ["semantic.img.alt_missing"],
  page({ document }, ctx, artifact, add) {
    for (const img of document.querySelectorAll("img")) {
      if (!img.hasAttribute("alt")) add("semantic.img.alt_missing", { evidence: img.getAttribute("src") });
    }
  },
};

export const linkCheck = {
  name: "links",
  applies: { page: (page, ctx) => (page.document.querySelectorAll("a").length > 0 || (page.locale && ctx.languages.length > 1)) || "no_links" },
  rules: ["semantic.link.no_href", "semantic.lang_links.missing"],
  page({ document, locale }, ctx, artifact, add) {
    for (const anchor of document.querySelectorAll("a")) {
      if (!anchor.hasAttribute("href")) add("semantic.link.no_href", { evidence: textOf(anchor).slice(0, 60) });
    }
    if (!locale || ctx.languages.length < 2) return;
    const linked = new Set([...document.querySelectorAll("a")].filter((anchor) => attr(anchor, "href")).map((anchor) => attr(anchor, "hreflang")));
    const unlinked = ctx.languages.filter((language) => language !== locale && !linked.has(language));
    if (unlinked.length) add("semantic.lang_links.missing", { evidence: unlinked.join(",") });
  },
};

export const regionCheck = {
  name: "regions",
  applies: { page: (page) => !page.isEntry || "language_entry_page" },
  rules: ["semantic.skip_link.missing", "semantic.section.no_heading", "semantic.list.repeated_blocks"],
  page({ document, isEntry }, ctx, artifact, add) {
    if (isEntry) return;
    const firstLink = document.querySelector("body a[href]");
    const target = attr(firstLink, "href");
    const skipOk = target && target.startsWith("#") && target.length > 1 && document.getElementById(target.slice(1));
    if (!skipOk) add("semantic.skip_link.missing");

    const unnamed = [...document.querySelectorAll("section")].find((section) => !hasName(section));
    if (unnamed) add("semantic.section.no_heading", { evidence: textOf(unnamed).slice(0, 60) });

    const repeated = repeatedBlocks(contentRoot(document));
    if (repeated) add("semantic.list.repeated_blocks", { evidence: repeated });
  },
};

export const semanticChecks = [headingCheck, landmarkCheck, imageAltCheck, linkCheck, regionCheck];
