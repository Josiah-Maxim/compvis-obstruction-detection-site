import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

const config = defineCloudflareConfig({ incrementalCache: staticAssetsIncrementalCache });
// The adapter invokes the compiler directly, avoiding recursion through pnpm build.
config.buildCommand = "pnpm exec next build";
export default config;
