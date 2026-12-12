import { readdir, mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const testRoots = ["enter", "src"];
const testPattern = /\.test\.(?:cjs|js|mjs|ts)$/;

async function findTests(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await findTests(path));
    } else if (entry.isFile() && testPattern.test(entry.name)) {
      files.push(path);
    }
  }
  return files;
}

const testFiles = (await Promise.all(
  testRoots.map((root) => findTests(join(projectRoot, root))),
)).flat().sort();

if (testFiles.length === 0) {
  console.error("No frontend test files were found under enter/ or src/.");
  process.exitCode = 1;
} else {
  const hasTypeScriptTests = testFiles.some((path) => path.endsWith(".ts"));
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (hasTypeScriptTests && (major < 22 || (major === 22 && minor < 6))) {
    console.error("TypeScript test files require Node.js 22.6 or newer for built-in type stripping.");
    process.exitCode = 1;
  } else {
    const tempDirectory = resolve(projectRoot, ".test-runtime");
    await mkdir(tempDirectory, { recursive: true });
    const args = [
      "--test",
      ...(hasTypeScriptTests ? ["--experimental-strip-types"] : []),
      ...testFiles,
    ];
    const result = spawnSync(process.execPath, args, {
      cwd: projectRoot,
      env: {
        ...process.env,
        TMPDIR: tempDirectory,
        TMP: tempDirectory,
        TEMP: tempDirectory,
      },
      stdio: "inherit",
    });

    if (result.error) {
      console.error("Could not start frontend tests.", result.error);
      process.exitCode = 1;
    } else {
      process.exitCode = result.status ?? 1;
    }
  }
}
