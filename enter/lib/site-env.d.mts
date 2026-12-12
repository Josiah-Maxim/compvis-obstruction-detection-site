export type SiteEnvironment = "development" | "preview" | "production";
export type OriginSource = "platform" | "seo_config" | "verify" | "platform_default";

export type SiteEnv = {
  ENTER_SITE_ENV?: string;
  ENTER_SITE_ORIGIN?: string;
  ENTER_SEO_VERIFY?: string;
  CLOUDFLARE_PROJECT_NAME?: string;
};

export declare const PLATFORM_PUBLISH_SUFFIX: string;
export declare const VERIFY_ORIGIN: string;
export declare function normalizeOrigin(value: string | null | undefined): string | null;
export declare function siteEnvironment(env?: SiteEnv): SiteEnvironment;
export declare function resolveSiteOrigin(options?: {
  env?: SiteEnv;
  configOrigin?: string | null;
  environment?: SiteEnvironment;
}): { origin: string | null; source: OriginSource | null };
export declare function siteIndexingReasons(input: {
  environment: SiteEnvironment;
  origin: string | null;
  indexing: "index" | "noindex";
}): string[];
export declare function missingProductionOrigin(input: {
  environment: SiteEnvironment;
  origin: string | null;
  indexing: "index" | "noindex";
}): string | null;
export type LocaleRouting = { fallbackLanguage?: string; defaultLocaleAtRoot?: boolean };
export declare function formatPagePath(pathname: string, trailingSlash?: boolean): string;
export declare function appPagePath(language: string, pathname: string, routing?: LocaleRouting): string;
export declare function prefixedLanguages(routing: LocaleRouting & { languages: readonly string[] }): readonly string[];
export declare function markdownUrlPath(pagePath: string): string;
export declare function siteIdentity<T extends { locales?: Record<string, object> }>(
  site: T,
  locale: string,
): Omit<T, "locales"> & NonNullable<T["locales"]>[string];
