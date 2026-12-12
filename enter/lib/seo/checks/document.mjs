// Document-level checks: readable content, language, robots, registration.

import { loadingPlaceholder, readableText, textOf } from "../dom.mjs";

export const contentCheck = {
  name: "content",
  applies: { page: ({ head }, ctx) =>
    (head.indexingIntent !== "noindex" && !(ctx.environment === "production" && head.noindex)) || "page_not_indexable" },
  rules: ["content.empty", "content.loading_only"],
  page(page, ctx, artifact, add) {
    if (!readableText(page.document)) add("content.empty");
    else if (loadingPlaceholder(page.document)) add("content.loading_only", { evidence: loadingPlaceholder(page.document) });
  },
};

// Copy and assets the template ships with. A site that still shows them was
// published before its own name, description and share image were set.
const TEMPLATE_HERO = "welcome to your blank app";
const TEMPLATE_COPY = ["your app name", "你的应用名称", "welcome to your blank app", "make any app yours with ease.", "轻松把任何 app 变成你的作品。"];
const TEMPLATE_SOCIAL_IMAGE = "https://coding-assets.oss-ap-southeast-1.aliyuncs.com/og-image.jpg";

/** Template copy still present in a page's identity fields, as "field: value" strings. */
export function templatePlaceholderText(head, document) {
  const found = [];
  const fields = [["title", head.title], ["description", head.description], ["og:title", head.ogTitle], ["og:description", head.ogDescription]];
  for (const heading of document.querySelectorAll("h1")) fields.push(["h1", textOf(heading)]);
  for (const [field, value] of fields) {
    const text = (value || "").toLowerCase();
    if (TEMPLATE_COPY.some((copy) => text.includes(copy))) found.push(`${field}: ${value.trim()}`);
  }
  return found;
}

/** True while the page still shows the template's own hero heading. */
export function templateHero(document) {
  return [...document.querySelectorAll("h1")].some((heading) => textOf(heading).toLowerCase().includes(TEMPLATE_HERO));
}

export const templatePlaceholderCheck = {
  name: "template-placeholder",
  applies: { page: true },
  rules: ["content.template_placeholder"],
  page({ head, document }, ctx, artifact, add) {
    const found = templatePlaceholderText(head, document);
    if (head.ogImage === TEMPLATE_SOCIAL_IMAGE) found.push("og:image: template default");
    if (found.length) add("content.template_placeholder", { evidence: found.join("; ") });
  },
};

export const languageCheck = {
  name: "language",
  applies: { page: true },
  rules: ["html.lang.missing", "html.lang.mismatch"],
  page({ head, locale }, ctx, artifact, add) {
    if (!head.lang) add("html.lang.missing");
    else if (locale && head.lang !== locale) add("html.lang.mismatch", { evidence: head.lang });
  },
};

export const robotsCheck = {
  name: "robots",
  applies: { page: true },
  rules: ["meta.robots.preview_indexable", "meta.robots.unexpected_noindex"],
  page({ head }, ctx, artifact, add) {
    if (ctx.environment !== "production" && !head.noindex) add("meta.robots.preview_indexable");
    if (ctx.environment === "production" && head.noindex && ctx.indexable) add("meta.robots.unexpected_noindex");
  },
};

/**
 * buildPageMetadata marks every registered page; the language entry page "/"
 * has its own metadata. The public root layout also identifies its homepage
 * when it is the only page and generateMetadata was omitted.
 */
export const registrationCheck = {
  name: "registration",
  applies: { site: (pages) => pages.some(page => page.head.routeId || (page.path === "/" && page.head.publicRoot)) || "route_markers_absent" },
  rules: ["route.unregistered"],
  site(pages, ctx, artifact, add) {
    for (const page of pages) {
      if (!page.isEntry && !page.head.routeId) add("route.unregistered", { page: page.path, file: page.file });
    }
  },
};

export const documentChecks = [contentCheck, templatePlaceholderCheck, languageCheck, robotsCheck, registrationCheck];
