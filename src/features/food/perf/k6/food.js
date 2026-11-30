// The load test of the Food API (Guide Appendix F.5). Run it from the feature root, after
// scripts/load-perf-dataset.sh:
//   k6 run -e MODE=warm perf/k6/food.js
// Only the featured scenario is enabled (Slice 4.1). Slice 4.9 adds dhaka, bbox and detail, which
// read the detail_ids.json and bboxes.json that the load script writes beside this file.
import http from "k6/http";
import { check } from "k6";

const BASE = __ENV.FOOD_API_BASE_URL || "http://127.0.0.1:8002";
const MODE = __ENV.MODE || "warm"; // "warm" | "cold"

const warm = (rate) => ({ executor: "constant-arrival-rate", rate, timeUnit: "1s", duration: "3m", preAllocatedVUs: 50, maxVUs: 200 });
const cold = (iterations) => ({ executor: "shared-iterations", vus: 20, iterations, maxDuration: "3m" });

const scenarios = MODE === "warm"
  ? { featured: { ...warm(50), exec: "featured" } }
  // k6 refuses more VUs than iterations.
  : { featured: { ...cold(1), vus: 1, exec: "featured" } };

export const options = {
  scenarios,
  thresholds: {
    "http_req_duration{scenario:featured}": ["p(95)<400"],
    // A duration threshold passes when there are no samples: this one fails a missing scenario.
    "http_reqs{scenario:featured}": ["count>0"],
    http_req_failed: ["rate<0.001"],
    checks: ["rate>0.999"],
  },
};

const get = (path) => {
  const r = http.get(`${BASE}${path}`);
  check(r, { "status 200": (x) => x.status === 200 });
};

export function featured() { get("/api/v1/pins?overlay=food"); }
