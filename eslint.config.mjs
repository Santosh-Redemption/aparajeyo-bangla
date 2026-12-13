import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: [
      "src/features/chatbot/server/**/*.ts",
      "src/features/chatbot/eval/**/*.ts",
    ],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated MapLibre worker bundles, local agent tools, Python venvs & Playwright output:
    ".gemini/**",
    "**/.venv/**",
    "public/maplibre/**",
    "playwright-report/**",
    "test-results/**",
  ]),
]);

export default eslintConfig;
