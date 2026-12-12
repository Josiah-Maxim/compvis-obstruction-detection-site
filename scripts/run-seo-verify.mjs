import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const buildRunner = join(projectRoot, "scripts", "run-enter-build.mjs");
const env = {
  ...process.env,
  ENTER_SITE_ENV: "production",
  ENTER_SEO_VERIFY: "1",
  NEXT_TELEMETRY_DISABLED: "1",
};

function run(args) {
  const result = spawnSync(process.execPath, args, {
    cwd: projectRoot,
    env,
    stdio: "inherit",
  });
  if (result.error) {
    console.error("Could not start SEO verification.", result.error);
    process.exitCode = 1;
    return false;
  }
  process.exitCode = result.status ?? 1;
  return result.status === 0;
}

if (run([buildRunner, "production", "--quiet"])) {
  run([join(projectRoot, "enter", "seo-check.mjs")]);
}
