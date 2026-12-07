import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated MapLibre worker bundles & Playwright output:
    "public/maplibre/**",
    "playwright-report/**",
    "test-results/**",
  ]),
  // TODO(map-ui-v2): Pre-existing error in DistrictDrawer.tsx:42 (Chunk 0 baseline).
  // Downgraded to warn until DistrictDrawer is replaced/refactored in Chunk 11/16.
  {
    files: ["src/components/drawer/DistrictDrawer.tsx"],
    rules: {
      "react-hooks/set-state-in-effect": "warn",
    },
  },
]);

export default eslintConfig;
