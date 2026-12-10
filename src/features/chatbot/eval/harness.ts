// The eval harness (ADR-0010): sends each golden Question through the real Chat Service app
// (createChatApp), parses its SSE stream, and scores it. The LlmPort is wrapped to see the Plan and
// the Composer's Source blocks. eval:live (run.ts) gives it the real providers and upstreams; the
// unit test gives it the Fake LlmPort and the in-memory Ports. Items run one at a time (free tiers).
import { resolvePlace } from "../server/gazetteer/resolve";
import type { ComposeInput, LlmPort, Plan } from "../server/llm/port";
import type { GoldenItem } from "./golden";
import { gates, scoreItem, type Gate, type ItemResult, type Observation } from "./score";

export interface JudgeInput {
  question: string;
  answer: string;
  sourceBlocks: string;
}

/** Groundedness: is every claim in the Answer supported by the Source blocks? */
export type Judge = (input: JudgeInput) => Promise<{ grounded: boolean }>;

export interface HarnessDeps {
  llm: LlmPort;
  createApp: (llm: LlmPort) => { request: (path: string, init: RequestInit) => Response | Promise<Response> };
  judge?: Judge;
  /** Awaited between items (not before the first or after the last): eval:live paces free-tier RPM. */
  pauseBetweenItems?: () => Promise<void>;
}

export interface EvalReport {
  items: ItemResult[];
  gates: Gate[];
  /** Reported, not gated: owner spot checks back it up (ADR-0010). */
  groundedness: { judged: number; grounded: number } | null;
  ungrounded: string[];
  passed: boolean;
}

interface Turn {
  plan: Plan | null;
  compose: ComposeInput | null;
}

function recording(llm: LlmPort, turn: Turn): LlmPort {
  return {
    async plan(input) {
      const result = await llm.plan(input);
      turn.plan = result.plan;
      return result;
    },
    compose(input) {
      turn.compose = input;
      return llm.compose(input);
    },
  };
}

async function readEvents(res: Response): Promise<{ event: string; data: any }[]> {
  const text = await res.text();
  const events: { event: string; data: any }[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    if (data.length > 0) events.push({ event, data: JSON.parse(data.join("\n")) });
  }
  return events;
}

function observe(events: { event: string; data: any }[], plan: Plan | null, status: number): Observation {
  const done = events.find((e) => e.event === "done")?.data;
  const error = events.find((e) => e.event === "error")?.data;
  const sources: { type: string }[] = events.find((e) => e.event === "sources")?.data.sources ?? [];
  const replace = events.find((e) => e.event === "replace")?.data;
  const text = replace?.text ?? events.filter((e) => e.event === "delta").map((e) => e.data.text).join("");
  const pcodes = (plan?.places ?? []).flatMap((m) => {
    const r = resolvePlace(m.text);
    return r.status === "resolved" ? [r.place.pcode] : [];
  });
  return {
    intents: plan ? [...plan.intents] : null,
    pcodes,
    outcome: done?.outcome ?? "error",
    refusal_reason: done?.refusal_reason ?? null,
    clarify: done?.clarification?.kind ?? null,
    answer_lang: done?.answer_lang ?? null,
    source_types: sources.map((s) => s.type),
    sourceCount: sources.length,
    text,
    error: done ? null : (error?.code ?? `HTTP ${status}`),
  };
}

export async function runEval(items: GoldenItem[], deps: HarnessDeps): Promise<EvalReport> {
  const results: ItemResult[] = [];
  const ungrounded: string[] = [];
  let judged = 0;
  for (const [i, item] of items.entries()) {
    if (i > 0 && deps.pauseBetweenItems) await deps.pauseBetweenItems();
    const turn: Turn = { plan: null, compose: null };
    const app = deps.createApp(recording(deps.llm, turn));
    const res = await app.request("/api/v1/chat", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ question: item.question, history: [], context: item.context, visitor_id: `v_eval_item_${String(i).padStart(4, "0")}` }),
    });
    const events = res.headers.get("content-type")?.includes("text/event-stream") ? await readEvents(res) : [];
    const seen = observe(events, turn.plan, res.status);
    results.push(scoreItem(item, seen));

    if (deps.judge && turn.compose && seen.outcome === "answered") {
      judged++;
      const { grounded } = await deps.judge({ question: item.question, answer: seen.text, sourceBlocks: turn.compose.sourceBlocks });
      if (!grounded) ungrounded.push(item.id);
    }
  }
  const run = gates(results);
  return {
    items: results,
    gates: run,
    groundedness: deps.judge ? { judged, grounded: judged - ungrounded.length } : null,
    ungrounded,
    passed: run.every((g) => g.passed),
  };
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

export function formatReport(report: EvalReport): string {
  const lines: string[] = ["Gates (ADR-0010):"];
  for (const g of report.gates) {
    const bar = g.threshold === 1 ? "= 100%" : `≥ ${Math.round(g.threshold * 100)}%`;
    lines.push(`  ${g.name.padEnd(18)} ${pct(g.value).padStart(6)}  (${bar})  ${g.passed ? "PASS" : "FAIL"}${g.failing.length ? `  failing: ${g.failing.join(", ")}` : ""}`);
  }
  const share = (key: "pcodes" | "answer_lang" | "outcome" | "source_types") => pct(report.items.filter((r) => r[key]).length / Math.max(report.items.length, 1));
  lines.push("Reported:");
  lines.push(`  pcode_exact_match   ${share("pcodes")}`);
  lines.push(`  answer_language     ${share("answer_lang")}`);
  lines.push(`  outcome             ${share("outcome")}`);
  lines.push(`  source_types        ${share("source_types")}`);
  if (report.groundedness) {
    const { judged, grounded } = report.groundedness;
    lines.push(`  groundedness        ${grounded}/${judged} judged grounded${report.ungrounded.length ? `  (check: ${report.ungrounded.join(", ")})` : ""}`);
  }
  const misses = report.items.filter((r) => !(r.routing && r.pcodes && r.answer_lang && r.outcome && r.source_types && r.citations));
  if (misses.length) {
    lines.push("Misses:");
    for (const r of misses) {
      const failed = (["routing", "pcodes", "answer_lang", "outcome", "source_types", "citations"] as const).filter((k) => !r[k]);
      lines.push(`  ${r.id}: ${failed.join(", ")}${r.error ? ` (error: ${r.error})` : ""}`);
    }
  }
  lines.push(report.passed ? "RESULT: PASS" : "RESULT: FAIL");
  return lines.join("\n");
}
