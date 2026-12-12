// Build-time site context shared by enter/postbuild.mjs, enter/seo-check.mjs
// and enter/browser-check.mjs. Environment, origin and indexing come from
// ./site-env.mjs, the same implementation src/seo/config.ts uses.

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { normalizeOrigin, resolveSiteOrigin, siteEnvironment, siteIdentity, siteIndexingReasons } from "./site-env.mjs";
import { loadRenderPolicy } from "./render-policy.mjs";

export { normalizeOrigin };

// @next/env is Next's own loader; resolve it from Next so both always match.
const nextRequire = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const NEXT_ENV = nextRequire.resolve("@next/env");
const silent = { info() {}, error() {} };

/**
 * The environment `next build` saw for this project: process.env plus the
 * `.env*` files with Next's precedence (.env.production.local > .env.local >
 * .env.production > .env); real environment values win. process.env is left
 * unchanged, and a private loader instance is used because @next/env keeps a
 * process-wide snapshot of the first environment it sees.
 */
export function buildEnvironment(root = process.cwd()) {
  const before = { ...process.env };
  const cached = nextRequire.cache[NEXT_ENV];
  delete nextRequire.cache[NEXT_ENV];
  try {
    return { ...nextRequire(NEXT_ENV).loadEnvConfig(root, false, silent, true).combinedEnv };
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
    Object.assign(process.env, before);
    if (cached) nextRequire.cache[NEXT_ENV] = cached; else delete nextRequire.cache[NEXT_ENV];
  }
}

export function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Written by enter/postbuild.mjs: the environment and origin dist/ was built with. */
export const BUILD_CONTEXT_FILE = "reports/seo/build-context.json";

/**
 * Environment and origin of the existing dist/: the explicit ENTER_SITE_ENV
 * when set, otherwise what the last build recorded, so `pnpm seo:check` after
 * `pnpm build:prod` judges a production artifact as production.
 */
function artifactEnvironment(root, env, configOrigin) {
  const recorded = path.join(root, BUILD_CONTEXT_FILE);
  if (!env.ENTER_SITE_ENV && existsSync(recorded)) {
    const built = readJson(recorded);
    return {
      environment: siteEnvironment({ ENTER_SITE_ENV: built.environment }),
      origin: built.origin ?? null,
      originSource: built.origin_source ?? null,
      sourceCommit: built.source_commit ?? null,
    };
  }
  return envEnvironment(env, configOrigin);
}

/** Commit the platform built from (ENTER_SEO_COMMIT, set by the SEO scan); lets the panel tell a stale report apart. */
function sourceCommit(env) {
  const value = String(env.ENTER_SEO_COMMIT || "").trim();
  return /^[0-9a-f]{7,64}$/i.test(value) ? value.toLowerCase() : null;
}

function envEnvironment(env, configOrigin) {
  const environment = siteEnvironment(env);
  const { origin, source } = resolveSiteOrigin({ env, configOrigin, environment });
  return { environment, origin, originSource: source, sourceCommit: sourceCommit(env) };
}

/**
 * @param {{ root?: string, env?: NodeJS.ProcessEnv, fromBuild?: boolean }} [options]
 *   env: defaults to the environment the Next build saw (process.env plus `.env*` files);
 *   an explicit value is used as given.
 *   fromBuild: read the recorded build context when ENTER_SITE_ENV is unset (the checks);
 *   postbuild passes false because it defines that context.
 */
export function loadSiteContext({ root = process.cwd(), env = buildEnvironment(root), fromBuild = true } = {}) {
  const seo = readJson(path.join(root, "seo.config.json"));
  const i18n = readJson(path.join(root, "i18n.config.json"));
  const { environment, origin, originSource, sourceCommit: commit } = fromBuild ? artifactEnvironment(root, env, seo.site?.origin) : envEnvironment(env, seo.site?.origin);
  const renderPolicy = loadRenderPolicy(root);
  const siteIndexing = seo.indexing === "noindex" || renderPolicy?.seo === false || renderPolicy?.visibility === "private" ? "noindex" : "index";

  const ai = { search: true, ai_input: true, ai_train: false, llms_txt: false, ...(seo.ai || {}) };
  const languages = (i18n.languages || []).map((language) => language.code);
  return {
    root,
    seo,
    ai,
    environment,
    origin,
    originSource,
    ...(env.ENTER_SEO_DEFAULT_DOMAIN === "1" ? { defaultDomain: true } : {}),
    sourceCommit: commit ?? null,
    languages,
    fallbackLanguage: i18n.fallbackLng,
    defaultLocaleAtRoot: i18n.defaultLocaleAtRoot === true,
    renderPolicy,
    siteIndexing,
    indexable: siteIndexingReasons({ environment, origin, indexing: siteIndexing }).length === 0,
  };
}

/** Localized site identity (the same merge src/seo/resolve.ts uses). */
export function siteForLocale(ctx, locale) {
  return siteIdentity(ctx.seo.site, locale);
}
