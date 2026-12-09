import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Small machines (3.4 GiB WSL): keep the worker count low (ADR-0010).
    maxWorkers: 2,
    projects: [
      {
        // No containers.
        test: { name: "unit", include: ["tests/*.test.ts"] },
      },
      {
        // One postgres:17-alpine and one valkey:8.1-alpine for the run (~300 MB together).
        test: {
          name: "containers",
          include: ["tests/containers/**/*.test.ts"],
          globalSetup: ["tests/support/containers.ts"],
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
