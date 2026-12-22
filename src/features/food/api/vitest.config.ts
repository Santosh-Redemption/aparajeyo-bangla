import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

// The isolation pair waits for each other (tests/harness/rendezvous.ts). Queued first and together, both
// start at once on the first two workers, however many files the run has. Only the root config can set
// a sequencer, and it sorts the files of every project.
const ISOLATION_PAIR = ["tests/harness/isolation.test.ts", "tests/harness/isolation_b.test.ts"];

class IsolationPairFirst extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    const sorted = await super.sort(files);
    const rank = (spec: TestSpecification) =>
      ISOLATION_PAIR.findIndex((path) => spec.moduleId.replaceAll("\\", "/").endsWith(path));
    const pair = sorted.filter((spec) => rank(spec) >= 0).sort((a, b) => rank(a) - rank(b));
    return [...pair, ...sorted.filter((spec) => rank(spec) < 0)];
  }
}

export default defineConfig({
  test: {
    // One worker per core exhausts memory on small machines. The isolation pair needs at least 2.
    maxWorkers: 4,
    sequence: { sequencer: IsolationPairFirst },
    projects: [
      {
        // No containers.
        test: {
          name: "unit",
          include: [
            "tests/contract/{mocks,gen_enums,mocks_to_seed,chatbot_compat}.test.ts",
            "tests/{config.test.ts,client/constants.test.ts}",
            "tests/media/imgproxy.test.ts",
            "tests/unit/**/*.test.ts",
          ],
        },
      },
      {
        test: {
          name: "integration",
          // tests/repo runs under `bun test` (see package.json).
          include: [
            "tests/{boot,observability}.test.ts",
            "tests/{http,cache,harness}/**/*.test.ts",
            "tests/client/{food_service,food_service_reviews,food_service_community,food_service_dish_prices,resilience}.test.ts",
            "tests/contract/{enum_parity,parity_matrix,mock_roundtrip}.test.ts",
            // Starts its own Garage and imgproxy (scripts/test-media-stack.sh).
            "tests/media/imgproxy_verify.test.ts",
          ],
          globalSetup: ["tests/support/global-setup.ts"],
          setupFiles: ["tests/support/setup.ts"],
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
      {
        // S8: one throwaway Directus stack, so the files run one after another.
        test: {
          name: "directus",
          include: ["tests/directus/**/*.test.ts"],
          globalSetup: ["tests/support/directus-global-setup.ts"],
          fileParallelism: false,
          sequence: { groupOrder: 1 },
          testTimeout: 90_000,
          hookTimeout: 120_000,
        },
      },
      {
        test: {
          name: "types",
          include: [],
          typecheck: {
            enabled: true,
            only: true,
            include: ["tests/types/**/*.test-d.ts"],
            tsconfig: "./tsconfig.json",
          },
        },
      },
    ],
  },
});
