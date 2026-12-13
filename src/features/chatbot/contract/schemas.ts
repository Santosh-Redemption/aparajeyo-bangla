// Runtime schemas for the Chatbot API v1, derived from the Docs repo's
// contracts/rag_chatbot/chatbot_api_contract.md and types.ts. When they disagree, the contract
// wins and this file is fixed. Client-safe: depends on zod only, never on server/.
import { z } from "zod";

/* §2.1 Request ------------------------------------------------------------ */

export const QUESTION_MAX_CHARS = 1000;
export const HISTORY_MAX_TURNS = 6;
export const TURN_MAX_CHARS = 2000;

const Adm2Pcode = z.string().regex(/^BD\d{4}$/);

export const ChatLangSchema = z.enum(["bn", "en"]);
export type ChatLang = z.infer<typeof ChatLangSchema>;
export const MapLensSchema = z.enum(["map", "food", "news"]);

export const ChatTurnSchema = z.strictObject({
  role: z.enum(["user", "assistant"]),
  text: z.string().min(1).max(TURN_MAX_CHARS),
});
export type ChatTurn = z.infer<typeof ChatTurnSchema>;

export const MapContextSchema = z.strictObject({
  lang: ChatLangSchema,
  selected_district_pcode: Adm2Pcode.nullable(),
  lens: MapLensSchema,
});

export const ChatRequestSchema = z.strictObject({
  question: z.string().trim().min(1).max(QUESTION_MAX_CHARS),
  history: z.array(ChatTurnSchema).max(HISTORY_MAX_TURNS).default([]),
  context: MapContextSchema,
  visitor_id: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

/* §5 Sources --------------------------------------------------------------- */

const FoodCategorySchema = z.enum([
  "restaurant", "street_food", "cafe", "tea_stall", "sweets_bakery", "fast_food", "food_court", "dessert", "other",
]);
const LocationPrecisionSchema = z.enum(["Exact", "Upazila", "District-wide", "National"]);
const AlertSeveritySchema = z.enum(["extreme", "severe", "moderate", "minor"]);
export const HelpTopicIdSchema = z.enum([
  "corroboration_index", "trust_score", "time_bar", "location_precision", "food_data_sources", "official_alerts", "about_assistant",
]);
export type HelpTopicId = z.infer<typeof HelpTopicIdSchema>;

const IsoBst = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+06:00$/);
const RelativeMapLink = z.string().startsWith("/?");

const sourceBase = {
  n: z.number().int().min(1),
  title_en: z.string().min(1),
  title_bn: z.string().min(1),
  timestamp: IsoBst.nullable(),
  district_id: Adm2Pcode.nullable(),
  attribution: z.string().min(1),
};

export const SourceSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...sourceBase,
    type: z.literal("food"),
    id: z.uuid(),
    deep_link: RelativeMapLink,
    category: FoodCategorySchema,
    rating: z.number().nullable(),
    dataset_version: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.strictObject({
    ...sourceBase,
    type: z.literal("news"),
    id: z.uuid(),
    deep_link: RelativeMapLink,
    corroboration_index: z.number().min(0).max(100),
    location_precision: LocationPrecisionSchema,
    outlet_names_en: z.array(z.string()),
    outlet_names_bn: z.array(z.string()),
  }),
  z.strictObject({
    ...sourceBase,
    type: z.literal("alert"),
    id: z.uuid(),
    deep_link: RelativeMapLink,
    severity: AlertSeveritySchema,
    pinned: z.boolean(),
    expires_at: IsoBst.nullable(),
  }),
  z.strictObject({
    ...sourceBase,
    type: z.literal("help"),
    id: HelpTopicIdSchema,
    timestamp: z.null(),
    district_id: z.null(),
    deep_link: RelativeMapLink.nullable(),
  }),
]);
export type Source = z.infer<typeof SourceSchema>;

/* §3 SSE events ------------------------------------------------------------ */

export const ChatStatusStateSchema = z.enum([
  "planning", "searching:food", "searching:news", "searching:alerts", "searching:help", "composing",
]);
export const RefusalReasonSchema = z.enum([
  "no_results", "unsupported_domain", "stale_data", "out_of_scope", "no_valid_citations",
]);
export type RefusalReason = z.infer<typeof RefusalReasonSchema>;
const ReplaceReasonSchema = RefusalReasonSchema.exclude(["unsupported_domain"]);

export const ClarificationSchema = z.strictObject({
  kind: z.enum(["place", "intent"]),
  options: z
    .array(
      z.strictObject({
        label_en: z.string().min(1),
        label_bn: z.string().min(1),
        reply: z.string().min(1),
        pcode: z.string().regex(/^BD(\d{4}|\d{8})$/).nullable(),
      }),
    )
    .min(2)
    .max(5),
});
export type Clarification = z.infer<typeof ClarificationSchema>;

export const DoneEventDataSchema = z.strictObject({
  outcome: z.enum(["answered", "clarified", "refused"]),
  refusal_reason: RefusalReasonSchema.nullable(),
  clarification: ClarificationSchema.nullable(),
  answer_lang: ChatLangSchema,
  provider: z.enum(["gemini", "groq"]).nullable(),
  model: z.string().nullable(),
  fallback_used: z.boolean(),
  usage: z.strictObject({
    llm_calls: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    input_tokens: z.number().int().nonnegative(),
    output_tokens: z.number().int().nonnegative(),
  }),
});
export type DoneEventData = z.infer<typeof DoneEventDataSchema>;

export const ChatSseEventSchema = z.discriminatedUnion("event", [
  z.strictObject({ event: z.literal("status"), data: z.strictObject({ state: ChatStatusStateSchema }) }),
  z.strictObject({ event: z.literal("sources"), data: z.strictObject({ sources: z.array(SourceSchema) }) }),
  z.strictObject({ event: z.literal("delta"), data: z.strictObject({ text: z.string().min(1) }) }),
  z.strictObject({
    event: z.literal("replace"),
    data: z.strictObject({ text: z.string().min(1), reason: ReplaceReasonSchema }),
  }),
  z.strictObject({ event: z.literal("done"), data: DoneEventDataSchema }),
  z.strictObject({
    event: z.literal("error"),
    data: z.strictObject({ code: z.enum(["upstream_down", "internal"]), message: z.string() }),
  }),
]);
export type ChatSseEvent = z.infer<typeof ChatSseEventSchema>;

/* §4 Errors before the stream --------------------------------------------- */

export const PreStreamErrorCodeSchema = z.enum(["bad_request", "rate_limited", "busy", "internal"]);

export const ChatErrorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: PreStreamErrorCodeSchema,
    message: z.string(),
    retry_after_s: z.number().int().nonnegative().optional(),
  }),
});
export type ChatErrorResponse = z.infer<typeof ChatErrorResponseSchema>;

/* §6 Health ----------------------------------------------------------------- */

export const ChatHealthResponseSchema = z.strictObject({
  status: z.literal("ok"),
  service: z.literal("rag_chatbot"),
  version: z.string().min(1),
  time: IsoBst,
});
