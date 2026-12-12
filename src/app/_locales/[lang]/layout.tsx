import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/app/globals.css";
import { SiteLayout } from "@/components/site-layout";
import { GoogleAnalytics } from "@/components/measurement/google-analytics";
import { GoogleAnalyticsHead } from "@/components/measurement/google-analytics-head";
import { EnterAnalytics } from "@/enter/analytics";
import { EnterPreviewInstrumentation } from "@/enter/preview-instrumentation";
import { getLanguageDirection, prefixedLngs } from "@/i18n/util";
import { resolveContext } from "@/seo/config";
import { defaultPageRobots } from "@/seo/site-indexable";

// One static HTML tree per language in i18n.config.json.
export function generateStaticParams() {
  return prefixedLngs.map((lang) => ({ lang }));
}

export const dynamicParams = false;

// Indexable by default: a page that skips buildPageMetadata is still published
// as `index` while the site itself is indexable. Site-wide restrictions
// (environment, origin, seo.config.json indexing, render policy) stay
// authoritative, and buildPageMetadata replaces `robots` for every page
// registered in src/seo/routes.ts so its canonical and hreflang always ship.
export const metadata: Metadata = {
  icons: { icon: [{ url: "/favicon.ico", type: "image/x-icon" }] },
  robots: defaultPageRobots(resolveContext()),
};

type LangLayoutProps = {
  children: ReactNode;
  params: Promise<{ lang: string }>;
};

export default async function LangLayout({ children, params }: LangLayoutProps) {
  const { lang } = await params;
  return (
    <html lang={lang} dir={getLanguageDirection(lang)}>
      <head>
        {/* IMPORTANT: DO NOT REMOVE — Enter preview instrumentation must stay first in <head>. */}
        <EnterPreviewInstrumentation lang={lang} />
        <GoogleAnalyticsHead />
      </head>
      <body className="flex min-h-screen flex-col">
        <SiteLayout>{children}</SiteLayout>
        <EnterAnalytics />
        <GoogleAnalytics />
      </body>
    </html>
  );
}
