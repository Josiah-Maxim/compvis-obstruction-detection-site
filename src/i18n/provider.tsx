"use client";

// Gives client components a synchronous i18next instance for the page's
// locale, so text is present in the prerendered HTML and on first paint.

import { createInstance } from "i18next";
import { useState, type ReactNode } from "react";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { fallbackLng } from "./util";

type I18nProviderProps = {
  lang: string;
  dictionary: Record<string, string>;
  children: ReactNode;
};

export function I18nProvider({ lang, dictionary, children }: I18nProviderProps) {
  const [i18n] = useState(() => {
    const instance = createInstance();
    void instance.use(initReactI18next).init({
      lng: lang,
      fallbackLng,
      resources: { [lang]: { translation: dictionary } },
      keySeparator: false,
      nsSeparator: false,
      interpolation: { escapeValue: false },
      react: { useSuspense: false },
      initAsync: false,
      showSupportNotice: false,
    });
    return instance;
  });

  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}
