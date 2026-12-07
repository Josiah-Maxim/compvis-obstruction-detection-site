// Pure helpers for the language switcher. No imports from the i18n manifest so
// they run under `node --test`; callers pass the languages in.

import { appPagePath, prefixedLanguages, type LocaleRouting } from "../../enter/lib/site-env.mjs";

export type LanguageLink = {
  code: string;
  label: string;
  /** Same page in this language: /en/about/ -> /zh-CN/about/. */
  href: string;
  current: boolean;
};

/** Swaps the locale prefix of the current URL; every language is its own static document. */
export function switchLanguagePath(pathname: string, language: string, supported: readonly string[], routing: LocaleRouting = {}): string {
  const segments = pathname.split("/");
  const prefixed = prefixedLanguages({ ...routing, languages: supported });
  const contentPath = prefixed.includes(segments[1])
    ? `/${segments.slice(2).join("/")}`
    : routing.defaultLocaleAtRoot ? pathname : "/";
  return appPagePath(language, contentPath, routing);
}

export function buildLanguageLinks(
  pathname: string,
  currentLanguage: string,
  options: ReadonlyArray<{ value: string; label: string }>,
  routing?: LocaleRouting,
): LanguageLink[] {
  const supported = options.map((option) => option.value);
  return options.map((option) => ({
    code: option.value,
    label: option.label,
    href: switchLanguagePath(pathname, option.value, supported, routing),
    current: option.value === currentLanguage,
  }));
}
