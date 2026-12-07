"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import { fallbackLng, languagePath } from "@/i18n/util";

// Rendered when a page under /[lang] calls notFound().
export default function LocalizedNotFound() {
  const { t, i18n } = useTranslation();

  return (
    <section className="flex flex-1 items-center justify-center bg-gray-100 px-6 py-24">
      <div className="text-center">
        <h1 className="mb-4 text-4xl font-bold">404</h1>
        <p className="mb-4 text-xl text-gray-600">{t("notFound.title")}</p>
        <Link href={languagePath(i18n.language ?? fallbackLng, "/")} className="text-blue-600 underline hover:text-blue-800">
          {t("notFound.actions.backHome")}
        </Link>
      </div>
    </section>
  );
}
