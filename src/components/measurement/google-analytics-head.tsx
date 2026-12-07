import installation from "../../../enter.ga4.json";
import { installationMarker } from "../../lib/measurement/config";

export function GoogleAnalyticsHead({ config = installation }: { config?: unknown }) {
  const marker = installationMarker(config);
  return marker ? <meta name="enter-ga4-installation" content={marker} /> : null;
}
