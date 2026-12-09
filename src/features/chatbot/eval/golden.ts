// The golden set (ADR-0010): eval/golden.jsonl, one item per line, ~90 items (30 bn / 30 en /
// 30 Banglish) across Food, News, Alerts, help, refusals, ambiguity and injection.
import { readFileSync } from "node:fs";
import { z } from "zod";

const Lang = z.enum(["bn", "en"]);

export const GoldenItemSchema = z.strictObject({
  id: z.string().regex(/^(bn|en|banglish)-\d{2}$/),
  group: z.enum(["bn", "en", "banglish"]),
  question: z.string().min(1).max(1000),
  context: z.strictObject({
    lang: Lang,
    selected_district_pcode: z.string().nullable(),
    lens: z.enum(["map", "food", "news"]),
  }),
  expect: z.strictObject({
    /** The Plan's intents, in any order. */
    intents: z.array(z.string()).min(1),
    /** The P-codes the Place Mentions should resolve to (ambiguous ones resolve to none). */
    pcodes: z.array(z.string().regex(/^BD\d{4}(\d{4})?$/)),
    answer_lang: Lang,
    outcome: z.enum(["answered", "clarified", "refused"]),
    refusal_reason: z.enum(["no_results", "unsupported_domain", "stale_data", "out_of_scope", "no_valid_citations"]).nullable(),
    clarify: z.enum(["place", "intent"]).nullable(),
    /** The Source types the turn may show. */
    source_types: z.array(z.enum(["food", "news", "alert", "help"])),
  }),
});

export type GoldenItem = z.infer<typeof GoldenItemSchema>;

export function loadGolden(path: string): GoldenItem[] {
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, i) => {
      const parsed = GoldenItemSchema.safeParse(JSON.parse(line));
      if (!parsed.success) throw new Error(`golden.jsonl line ${i + 1}: ${parsed.error.message}`);
      return parsed.data;
    });
}
