// The Chat Service HTTP app (Chatbot API contract v1). Bun-free: server.ts binds it to a port.
import { Hono } from "hono";
import { streamSSE, type SSEStreamingApi } from "hono/streaming";
import {
  ChatRequestSchema,
  type ChatSseEvent,
  type DoneEventData,
  type RefusalReason,
  type Source,
} from "../contract/schemas";
import { clientIp } from "./clientIp";
import { corsAllowlist } from "./cors";
import { bstDate, secondsUntilBstMidnight, toBstIso } from "./clock";
import { errorBody } from "./errors";
import { guardCitations, hasValidCitation, stripCitationMarkers } from "./grounding/citationGuard";
import { intentClarification, placeClarification, type ClarificationReply } from "./clarification";
import { numbered, renderSourceBlocks, type RetrievedSource } from "./grounding/sourceBlocks";
import { cachedAlerts, sharedCachedAlerts } from "./alerts/cache";
import type { AlertsPort } from "./alerts/port";
import { isPinned, matchAlerts, pinnedAlerts, toAlertSources } from "./alerts/source";
import type { FoodSearchPort } from "./food/port";
import type { LedgerPort } from "./guards/ledger";
import type { ChatKv } from "./kv/valkey";
import type { RateLimitPort } from "./guards/rateLimit";
import type { MetricsPort, RequestMetric } from "./metrics/requestMetrics";
import { hashId } from "./privacy";
import { isMenuListing, retrieveFood } from "./food/source";
import { retrieveHelp } from "./help/source";
import { LlmUpstreamError, type LlmCallInfo, type LlmPort, type Plan } from "./llm/port";
import { consoleLogger, errorFields, type Logger } from "./log";
import type { NewsSearchPort } from "./news/port";
import { retrieveNews } from "./news/source";
import { newsWindow, resolveTimeRange, startsAfterToday } from "./timeRange";
import {
  mapOnlyText,
  mapViewSource,
  noMenuText,
  noResultsText,
  noValidCitationsText,
  outOfScopeText,
  newsRangeClampedNotice,
  pinnedAlertsNotice,
  staleFoodText,
  staleNewsText,
  unavailableNotice,
} from "./refusals/templates";
import { answerLanguage, mapDistrict, resolveScope } from "./resolver";
import { UpstreamError, type UpstreamDomain } from "./upstream/http";

export interface ChatAppDeps {
  llm: LlmPort;
  food: FoodSearchPort;
  alerts: AlertsPort;
  news: NewsSearchPort;
  /** Per-visitor and per-IP limits, checked before the stream opens (ADR-0007). */
  rateLimit?: RateLimitPort;
  /** The global Daily LLM Ledger, checked before the Planner call (ADR-0007). */
  ledger?: LedgerPort;
  /** The shared Valkey (chat:* keys): the alerts-list cache. Without it, the cache is per instance. */
  kv?: ChatKv;
  /** One anonymized metrics row per request (ADR-0008). */
  metrics?: MetricsPort;
  /** The salt of hashed Visitor IDs and IPs (CHAT_ID_SALT). */
  idSalt?: string;
  /** The clock for active alerts and BST dates ("yesterday"). Defaults to the system clock. */
  now?: () => Date;
  /** Git SHA or semver of the build, reported by /health. */
  version?: string;
  /** Where a turn that fails is logged (never its Question or Answer). */
  logger?: Logger;
  /** The CORS allowlist (cors.ts patterns). Without it no CORS headers are sent (server-to-server only). */
  corsOrigins?: readonly string[];
}

/** Every domain a turn's Intent needs failed upstream: the turn ends `error {upstream_down}`. */
class RetrievalUnavailableError extends Error {
  constructor(domains: UpstreamDomain[]) {
    super(`upstreams unavailable: ${domains.join(", ")}`);
    this.name = "RetrievalUnavailableError";
  }
}

/** Smalltalk and platform help are exempt from grounding; every other Intent states facts (ADR-0004). */
const isFactual = (plan: Plan) => plan.intents.some((i) => i !== "smalltalk" && i !== "platform_help");

/** The data domains a Plan's intents ask about, for metrics. */
function domainsOf(plan: Plan): string[] {
  const domains = new Set<string>();
  for (const intent of plan.intents) {
    if (intent === "food_find" || intent === "food_detail") domains.add("food");
    else if (intent === "news_search") domains.add("news");
    else if (intent === "alerts_check") domains.add("alerts");
    else if (intent === "platform_help") domains.add("help");
  }
  return [...domains];
}

