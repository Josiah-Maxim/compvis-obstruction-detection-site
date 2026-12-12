import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  {
    files: ["**/*.cjs"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  globalIgnores([
    ".venv/**",
    "**/node_modules/**",
    ".next/**",
    ".open-next/**",
    ".test-runtime/**",
    "dist/**",
    "out/**",
    "build/**",
    "__pycache__/**",
    "next-env.d.ts",
  ]),
]);
