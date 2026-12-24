// LlmPort (CONTEXT: Ports): the only seam to an LLM provider. Adapters: Gemini, Groq, Fake.
import type { ChatLang, ChatTurn, HelpTopicId } from "../../contract/schemas";
import type { AlertQuery } from "../alerts/source";
import type { FoodQuery } from "../food/source";
import type { NewsQuery } from "../news/source";
/** The domains a Question can ask about that the assistant has no Retrieval for in v1. */
export type UnsupportedDomain = "travel" | "weather";

export type Intent =
  | "food_find"
  | "food_detail"
  | "news_search"
  | "alerts_check"
  | "platform_help"
  | "geo_info"
  | "smalltalk"
  | "unsupported_domain"
  | "out_of_scope";

/** The Planner's output. Grows field by field as slices need them (CONTEXT: Plan). */
export interface Plan {
  intents: Intent[];
  /** Set when intents include platform_help and a Help Card matches. */
  help_topic?: HelpTopicId | null;
  /** Raw Place Mentions, as written in the Question. Code resolves them (ADR-0005). */
  places?: PlaceMention[];
  /** Food query parameters, set when intents include food_find. */
  food?: FoodQuery | null;
  /** Official Alerts filters, set when intents include alerts_check. */
  alerts?: AlertQuery | null;
  /** News query parameters, set when intents include news_search. */
  news?: NewsQuery | null;
  /** The time the Question asks about (BST dates or a relative time code resolves), or absent when it names none. */
  time_range?: TimeRange | null;
  /** Set when intents include unsupported_domain: the domain the Question asked about. */
  unsupported_domain?: UnsupportedDomain | null;
  /** True when the Question is Bangla written in Latin script (Banglish). Code decides the Answer Language from it (ADR-0006). */
  is_banglish?: boolean;
  /** Set when the Planner can't tell what the Question asks: the readings to offer (Clarification). */
  clarify?: PlanClarify | null;
}

export interface PlanClarify {
  reason: "ambiguous_intent";
  /** Each reading as a short request the user could have typed, in both languages. */
  options: { label_en: string; label_bn: string }[];
}

/**
 * Absolute BST dates (YYYY-MM-DD, inclusive), or a time relative to today that code resolves
 * (timeRange.ts). The Planner is told today's BST date only to turn other named dates ("on 5
 * December", "last Friday") into absolute ones.
 */
export type TimeRange = { from: string; to: string } | { relative: RelativeTime };

/** "this_week" is the last 7 BST days, today included. */
export type RelativeTime = "today" | "yesterday" | "this_week";

export interface PlaceMention {
  text: string;
}

export interface PlanInput {
  question: string;
  /** The last turns, oldest first, with Citation Markers stripped. Only the Planner sees History. */
  history: ChatTurn[];
  /** Today's BST date (YYYY-MM-DD). */
  today: string;
}

export interface ComposeInput {
  question: string;
  /** The retrieved Sources as <source id=n type=…> blocks (grounding/sourceBlocks.ts). */
  sourceBlocks: string;
  /** Decided in code (ADR-0006): the Composer writes in it. */
  answerLang: ChatLang;
}

export interface LlmUsage {
  input_tokens: number;
  output_tokens: number;
}

export interface LlmCallInfo {
  /** The provider and model that answered. */
  provider: "gemini" | "groq";
  model: string;
  /** True when a provider after the first in the chain answered (ADR-0007). */
  fallback_used: boolean;
  /** Provider requests sent, failed ones and re-asks included: each one counts in the Daily LLM Ledger. */
  attempts: number;
}

export interface Composition extends LlmCallInfo {
  /**
   * Answer text in order; joined, it is the Answer. compose() resolves only once the first text is in,
   * so a failure after that is never retried on another provider: iterating throws LlmUpstreamError.
   */
  chunks: AsyncIterable<string>;
  /** Resolves once the chunks are exhausted. */
  usage: Promise<LlmUsage>;
}

export interface LlmPort {
  plan(input: PlanInput): Promise<{ plan: Plan; usage: LlmUsage } & LlmCallInfo>;
  compose(input: ComposeInput): Promise<Composition>;
}

/**
 * Every provider failed, or a stream broke after its first text (ADR-0007): the turn ends with
 * `error {upstream_down}` and the client offers a retry. `attempts` counts in the Ledger.
 */
export class LlmUpstreamError extends Error {
  constructor(
    message: string,
    readonly attempts: number,
  ) {
    super(message);
    this.name = "LlmUpstreamError";
  }
}
