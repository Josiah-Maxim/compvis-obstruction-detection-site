// HTML -> Markdown for AI readers. Converts the page's main content (falling
// back to <body>) and keeps headings, lists, links, images, tables, quotes
// and code. Navigation chrome, scripts and hidden nodes are dropped.

import { renderPolicyAllowsSeo } from "./render-policy-values.mjs";

const DROP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "CANVAS", "IFRAME", "SELECT", "BUTTON", "FORM", "INPUT", "TEXTAREA"]);
const CHROME = new Set(["NAV", "HEADER", "FOOTER", "ASIDE"]);
const BLOCK = new Set([
  "P", "DIV", "SECTION", "ARTICLE", "MAIN", "UL", "OL", "LI", "H1", "H2", "H3", "H4", "H5", "H6",
  "BLOCKQUOTE", "PRE", "TABLE", "HR", "FIGURE", "FIGCAPTION", "DL", "DT", "DD", "ADDRESS", "DETAILS", "SUMMARY",
]);

function isHidden(node) {
  return node.hasAttribute?.("hidden") || node.getAttribute?.("aria-hidden") === "true";
}

function absolutize(url, origin) {
  if (!url) return "";
  if (/^(https?:|mailto:|tel:|#)/i.test(url)) return url;
  if (!origin) return url;
  return `${origin}${url.startsWith("/") ? "" : "/"}${url}`;
}

function escapeInline(text) {
  return text.replace(/([\\`*_[\]])/g, "\\$1");
}

function collapse(text) {
  return text.replace(/[ \t\r\n\f]+/g, " ");
}

function inline(node, ctx) {
  let out = "";
  for (const child of node.childNodes) {
    if (child.nodeType === 3) {
      out += escapeInline(collapse(child.textContent || ""));
      continue;
    }
    if (child.nodeType !== 1 || DROP.has(child.tagName) || isHidden(child)) continue;
    const tag = child.tagName;
    if (tag === "BR") out += "  \n";
    else if (tag === "STRONG" || tag === "B") out += wrap(inline(child, ctx), "**");
    else if (tag === "EM" || tag === "I") out += wrap(inline(child, ctx), "*");
    else if (tag === "CODE") out += `\`${(child.textContent || "").replace(/`/g, "\\`")}\``;
    else if (tag === "A") {
      const text = inline(child, ctx).trim();
      const href = absolutize(child.getAttribute("href"), ctx.origin);
      out += href && text ? `[${text}](${href})` : text;
    } else if (tag === "IMG") {
      const alt = escapeInline(child.getAttribute("alt") || "");
      const src = absolutize(child.getAttribute("src"), ctx.origin);
      if (src && !src.startsWith("data:")) out += `![${alt}](${src})`;
    } else if (BLOCK.has(tag)) out += ` ${blocks(child, ctx).join(" ")} `;
    else out += inline(child, ctx);
  }
  return out;
}

function wrap(text, mark) {
  const trimmed = text.trim();
  return trimmed ? `${mark}${trimmed}${mark}` : "";
}

function list(node, ctx, depth) {
  const lines = [];
  let index = 1;
  for (const item of node.children) {
    if (item.tagName !== "LI" || isHidden(item)) continue;
    const marker = node.tagName === "OL" ? `${index++}.` : "-";
    const nested = [];
    const own = [];
    for (const child of item.childNodes) {
      if (child.nodeType === 1 && (child.tagName === "UL" || child.tagName === "OL")) nested.push(...list(child, ctx, depth + 1));
      else if (child.nodeType === 1) own.push(child.tagName && BLOCK.has(child.tagName) ? blocks(child, ctx).join(" ") : inline({ childNodes: [child] }, ctx));
      else own.push(escapeInline(collapse(child.textContent || "")));
    }
    const text = own.join("").replace(/\s+/g, " ").trim();
    if (text) lines.push(`${"  ".repeat(depth)}${marker} ${text}`);
    lines.push(...nested);
  }
  return lines;
}

function table(node, ctx) {
  const rows = [...node.querySelectorAll("tr")].map((row) =>
    [...row.children].map((cell) => inline(cell, ctx).replace(/\|/g, "\\|").replace(/\s+/g, " ").trim()),
  );
  if (rows.length === 0) return "";
  const width = Math.max(...rows.map((row) => row.length));
  const pad = (row) => [...row, ...Array(width - row.length).fill("")];
  const [head, ...body] = rows.map(pad);
  return [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...body.map((row) => `| ${row.join(" | ")} |`)].join("\n");
}

function blocks(node, ctx) {
  const out = [];
  let buffer = "";
  const flush = () => {
    const text = buffer.replace(/[ \t]+/g, " ").trim();
    if (text) out.push(text);
    buffer = "";
  };
  for (const child of node.childNodes) {
    if (child.nodeType === 3) {
      buffer += escapeInline(collapse(child.textContent || ""));
      continue;
    }
    if (child.nodeType !== 1 || DROP.has(child.tagName) || isHidden(child)) continue;
    if (ctx.dropChrome && CHROME.has(child.tagName)) continue;
    const tag = child.tagName;
    if (!BLOCK.has(tag)) {
      buffer += inline({ childNodes: [child] }, ctx);
      continue;
    }
    flush();
    if (/^H[1-6]$/.test(tag)) {
      const text = inline(child, ctx).replace(/\s+/g, " ").trim();
      if (text) out.push(`${"#".repeat(Number(tag[1]))} ${text}`);
    } else if (tag === "UL" || tag === "OL") {
      const lines = list(child, ctx, 0);
      if (lines.length) out.push(lines.join("\n"));
    } else if (tag === "PRE") {
      out.push(`\`\`\`\n${(child.textContent || "").replace(/\n$/, "")}\n\`\`\``);
    } else if (tag === "BLOCKQUOTE") {
      const inner = blocks(child, ctx).join("\n\n");
      if (inner) out.push(inner.split("\n").map((line) => `> ${line}`).join("\n"));
    } else if (tag === "TABLE") {
      const rendered = table(child, ctx);
      if (rendered) out.push(rendered);
    } else if (tag === "HR") {
      out.push("---");
    } else {
      out.push(...blocks(child, ctx));
    }
  }
  flush();
  return out;
}

function yamlString(value) {
  return JSON.stringify(String(value));
}

/**
 * @param {Document} document parsed page
 * @param {{ origin: string|null, head: ReturnType<import("./pages.mjs").readHead> }} options
 */
export function pageToMarkdown(document, { origin, head }) {
  const main = document.querySelector("main");
  const root = main || document.body;
  const body = root ? blocks(root, { origin, dropChrome: !main }).join("\n\n") : "";

  const frontmatter = [
    "---",
    `title: ${yamlString(head.title)}`,
    head.description ? `description: ${yamlString(head.description)}` : null,
    head.ogImage ? `image: ${yamlString(head.ogImage)}` : null,
    head.canonical ? `url: ${yamlString(head.canonical)}` : null,
    head.lang ? `lang: ${yamlString(head.lang)}` : null,
    "---",
  ].filter(Boolean);

  const structured = head.jsonLd
    .map((raw) => {
      try {
        return `\`\`\`json\n${JSON.stringify(JSON.parse(raw), null, 2)}\n\`\`\``;
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  return `${[frontmatter.join("\n"), body, ...structured].filter(Boolean).join("\n\n")}\n`;
}

/** Body text after frontmatter and JSON-LD fences; empty means nothing readable. */
export function markdownBody(markdown) {
  return markdown
    .replace(/^---[\s\S]*?---\n?/, "")
    .replace(/```json[\s\S]*?```/g, "")
    .trim();
}

// Preview can inspect a public page's twin even when the environment marks all
// HTML noindex. Explicit route and site restrictions apply in every environment.
export function wantsMarkdownTwin(head, ctx, pathname) {
  if (!renderPolicyAllowsSeo(ctx.renderPolicy, pathname) || ctx.siteIndexing === "noindex") return false;
  if (ctx.environment === "production") return ctx.indexable && !head.noindex;
  return ctx.seo?.route_overrides?.[head.routeId]?.[head.lang]?.indexing !== "noindex";
}
