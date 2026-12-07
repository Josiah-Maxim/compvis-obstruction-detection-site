import { AuditApp } from "@/components/audit/audit-app";
import { getT } from "@/i18n/server";
import { buildPageMetadata } from "@/seo/metadata";

type PageProps = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: PageProps) {
  const { lang } = await params;
  const t = await getT(lang);
  return buildPageMetadata({
    routeId: "home",
    lang,
    defaults: { title: t("seo.home.title"), description: t("seo.home.description") },
    file: "src/app/[lang]/page.tsx",
  });
}

export default async function HomePage({ params }: PageProps) {
  await params;
  return <AuditApp />;
}
