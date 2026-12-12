import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const [defaultEnvironment = "preview", ...args] = process.argv.slice(2);
const builder = join(projectRoot, "enter", "build.mjs");

if (!existsSync(builder)) {
  console.error(`Cannot run the site build: required build entrypoint is missing: ${builder}`);
  console.error("Restore the repository's enter/ build sources; this script does not substitute a different build pipeline.");
  process.exitCode = 1;
} else {
  const result = spawnSync(process.execPath, [builder, ...args], {
    cwd: projectRoot,
    env: {
      ...process.env,
      ENTER_SITE_ENV: process.env.ENTER_SITE_ENV || defaultEnvironment,
    },
    stdio: "inherit",
  });

  if (result.error) {
    console.error("Could not start the site build.", result.error);
    process.exitCode = 1;
  } else {
    process.exitCode = result.status ?? 1;
  }
}
