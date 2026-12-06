// The load test of the Food API (Guide §10.1, Appendix F.5). Run it from the feature root, after
// scripts/load-perf-dataset.sh, which writes detail_ids.json and bboxes.json beside this file:
//   k6 run -e MODE=warm perf/k6/food.js     after food-cache-warm
//   k6 run -e MODE=cold perf/k6/food.js     after valkey-cli -n 0 FLUSHDB
// A cold featured or dhaka run is one request, too few for a p95: this script only checks that it
// succeeds, and perf-cold-loop.sh judges the latency of those two over 20 runs:
//   SCENARIOS=featured,dhaka narrows the run, and SAMPLES=1 logs every response.
import http from "k6/http";
import { check } from "k6";
import exec from "k6/execution";

const BASE = __ENV.FOOD_API_BASE_URL || "http://127.0.0.1:8002";
const MODE = __ENV.MODE || "warm"; // "warm" | "cold"
const IDS = JSON.parse(open("./detail_ids.json")); // 500 active IDs
const BBOXES = JSON.parse(open("./bboxes.json")); // 200 z14-sized viewports

const warm = (rate) => ({ executor: "constant-arrival-rate", rate, timeUnit: "1s", duration: "3m", preAllocatedVUs: 50, maxVUs: 200 });
// k6 refuses more VUs than iterations.
// Cold scenarios run one after another, not all at t=0: each is judged on its own cold cache, and 42
// VUs arriving together at a pool of 10 connections would measure the queue for a connection, not
// the cold query. The single-request ones go first, alone, so that nothing queues ahead of them.
const COLD_START = { featured: "0s", dhaka: "3s", bbox: "6s", detail: "20s" };
const cold = (name, iterations) => ({
  executor: "shared-iterations",
  vus: Math.min(20, iterations),
  iterations,
  maxDuration: "3m",
  startTime: COLD_START[name],
});

// rate: requests a second when warm. inputs: the distinct requests of a cold run.
const ALL = {
  featured: { rate: 50, inputs: 1 },
  dhaka: { rate: 50, inputs: 1 },
  bbox: { rate: 50, inputs: BBOXES.length },
  detail: { rate: 100, inputs: IDS.length },
};
const ENABLED = (__ENV.SCENARIOS || Object.keys(ALL).join(",")).split(",");

// A typo must not run a smaller gate that passes.
if (MODE !== "warm" && MODE !== "cold") throw new Error(`MODE must be warm or cold, not ${MODE}`);
for (const name of ENABLED) if (!ALL[name]) throw new Error(`unknown scenario in SCENARIOS: ${name}`);

const scenarios = {};
const thresholds = { http_req_failed: ["rate<0.001"], checks: ["rate>0.999"] };
for (const name of ENABLED) {
  const { rate, inputs } = ALL[name];
  scenarios[name] = { ...(MODE === "warm" ? warm(rate) : cold(name, inputs)), exec: name };
  // Not on a cold run of one request, where the p95 is that one sample (see perf-cold-loop.sh).
  if (MODE === "warm" || inputs > 1) thresholds[`http_req_duration{scenario:${name}}`] = ["p(95)<400"];
  // A duration threshold passes when there are no samples: this one fails a missing scenario, and a
  // cold run that ran out of time before it had requested every input.
  thresholds[`http_reqs{scenario:${name}}`] = [MODE === "warm" ? "count>0" : `count>=${inputs}`];
}

export const options = { scenarios, thresholds };

const get = (scenario, path) => {
  const r = http.get(`${BASE}${path}`);
  check(r, { "status 200": (x) => x.status === 200 });
  if (__ENV.SAMPLES) console.log(`sample ${scenario} ${r.status} ${r.headers["X-Cache"]} ${r.timings.duration}`);
};

// Warm picks at random; cold takes each input once. Not __ITER, which counts per virtual user: 20 of
// them would ask for the same first inputs and be answered from the cache.
const pick = (list) =>
  list[MODE === "warm" ? Math.floor(Math.random() * list.length) : exec.scenario.iterationInTest % list.length];

export function featured() { get("featured", "/api/v1/pins?overlay=food"); }
export function dhaka() { get("dhaka", "/api/v1/pins?overlay=food&district_id=BD3026"); }
export function bbox() { get("bbox", `/api/v1/pins?overlay=food&bbox=${pick(BBOXES).join(",")}`); }
export function detail() { get("detail", `/api/v1/pins/food/${pick(IDS)}`); }
