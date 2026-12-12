// Structured data checks, reported as three independent results (RFC 6.3.2):
// syntax (valid JSON-LD with @context/@type), content (the data names things
// the page shows) and eligibility (Google's required properties per type).
// Eligibility is informational: valid data that is not eligible stays healthy.

import { normalizeText, visibleText } from "../dom.mjs";

/** The property naming the entity, for types that describe the page's own content. */
const NAMING_PROPERTY = {
  Article: "headline",
  BlogPosting: "headline",
  NewsArticle: "headline",
  Product: "name",
  Event: "name",
  Recipe: "name",
  Course: "name",
  LocalBusiness: "name",
};

/** Required properties for Google rich results; each group is satisfied by any one of its properties. */
const REQUIRED = {
  Product: [["name"], ["offers", "review", "aggregateRating"]],
  Event: [["name"], ["startDate"], ["location"]],
  Recipe: [["name"], ["image"]],
  LocalBusiness: [["name"], ["address"]],
  FAQPage: [["mainEntity"]],
  BreadcrumbList: [["itemListElement"]],
};

const MATCH_PREFIX = 80;

function own(map, key) {
  return Object.hasOwn(map, key) ? map[key] : undefined;
}

function typesOf(item) {
  const type = item["@type"];
  return (Array.isArray(type) ? type : [type]).filter((value) => typeof value === "string");
}

function present(value) {
  if (value === undefined || value === null || value === "") return false;
  return !Array.isArray(value) || value.length > 0;
}

function namedValues(item) {
  const values = [];
  for (const type of typesOf(item)) {
    const property = own(NAMING_PROPERTY, type);
    if (property && typeof item[property] === "string") values.push(item[property]);
    if (type === "FAQPage") {
      for (const question of [].concat(item.mainEntity || [])) {
        if (question && typeof question.name === "string") values.push(question.name);
      }
    }
  }
  return values;
}

function missingGroups(item) {
  const missing = [];
  for (const type of typesOf(item)) {
    for (const group of own(REQUIRED, type) || []) {
      if (!group.some((property) => present(item[property]))) missing.push(`${type}.${group.join("|")}`);
    }
    if (type === "BreadcrumbList" && present(item.itemListElement) && [].concat(item.itemListElement).length < 2) {
      missing.push("BreadcrumbList.itemListElement>=2");
    }
  }
  return missing;
}

export const structuredDataCheck = {
  name: "structured-data",
  applies: { page: (page) => page.head.jsonLd.length > 0 || "no_structured_data" },
  rules: ["structured_data.syntax", "structured_data.type_missing", "structured_data.content_mismatch", "structured_data.eligibility"],
  page({ head, document }, ctx, artifact, add) {
    let pageText = null;
    for (const raw of head.jsonLd) {
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        add("structured_data.syntax", { evidence: raw.slice(0, 80) });
        continue;
      }
      const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
      const isArray = Array.isArray(data);
      const root = isArray ? null : data;
      const items = isArray ? data : object(root) && root["@graph"] ? root["@graph"] : [root];
      const hasContext = isArray ? items.some((item) => object(item) && item["@context"]) : object(root) && Boolean(root["@context"]);
      if (!hasContext || !Array.isArray(items) || items.length === 0 || items.some((item) => !object(item) || !item["@type"])) {
        add("structured_data.type_missing");
        continue;
      }
      for (const item of items) {
        for (const value of namedValues(item)) {
          pageText ??= normalizeText(visibleText(document));
          if (!pageText.includes(normalizeText(value).slice(0, MATCH_PREFIX))) {
            add("structured_data.content_mismatch", { evidence: `${typesOf(item).join("/")}: ${value.slice(0, 80)}` });
          }
        }
        const missing = missingGroups(item);
        if (missing.length) add("structured_data.eligibility", { evidence: missing.join(", ") });
      }
    }
  },
};

export const structuredDataChecks = [structuredDataCheck];