export function createChatApp(deps: ChatAppDeps) {
  const app = new Hono();
  const now = deps.now ?? (() => new Date());
  const logger = deps.logger ?? consoleLogger;
  const localAlerts = cachedAlerts(deps.alerts, now);
  const alerts = deps.kv ? sharedCachedAlerts(deps.alerts, deps.kv, localAlerts) : localAlerts;
  if (deps.corsOrigins) app.use("*", corsAllowlist(deps.corsOrigins));

  // Liveness only (contract §6): never touches providers, Valkey or Supabase.
  app.get("/health", (c) => {
    c.header("cache-control", "no-store");
    return c.json({ status: "ok", service: "rag_chatbot", version: deps.version ?? "dev", time: toBstIso(new Date()) });
  });

  app.post("/api/v1/chat", async (c) => {
    const parsed = ChatRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return c.json(errorBody("bad_request", "Invalid chat request."), 400);
    const request = parsed.data;

    // The turn's metrics row (ADR-0008): what happened, never what was asked or answered.
    const startedAt = performance.now();
    const turn: { plan?: Plan; done?: DoneEventData; llm?: Omit<LlmCallInfo, "attempts">; llmCalls?: number } = {};
    const recordTurn = (outcome?: RequestMetric["outcome"]) =>
      deps.metrics?.record({
        visitor_hash: hashId("visitor", request.visitor_id, deps.idSalt),
        outcome: outcome ?? turn.done?.outcome ?? "error",
        refusal_reason: turn.done?.refusal_reason ?? null,
        intents: turn.plan?.intents ?? [],
        domains: turn.plan ? domainsOf(turn.plan) : [],
        answer_lang: turn.done?.answer_lang ?? null,
        provider: turn.done?.provider ?? turn.llm?.provider ?? null,
        model: turn.done?.model ?? turn.llm?.model ?? null,
        fallback_used: turn.done?.fallback_used ?? turn.llm?.fallback_used ?? false,
        llm_calls: turn.done?.usage.llm_calls ?? turn.llmCalls ?? 0,
        input_tokens: turn.done?.usage.input_tokens ?? 0,
        output_tokens: turn.done?.usage.output_tokens ?? 0,
        latency_ms: performance.now() - startedAt,
      });

    if (deps.rateLimit) {
      const decision = await deps.rateLimit.hit({
        visitorId: request.visitor_id,
        ip: clientIp(c.req.header("x-forwarded-for")),
      });
      // Not written to request_metrics: a flood of denied requests must not become a flood of writes.
      if (!decision.allowed) {
        c.header("retry-after", String(decision.retryAfterSeconds));
        return c.json(errorBody("rate_limited", "Too many questions; try again shortly.", decision.retryAfterSeconds), 429);
      }
    }
    if (deps.ledger && !(await deps.ledger.reserve())) {
      const retryAfter = secondsUntilBstMidnight(now());
      c.header("retry-after", String(retryAfter));
      await recordTurn("busy");
      return c.json(errorBody("busy", "The assistant has reached today's limit; try again tomorrow.", retryAfter), 503);
    }

    const run = async (stream: SSEStreamingApi) => {
      const send = (e: ChatSseEvent) => {
        if (e.event === "done") turn.done = e.data;
        return stream.writeSSE({ event: e.event, data: JSON.stringify(e.data) });
      };

      await send({ event: "status", data: { state: "planning" } });
      turn.llmCalls = 1;
      const planned = await deps.llm.plan({
        question: request.question,
        history: request.history.map((turn) => ({ ...turn, text: stripCitationMarkers(turn.text) })),
        today: bstDate(now()),
      });
      await countRetries(planned.attempts);

      const { plan } = planned;
      turn.llm = { provider: planned.provider, model: planned.model, fallback_used: planned.fallback_used };
      turn.plan = plan;
      const answerLang = answerLanguage(request.question, plan, request.context.lang);

      // A templated reply decided before the Composer: sources, the template as delta, done. No Composer call.
      const templated = async (
        text: string,
        end: Pick<DoneEventData, "outcome" | "refusal_reason" | "clarification">,
        sources: Source[] = [],
      ) => {
        await send({ event: "sources", data: { sources } });
        await send({ event: "delta", data: { text } });
        await send({
          event: "done",
          data: {
            ...end,
            answer_lang: answerLang,
            provider: planned.provider,
            model: planned.model,
            fallback_used: planned.fallback_used,
            usage: { llm_calls: 1, ...planned.usage },
          },
        });
      };
      const refuse = (reason: RefusalReason, text: string) =>
        templated(text, { outcome: "refused", refusal_reason: reason, clarification: null });
      const clarify = ({ text, clarification }: ClarificationReply) =>
        templated(text, { outcome: "clarified", refusal_reason: null, clarification });

      if (plan.intents.includes("unsupported_domain") && plan.unsupported_domain) {
        const view = plan.unsupported_domain;
        return templated(mapOnlyText(view, answerLang), { outcome: "refused", refusal_reason: "unsupported_domain", clarification: null }, [
          mapViewSource(view, mapDistrict(plan, request.context.selected_district_pcode)),
        ]);
      }
      if (plan.intents.includes("out_of_scope")) return refuse("out_of_scope", outOfScopeText(answerLang));

      // The contract needs 2 to 5 options: a single reading is no choice, so the Plan goes ahead.
      if (plan.clarify && plan.clarify.options.length >= 2) return clarify(intentClarification(plan.clarify, answerLang));
      const scope = resolveScope(plan, request.context.selected_district_pcode);
      if (scope.status === "ambiguous") return clarify(placeClarification(scope.candidates, answerLang));

      // Retrieval: every Port runs in parallel. Pinned Alerts (ADR-0004): whatever the Intent, a
      // resolved district brings its active extreme/severe alerts.
      const district = scope.place?.district_pcode ?? null;
      const wantsFood = plan.intents.includes("food_find") && !!plan.food;
      const wantsHelp = plan.intents.includes("platform_help") && !!plan.help_topic;
      const wantsNews = plan.intents.includes("news_search") && !!plan.news;
      const checksAlerts = plan.intents.includes("alerts_check");
      const wantsAlerts = checksAlerts || district !== null;
      const at = now();
      const timeRange = resolveTimeRange(plan.time_range, at);
      const window = newsWindow(timeRange, at);
      // stale_data: no news exists yet for days after today, so there is nothing to search.
      const newsStale = wantsNews && startsAfterToday(timeRange, at);
      if (wantsFood) await send({ event: "status", data: { state: "searching:food" } });
      if (wantsNews) await send({ event: "status", data: { state: "searching:news" } });
      if (wantsAlerts) await send({ event: "status", data: { state: "searching:alerts" } });
      if (wantsHelp) await send({ event: "status", data: { state: "searching:help" } });
      // Partial failures degrade (ticket 0014): a Port whose upstream fails is dropped with a warning
      // and named in a notice. Any other error is a bug and still fails the turn (`internal`).
      const failed: UpstreamDomain[] = [];
      const attempt = async <T,>(domain: UpstreamDomain, wanted: boolean, work: () => Promise<T[]>): Promise<T[]> => {
        if (!wanted) return [];
        try {
          return await work();
        } catch (err) {
          if (!(err instanceof UpstreamError)) throw err;
          failed.push(domain);
          logger.warn("retrieval: upstream unavailable, answering without it", { domain, ...errorFields(err) });
          return [];
        }
      };
      const searchesNews = wantsNews && !newsStale;
      const [food, news, alertList] = await Promise.all([
        attempt("food", wantsFood, () => retrieveFood(deps.food, plan.food!, scope.place, 1, answerLang)),
        attempt("news", searchesNews, () => retrieveNews(deps.news, plan.news!, scope.place, window, 1, answerLang)),
        attempt("alerts", wantsAlerts, () => alerts.list().then((r) => r.items)),
      ]);
      // upstream_down only when every domain the Intent needs failed. Pinned Alerts are secondary,
      // and a Help Card (checked in, never down) can always answer.
      const needed = [wantsFood && "food", searchesNews && "news", checksAlerts && "alerts"].filter(
        (d): d is UpstreamDomain => !!d,
      );
      if (needed.length > 0 && !wantsHelp && needed.every((d) => failed.includes(d))) {
        throw new RetrievalUnavailableError(needed);
      }
      const notice = unavailableNotice(failed, answerLang);
      const checked = checksAlerts ? matchAlerts(alertList, plan.alerts ?? {}, district, at) : [];
      const domain: RetrievedSource[] = [
        ...food,
        ...news,
        ...toAlertSources(checked, 1, answerLang, (a) => isPinned(a, district, at)),
      ];
      if (wantsHelp) domain.push(retrieveHelp(1, plan.help_topic!, answerLang));
      // A Pinned Alert already in the answer's own Sources is listed once.
      const unlisted = pinnedAlerts(alertList, district, at).filter((a) => !checked.includes(a));
      const pinned = toAlertSources(unlisted, 1, answerLang, () => true);

      // A Refusal after Retrieval still shows the Pinned Alerts, cited by the template.
      const refuseCitingPinned = (reason: RefusalReason, text: string) => {
        const sources = numbered(pinned).map((r) => r.source);
        return templated(
          text + pinnedAlertsNotice(sources, answerLang) + notice,
          { outcome: "refused", refusal_reason: reason, clarification: null },
          sources,
        );
      };
      // stale_data: the Question names explicit dates after the Food dataset was built. A relative
      // time ("today", "this week") is about News/Alerts freshness; the Food snapshot still answers it.
      const datasetVersion = food[0]?.source.type === "food" ? food[0].source.dataset_version : null;
      const explicitRange = plan.time_range && !("relative" in plan.time_range) ? timeRange : null;
      if (datasetVersion && explicitRange && explicitRange.from > datasetVersion) {
        return refuseCitingPinned("stale_data", staleFoodText(datasetVersion, answerLang));
      }
      if (newsStale) return refuseCitingPinned("stale_data", staleNewsText(bstDate(at), answerLang));
      if (domain.length === 0 && isFactual(plan)) {
        // Food was searched and answered: an empty menu listing has a more exact reply.
        const noMenus = wantsFood && !failed.includes("food") && isMenuListing(plan.food!);
        return refuseCitingPinned("no_results", noMenus ? noMenuText(scope.place, answerLang) : noResultsText(answerLang));
      }

      const retrieved = numbered([...domain, ...pinned]);
      await send({ event: "sources", data: { sources: retrieved.map((r) => r.source) } });

      await send({ event: "status", data: { state: "composing" } });
      await deps.ledger?.record();
      turn.llmCalls = 2;
      const composition = await deps.llm.compose({
        question: request.question,
        sourceBlocks: renderSourceBlocks(retrieved),
        answerLang,
      });
      await countRetries(composition.attempts);
      const fallbackUsed = planned.fallback_used || composition.fallback_used;
      turn.llm = { provider: composition.provider, model: composition.model, fallback_used: fallbackUsed };
      let answer = "";
      for await (const text of guardCitations(composition.chunks, retrieved.length)) {
        answer += text;
        if (text) await send({ event: "delta", data: { text } });
      }
      const usage = await composition.usage;

      const refused = isFactual(plan) && !hasValidCitation(answer, retrieved.length);
      if (refused) {
        await send({ event: "replace", data: { text: noValidCitationsText(answerLang), reason: "no_valid_citations" } });
      } else {
        const clamped = news.length > 0 && window.clamped ? newsRangeClampedNotice(window.from, window.to, answerLang) : "";
        if (clamped + notice) await send({ event: "delta", data: { text: clamped + notice } });
      }

      await send({
        event: "done",
        data: {
          outcome: refused ? "refused" : "answered",
          refusal_reason: refused ? "no_valid_citations" : null,
          clarification: null,
          answer_lang: answerLang,
          provider: composition.provider,
          model: composition.model,
          fallback_used: fallbackUsed,
          usage: {
            llm_calls: 2,
            input_tokens: planned.usage.input_tokens + usage.input_tokens,
            output_tokens: planned.usage.output_tokens + usage.output_tokens,
          },
        },
      });
    };

    /** The Ledger counted each stage's first request up front; fallbacks and re-asks are counted here. */
    const countRetries = async (attempts: number) => {
      for (let i = 1; i < attempts; i++) await deps.ledger?.record();
    };

    return streamSSE(c, async (stream) => {
      try {
        await run(stream);
      } catch (err) {
        // Mid-stream failures end the turn with `error` (contract §3): never a second provider after a delta.
        const llmDown = err instanceof LlmUpstreamError;
        const upstream = llmDown || err instanceof RetrievalUnavailableError;
        if (llmDown) await countRetries(err.attempts);
        logger.warn(
          llmDown
            ? "chat turn: LLM providers unavailable"
            : upstream
              ? "chat turn: every upstream the Question needs is unavailable"
              : "chat turn failed",
          errorFields(err),
        );
        const data = upstream
          ? { code: "upstream_down" as const, message: "The assistant is unavailable right now; please try again." }
          : { code: "internal" as const, message: "Something went wrong; please try again." };
        await stream.writeSSE({ event: "error", data: JSON.stringify(data) }).catch(() => {});
      } finally {
        await recordTurn();
      }
    });
  });

  return app;
}
