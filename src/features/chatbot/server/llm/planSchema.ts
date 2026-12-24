// The Plan on the wire (CONTEXT: Plan): one zod schema both validates the Planner's reply and, as JSON
// Schema, constrains it (Gemini responseJsonSchema, Groq strict json_schema). Strict mode wants every
// property required and no extra ones, so absent values are null or [] here. Only keywords both
// providers document are emitted: type, enum, properties, required, additionalProperties, items, anyOf.
import { z } from "zod";
import { HelpTopicIdSchema } from "../../contract/schemas";
import type { AlertCategory, AlertSeverity } from "../alerts/port";
import type { FoodCategory, FoodCuisine } from "../food/port";
import type { NewsCategory, NewsSearchSort } from "../news/port";
import type { UnsupportedDomain } from "../refusals/dataStatus";
import type { Intent, Plan, RelativeTime } from "./port";

/** True only when A and B are the same union: each enum below lists its type's every member. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const INTENTS = [
  "food_find", "food_detail", "news_search", "alerts_check", "platform_help",
  "geo_info", "smalltalk", "unsupported_domain", "out_of_scope",
] as const satisfies readonly Intent[];
const FOOD_CUISINES = [
  "bangladeshi", "biryani_kacchi", "fish_seafood", "kebab_grill", "pitha",
  "mishti", "chinese_thai", "indian", "western", "other",
] as const satisfies readonly FoodCuisine[];
const FOOD_CATEGORIES = [
  "restaurant", "street_food", "cafe", "tea_stall", "sweets_bakery", "fast_food", "food_court", "dessert", "other",
] as const satisfies readonly FoodCategory[];
const NEWS_CATEGORIES = [
  "transport", "weather_disaster", "civic", "crime", "economy", "politics", "health", "education", "other",
] as const satisfies readonly NewsCategory[];
const NEWS_SORTS = ["relevance", "recent"] as const satisfies readonly NewsSearchSort[];
const ALERT_CATEGORIES = [
  "weather_cyclone", "flood", "earthquake", "agriculture", "health", "cyber",
  "power", "transport", "fact_check", "unrest", "law_enforcement", "multi_hazard",
] as const satisfies readonly AlertCategory[];
const ALERT_SEVERITIES = ["extreme", "severe", "moderate", "minor"] as const satisfies readonly AlertSeverity[];
const RELATIVE_TIMES = ["today", "yesterday", "this_week"] as const satisfies readonly RelativeTime[];
const DOMAINS = ["travel", "weather"] as const satisfies readonly UnsupportedDomain[];

const complete: [
  Same<(typeof INTENTS)[number], Intent>,
  Same<(typeof FOOD_CUISINES)[number], FoodCuisine>,
  Same<(typeof FOOD_CATEGORIES)[number], FoodCategory>,
  Same<(typeof NEWS_CATEGORIES)[number], NewsCategory>,
  Same<(typeof NEWS_SORTS)[number], NewsSearchSort>,
  Same<(typeof ALERT_CATEGORIES)[number], AlertCategory>,
  Same<(typeof ALERT_SEVERITIES)[number], AlertSeverity>,
  Same<(typeof RELATIVE_TIMES)[number], RelativeTime>,
  Same<(typeof DOMAINS)[number], UnsupportedDomain>,
] = [true, true, true, true, true, true, true, true, true];
void complete;

const text = z.string();
const BST_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const PlanWireSchema = z.strictObject({
  intents: z.array(z.enum(INTENTS)),
  places: z.array(z.strictObject({ text })),
  help_topic: HelpTopicIdSchema.nullable(),
  food: z
    .strictObject({
      query_en: text.nullable(),
      query_bn: text.nullable(),
      cuisines: z.array(z.enum(FOOD_CUISINES)),
      categories: z.array(z.enum(FOOD_CATEGORIES)),
      // v0.8 menu search. No min/max here (providers' strict mode): code clamps them (food/source.ts).
      dish: text.nullable(),
      max_price_bdt: z.number().nullable(),
      wants_menu: z.boolean(),
    })
    .nullable(),
  news: z
    .strictObject({
      query_en: text.nullable(),
      query_bn: text.nullable(),
      categories: z.array(z.enum(NEWS_CATEGORIES)),
      travel_alerts_only: z.boolean(),
      sort: z.enum(NEWS_SORTS),
    })
    .nullable(),
  alerts: z
    .strictObject({
      categories: z.array(z.enum(ALERT_CATEGORIES)),
      min_severity: z.enum(ALERT_SEVERITIES).nullable(),
    })
    .nullable(),
  // One flat union with null as a variant: `.union(...).nullable()` emits anyOf[anyOf[…], null], and
  // Groq strict mode rejects a variant that is itself an anyOf ("properties must be present").
  time_range: z.union([
    z.strictObject({ from: text, to: text }),
    z.strictObject({ relative: z.enum(RELATIVE_TIMES) }),
    z.null(),
  ]),
  unsupported_domain: z.enum(DOMAINS).nullable(),
  is_banglish: z.boolean(),
  clarify: z
    .strictObject({
      reason: z.enum(["ambiguous_intent"]),
      options: z.array(z.strictObject({ label_en: text, label_bn: text })),
    })
    .nullable(),
});

/** The JSON Schema both providers are given. */
export const PLAN_JSON_SCHEMA: Record<string, unknown> = (() => {
  const schema = { ...(z.toJSONSchema(PlanWireSchema) as Record<string, unknown>) };
  delete schema.$schema;
  return schema;
})();

/**
 * The Planner's raw reply as a Plan, or null when it is malformed: not JSON, off-schema, no Intent,
 * or dates that aren't YYYY-MM-DD with from ≤ to. More than 2 Intents keep the first 2 (ADR-0001).
 */
export function parsePlan(raw: string): Plan | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = PlanWireSchema.safeParse(json);
  if (!parsed.success || parsed.data.intents.length === 0) return null;
  const plan = parsed.data;
  const range = plan.time_range;
  if (range && "from" in range && !(BST_DATE.test(range.from) && BST_DATE.test(range.to) && range.from <= range.to)) {
    return null;
  }
  return { ...plan, intents: plan.intents.slice(0, 2) };
}
