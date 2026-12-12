// Rule catalogue: rule id -> [level, category, owner, summary]. Rule ids are
// shared with the Agent skills in .enter/skills (enter-seo-*.md): a fix is done
// when the same rule passes again. Levels follow the RFC: blocker > error >
// warning > info. Each id is emitted by exactly one check in ./checks or by
// the browser checks (BROWSER_RULES in ../browser-metrics.mjs).

/** Bumped whenever rules or scoring change; reported as `generator.version`. */
export const SEO_CHECKER_VERSION = 10;

export const RULES = {
  "content.empty": ["blocker", "technical", "project_code", "The prerendered HTML has no readable text in <main>."],
  "content.loading_only": ["blocker", "technical", "project_code", "The prerendered HTML shows only a loading placeholder in <main>; the real content is fetched in the browser, so crawlers and AI readers never see it."],
  "content.template_placeholder": ["error", "quality", "project_code", "Title, description, <h1> or social image still shows the template's placeholder (\"Your App Name\", \"Welcome to your blank app\", the default share image); replace it in seo.config.json and public/locales with the site's real copy."],
  "route.unregistered": ["warning", "technical", "project_code", "Page does not call buildPageMetadata (register it in src/seo/routes.ts); it inherits the layout default, so it ships without a canonical and stays out of the sitemap."],
  "meta.canonical.missing": ["error", "technical", "platform", "Indexable page has no canonical URL."],
  "meta.canonical.cross_origin": ["blocker", "technical", "platform", "Canonical URL points to a different origin than the site."],
  "meta.canonical.mismatch": ["warning", "technical", "project_code", "Canonical URL path differs from the page path."],
  "meta.robots.preview_indexable": ["error", "technical", "platform", "Non-production build is indexable (missing noindex)."],
  "meta.robots.unexpected_noindex": ["info", "technical", "project_code", "Production page is noindex (restricted route or override); confirm it should stay out of search."],
  "html.lang.missing": ["error", "technical", "project_code", "<html> has no lang attribute."],
  "html.lang.mismatch": ["warning", "technical", "project_code", "<html lang> does not match the locale in the URL."],
  "meta.hreflang.incomplete": ["warning", "technical", "project_code", "hreflang alternates do not cover every configured language."],
  "meta.hreflang.not_reciprocal": ["warning", "technical", "project_code", "An hreflang alternate does not link back to this page; search engines ignore one-way hreflang."],
  "site.origin.missing": ["error", "technical", "platform", "Production build has no site origin; canonical and sitemap cannot be absolute."],
  "site.origin.fallback": ["warning", "technical", "platform", "The site uses the default Enter domain. Configure a custom domain in domain settings."],
  "site.origin.verify": ["info", "technical", "platform", "Checked with the placeholder origin of `pnpm seo:verify`; the published site uses the platform's primary domain."],
  "site.sitemap.missing": ["error", "technical", "project_code", "sitemap.xml is missing."],
  "site.sitemap.unknown_url": ["warning", "technical", "project_code", "sitemap.xml lists a URL that was not exported."],
  "site.sitemap.page_missing": ["warning", "technical", "project_code", "An indexable page is missing from sitemap.xml (register it in src/seo/routes.ts)."],
  "site.robots.missing": ["error", "technical", "project_code", "robots.txt is missing."],
  "site.robots.sitemap_line": ["warning", "technical", "project_code", "robots.txt has no Sitemap line."],
  "site.name.content": ["warning", "quality", "project_code", "Site name in seo.config.json (site.name or site.locales.<lang>.name) is empty, still the template placeholder, or contains a copy marker (Copy/副本/复制/拷贝/(1)); set the real product name from the user's request, and ask the user if it is unknown."],
  "site.name.length": ["info", "quality", "project_code", "Site name in seo.config.json is shorter than 2 or longer than 30 characters; search results and link cards may truncate it."],
  "site.description.content": ["warning", "quality", "project_code", "Default site description in seo.config.json (site.description or site.locales.<lang>.description) is empty or still the template placeholder; describe the real product in one sentence that names it."],
  "site.description.length": ["info", "quality", "project_code", "Default site description in seo.config.json is shorter than 50 or longer than 160 characters."],
  "site.description.missing_name": ["info", "quality", "project_code", "Default site description in seo.config.json does not mention the site name."],
  "site.not_found.missing": ["blocker", "technical", "project_code", "404.html is missing; unknown URLs would answer 200 with the home page."],
  "content.untranslated_key": ["error", "quality", "project_code", "Title, description, social card or <h1> shows a raw translation key (e.g. seo.home.title); the key is missing from public/locales."],
  "meta.title.missing": ["error", "quality", "project_code", "Page has no <title>."],
  "meta.title.duplicate": ["warning", "quality", "project_code", "Several pages share the same title."],
  "meta.title.length": ["info", "quality", "project_code", "Title is shorter than 10 or longer than 60 characters."],
  "meta.description.missing": ["warning", "quality", "project_code", "Page has no meta description."],
  "meta.description.duplicate": ["warning", "quality", "project_code", "Several pages share the same description."],
  "meta.description.length": ["info", "quality", "project_code", "Description is shorter than 50 or longer than 160 characters."],
  "meta.og.incomplete": ["warning", "quality", "project_code", "Open Graph title, description or url is missing."],
  "meta.og.image_missing": ["warning", "quality", "project_code", "No social image (og:image); link previews show no picture."],
  "semantic.h1.missing": ["warning", "quality", "project_code", "Page has no <h1>."],
  "semantic.h1.multiple": ["warning", "quality", "project_code", "Page has more than one <h1>."],
  "semantic.heading.skip": ["info", "quality", "project_code", "Heading levels skip a level (e.g. h1 -> h3)."],
  "semantic.main.missing": ["warning", "quality", "project_code", "Page has no <main> landmark."],
  "semantic.img.alt_missing": ["warning", "quality", "project_code", "Image without an alt attribute (use alt=\"\" for decorative images)."],
  "semantic.link.no_href": ["warning", "quality", "project_code", "Link (<a>) without href; crawlers cannot follow it."],
  "semantic.skip_link.missing": ["info", "quality", "project_code", "No skip link to the main content before the navigation (keyboard users must tab through the header)."],
  "semantic.section.no_heading": ["info", "quality", "project_code", "A <section> has no heading or accessible name; give it an <h2> or aria-label so it is a named region."],
  "semantic.list.repeated_blocks": ["info", "quality", "project_code", "Three or more identical sibling blocks are not a list; use <ul><li> so assistive tech and AI readers see the group."],
  "semantic.lang_links.missing": ["warning", "quality", "project_code", "Multilingual page has no <a hreflang> link to one of the other languages; crawlers and AI readers cannot reach it."],
  "runtime.response.failed": ["error", "technical", "project_code", "A sampled runtime response could not be assessed (HTTP status, redirect, non-HTML, timeout or size bound)."],
  "runtime.social.incomplete": ["error", "quality", "project_code", "A link-preview response is missing title, description, Open Graph title/description or Twitter title/description/card."],
  "runtime.hydration_error": ["error", "technical", "project_code", "React reported a hydration mismatch; the prerendered HTML and the client render differ."],
  "runtime.js_error": ["error", "technical", "project_code", "An uncaught JavaScript error occurred while the page loaded."],
  "runtime.resource_failed": ["warning", "technical", "project_code", "A same-origin resource failed to load (HTTP 4xx/5xx)."],
  "ai.markdown.missing": ["error", "ai", "platform", "Markdown twin for AI readers was not generated."],
  "ai.markdown.empty": ["error", "ai", "project_code", "Markdown twin has no body content."],
  "ai.markdown.noindex_twin": ["error", "ai", "project_code", "A noindex page has a public Markdown twin; HTML and Markdown must follow the same indexing policy."],
  "ai.content_signal.missing": ["warning", "ai", "platform", "_headers has no Content-Signal for AI usage preferences."],
  "ai.llms_txt.disabled": ["info", "ai", "project_code", "llms.txt is disabled (optional; enable with seo.config.json ai.llms_txt)."],
  "structured_data.syntax": ["error", "ai", "project_code", "JSON-LD block is not valid JSON."],
  "structured_data.type_missing": ["error", "ai", "project_code", "JSON-LD block has no @context or @type."],
  "structured_data.content_mismatch": ["warning", "ai", "project_code", "Structured data names something the page does not show; JSON-LD may only describe visible content."],
  "structured_data.eligibility": ["info", "ai", "project_code", "Structured data lacks properties Google requires for this rich result type; it stays valid but is not eligible."],
  "perf.initial_opacity_zero": ["error", "performance", "project_code", "Above-the-fold element starts with opacity:0; LCP waits for JavaScript."],
  "perf.img.dimensions_missing": ["warning", "performance", "project_code", "Image without width/height; causes layout shift (CLS)."],
  "perf.font.render_blocking": ["warning", "performance", "project_code", "Render-blocking web font stylesheet; use next/font/local with committed font files."],
  "perf.js.first_load_budget": ["warning", "performance", "project_code", "Scripts referenced by the page exceed the first-load budget (gzip); split code or defer heavy libraries."],
  "perf.img.lazy_above_fold": ["warning", "performance", "project_code", "The first image is lazy-loaded; the LCP image should load eagerly."],
  "perf.img.priority_missing": ["info", "performance", "project_code", "The first image has no fetchpriority=\"high\" (next/image priority); LCP may start late."],
  "perf.img.lazy_missing": ["info", "performance", "project_code", "An image below the first two has no loading=\"lazy\"."],
  "perf.img.oversized": ["warning", "performance", "project_code", "Local image is larger than 400 KB; compress or resize it."],
  "perf.lab.lcp": ["warning", "performance", "project_code", "Largest Contentful Paint is above the 2.5 s good threshold in the throttled lab run."],
  "perf.lab.cls": ["warning", "performance", "project_code", "Cumulative Layout Shift is above the 0.1 good threshold in the lab run."],
  "perf.lab.long_tasks": ["warning", "performance", "project_code", "Main-thread blocking time is above 300 ms in the throttled lab run (INP risk)."],
  "perf.script.blocking": ["warning", "performance", "project_code", "Synchronous third-party script in the document."],
};

/**
 * Defects that always fail a build (enter/lib/seo/gate.mjs), in preview and in
 * production: each one ships a public page search engines cannot use, and each
 * has a fix in project code. Everything else stays a report finding.
 */
export const BUILD_GATE_RULES = ["content.untranslated_key", "content.empty", "content.loading_only", "content.template_placeholder", "route.unregistered"];

export const LEVELS = ["blocker", "error", "warning", "info"];
export const LEVEL_ORDER = { blocker: 0, error: 1, warning: 2, info: 3 };

/** Builds an issue from the catalogue; `details` adds page, file, evidence. */
export function makeIssue(ruleId, details = {}) {
  const rule = RULES[ruleId];
  if (!rule) throw new Error(`Unknown SEO rule "${ruleId}"`);
  const [level, category, owner, message] = rule;
  return { rule_id: ruleId, level, category, owner, message, ...details };
}

/** Most severe first, then by rule id; stable for equal keys. */
export function sortIssues(issues) {
  return [...issues].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.rule_id.localeCompare(b.rule_id));
}

export function summarize(issues) {
  return Object.fromEntries(LEVELS.map((level) => [level, issues.filter((item) => item.level === level).length]));
}
