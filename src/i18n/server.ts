// Server-side translations, evaluated at build time for every locale page.
// Server components call `getT(lang)`; client components receive the same
// dictionary through <I18nProvider> and keep using useTranslation().

import { createInstance, type TFunction } from "i18next";
import { fallbackLng, localeRouting, normalizeLanguage, supportedLngs } from "./util";

export type Dictionary = Record<string, string>;

export function isSupportedLanguage(value: string): boolean {
  return supportedLngs.includes(value);
}

/** Loads public/locales/{lang}.json; unknown languages resolve to the fallback. */
export async function getDictionary(lang: string): Promise<Dictionary> {
  const code = normalizeLanguage(lang) ?? fallbackLng;
  const dictionary = (await import(`../../public/locales/${code}.json`)).default as Dictionary;
  if (code === fallbackLng) return dictionary;
  const fallback = (await import(`../../public/locales/${fallbackLng}.json`)).default as Dictionary;
  if (localeRouting.defaultLocaleAtRoot) {
    const missing = Object.keys(fallback).filter(key => typeof dictionary[key] !== "string" || !dictionary[key].trim());
    if (missing.length) throw new Error(`public/locales/${code}.json is missing translations: ${missing.join(", ")}`);
    return dictionary;
  }
  return { ...fallback, ...dictionary };
}

export async function getT(lang: string): Promise<TFunction> {
  const instance = createInstance();
  await instance.init({
    lng: lang,
    fallbackLng,
    resources: { [lang]: { translation: await getDictionary(lang) } },
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
    initAsync: false,
    showSupportNotice: false,
    parseMissingKeyHandler: (key) => {
      if (key.startsWith("seo.")) {
        throw new Error(`\npublic/locales/${normalizeLanguage(lang) ?? fallbackLng}.json:1:1: error [content.untranslated_key] Missing SEO translation "${key}" for ${lang}. Add real page copy, then rebuild.`);
      }
      return key;
    },
  });
  return instance.t;
}
