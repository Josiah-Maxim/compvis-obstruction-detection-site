import { lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { isMain } from "./lib/cli.mjs";
import { checkRuntime } from "./lib/runtime-seo.mjs";
import { parseArgs, printReport, remainingRules } from "./seo-check.mjs";
import { writeContainedFile } from "./lib/runtime-files.mjs";
import { RULES } from "./lib/seo/catalogue.mjs";

if (isMain(import.meta.url)) {
  try {
    const root = process.cwd();
    const options = parseArgs(process.argv.slice(2));
    for (const key of Object.keys(options)) if (!["url", "source", "paths", "paths-file", "out", "json", "strict", "rules", "require-complete"].includes(key)) throw new Error(`Unknown option --${key}`);
    if (typeof options.url !== "string" || typeof options.source !== "string") throw new Error("Usage: pnpm seo:runtime --url=http://127.0.0.1:8787 --source=local-workerd --paths=/,/products/seed/ [--json] [--strict] [--out=reports/seo/runtime-report.json]");
    if (Boolean(options.paths) === Boolean(options["paths-file"])) throw new Error("Supply exactly one of --paths=/a/,/b/ or --paths-file=public-samples.json");
    let paths;
    if (typeof options.paths === "string") paths = options.paths.split(",");
    else {
      const filename = path.resolve(root, String(options["paths-file"]));
      const stat = lstatSync(filename);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536 || !realpathSync(filename).startsWith(`${realpathSync(root)}${path.sep}`)) throw new Error("--paths-file must be a regular file inside this project, at most 64 KiB");
      const value = JSON.parse(readFileSync(filename, "utf8"));
      if (!value || Object.keys(value).join(",") !== "paths") throw new Error("--paths-file must contain only {\"paths\":[\"/public/url/\"]}");
      paths = value.paths;
    }
    if (options.rules) for (const rule of String(options.rules).split(",")) if (!Object.hasOwn(RULES, rule)) throw new Error(`Unknown SEO rule '${rule}'`);
    const report = await checkRuntime({ root, url: options.url, source: options.source, paths });
    const reportFile = typeof options.out === "string" ? options.out : "reports/seo/runtime-report.json";
    const output = path.resolve(root, reportFile);
    if (!output.startsWith(`${root}${path.sep}`)) throw new Error("--out must stay inside the project");
    writeContainedFile(root, path.relative(root, output), `${JSON.stringify(report, null, 2)}\n`);
    if (options.json) console.log(JSON.stringify(report, null, 2));
    else printReport(report, { reportFile: output });
    const noneChecked = report.coverage.checked_responses === 0;
    const failed = (options.strict && (noneChecked || report.summary.error > 0 || report.summary.blocker > 0)) || (options.rules && (noneChecked || remainingRules(report, options.rules).length > 0)) || (options["require-complete"] && !report.coverage.coverage_complete);
    if (failed) process.exitCode = 1;
  } catch (error) {
    console.error(`enter runtime seo: ${error.message}`);
    process.exitCode = 2;
  }
}
