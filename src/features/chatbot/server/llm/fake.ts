// Fake LlmPort: replays a recorded fixture (ADR-0010). No network, deterministic.
import type { ComposeInput, LlmPort, Plan, PlanInput } from "./port";

export interface LlmFixture {
  provider: string;
  model: string;
  /** A recorded Plan, loosely typed as JSON imports are; replayed as a Plan. */
  plan: {
    intents: string[];
    help_topic?: string | null;
    unsupported_domain?: string | null;
    time_range?: { from: string; to: string } | { relative: string } | null;
    places?: { text: string }[];
    is_banglish?: boolean;
    clarify?: { reason: string; options: { label_en: string; label_bn: string }[] } | null;
    alerts?: { categories?: string[]; min_severity?: string | null } | null;
    food?: {
      query_en?: string | null;
      query_bn?: string | null;
      cuisines?: string[];
      categories?: string[];
      dish?: string | null;
      max_price_bdt?: number | null;
    } | null;
    news?: {
      query_en?: string | null;
      query_bn?: string | null;
      categories?: string[];
      travel_alerts_only?: boolean;
      sort?: string;
    } | null;
  };
  compose: { chunks: string[]; usage: { input_tokens: number; output_tokens: number } };
}

export interface FakeLlm extends LlmPort {
  /** Every plan() input in call order, so tests can inspect what the Planner was given. */
  planInputs: PlanInput[];
  /** Every compose() input in call order, so tests can inspect what the Composer was given. */
  composeInputs: ComposeInput[];
}

export function fixtureLlm(fixture: LlmFixture): FakeLlm {
  const info = { provider: fixture.provider as "gemini" | "groq", model: fixture.model, fallback_used: false, attempts: 1 };
  const planInputs: PlanInput[] = [];
  const composeInputs: ComposeInput[] = [];
  return {
    planInputs,
    composeInputs,
    async plan(input) {
      planInputs.push(input);
      return { ...info, plan: fixture.plan as Plan, usage: { input_tokens: 0, output_tokens: 0 } };
    },
    async compose(input) {
      composeInputs.push(input);
      async function* chunks() {
        yield* fixture.compose.chunks;
      }
      return { ...info, chunks: chunks(), usage: Promise.resolve(fixture.compose.usage) };
    },
  };
}
