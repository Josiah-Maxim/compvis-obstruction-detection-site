// Preview instrumentation for the Enter editor (error capture, visual-editor
// bridge, HMR build signals) plus the page list for the editor's route picker
// (`window.__routers__`). Rendered first in <head> on dev servers and preview
// builds; production builds render nothing.
// IMPORTANT: keep <EnterPreviewInstrumentation /> in every root layout.

import { previewInstrumentationScript } from "../../enter/preview/instrumentation.mjs";
import { localeRouting } from "@/i18n/util";
import { previewRoutes } from "@/seo/registry";

type EnterPreviewInstrumentationProps = {
  /** Language whose pages the route picker lists. */
  lang: string;
};

export async function EnterPreviewInstrumentation({ lang }: EnterPreviewInstrumentationProps) {
  if (process.env.ENTER_SITE_ENV === "production") return null;
  const routers = JSON.stringify(await previewRoutes(lang, localeRouting)).replace(/</g, "\\u003c");
  return (
    <>
      <script id="enter-preview-instrumentation" dangerouslySetInnerHTML={{ __html: previewInstrumentationScript }} />
      <script id="enter-preview-routes" dangerouslySetInnerHTML={{ __html: `window.__routers__=${routers};` }} />
    </>
  );
}
