import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../globals.css";
import { fontVariables } from "@/lib/fonts";
import { Toaster } from "@/components/ui/sonner";
import { SiteLayout } from "@/components/site-layout";
import { buildPageMetadata } from "@/seo/metadata";

export const metadata: Metadata = {
  ...buildPageMetadata({
    routeId: "home",
    lang: "en",
    defaults: {
      title: "ROADS: Roadside Obstruction Analysis and Detection System",
      description: "Civic obstruction field audit workspace",
    },
    file: "src/app/(root)/layout.tsx",
  }),
  icons: { icon: [{ url: "/favicon.ico", type: "image/x-icon" }] },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={fontVariables}>
      <body className="min-h-screen bg-paper text-ink font-sans antialiased">
        <SiteLayout>{children}</SiteLayout>
        <Toaster />
      </body>
    </html>
  );
}
