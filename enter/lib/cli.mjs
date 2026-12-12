import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Node resolves module symlinks, while argv keeps the invoked path. */
export function isMain(moduleUrl, entry = process.argv[1]) {
  if (!entry) return false;
  try {
    return fileURLToPath(moduleUrl) === realpathSync(entry);
  } catch {
    return false;
  }
}
