// The real LlmPort: an ordered chain of providers (Gemini, then Groq) with ADR-0007's fallback rules.
// - Fall through to the next provider on HTTP 429/5xx, a network fault, a Planner timeout (4 s per
//   request) or no Composer text within 6 s. Any other HTTP status is a bug or bad config: no fallback.
// - Malformed Planner JSON is re-asked once on the same provider, then falls through.
// - compose() resolves only once the first text has arrived: from then on the provider is fixed, and a
//   broken or stalled stream (15 s without text) ends the Answer with LlmUpstreamError.
import { consoleLogger, errorFields, type Logger } from "../log";
import { ProviderError, type LlmProvider } from "./http";
import { PLAN_JSON_SCHEMA, parsePlan } from "./planSchema";
import { composerPrompt, plannerPrompt } from "./prompts";
import { LlmUpstreamError, type Composition, type LlmPort, type LlmUsage } from "./port";

export interface ChainLink {
  provider: LlmProvider;
  plannerModel: string;
  composerModel: string;
}

export interface LlmTimeouts {
  /** Each Planner request. */
  plannerMs: number;
  /** From a Composer request to its first text. */
  composerFirstTokenMs: number;
  /** Between two pieces of Composer text, once streaming. */
  composerIdleMs: number;
}

export const DEFAULT_TIMEOUTS: LlmTimeouts = { plannerMs: 4_000, composerFirstTokenMs: 6_000, composerIdleMs: 15_000 };

const add = (a: LlmUsage, b: LlmUsage): LlmUsage => ({
  input_tokens: a.input_tokens + b.input_tokens,
  output_tokens: a.output_tokens + b.output_tokens,
});

const timedOut = (what: string) => new ProviderError(`${what} timed out`, true);

/** Races `work` against a timer that aborts it with a retryable timeout. */
async function within<T>(ms: number, what: string, controller: AbortController, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = timedOut(what);
      controller.abort(err);
      reject(err);
    }, ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function providerLlm(deps: { chain: ChainLink[]; timeouts?: Partial<LlmTimeouts>; logger?: Logger }): LlmPort {
  if (deps.chain.length === 0) throw new Error("providerLlm needs at least one provider");
  const timeouts = { ...DEFAULT_TIMEOUTS, ...deps.timeouts };
  const logger = deps.logger ?? consoleLogger;

  /** Logs a failed provider call (never the prompt or reply) and says whether the chain may go on. */
  function failed(stage: "planner" | "composer", link: ChainLink, model: string, err: unknown): boolean {
    const retryable = err instanceof ProviderError && err.retryable;
    logger.warn(`llm ${stage}: ${link.provider.name} failed`, {
      provider: link.provider.name,
      model,
      status: err instanceof ProviderError ? err.status : null,
      fallback: retryable,
      ...errorFields(err),
    });
    return retryable;
  }

  return {
    async plan(input) {
      let attempts = 0;
      let usage: LlmUsage = { input_tokens: 0, output_tokens: 0 };
      for (const [i, link] of deps.chain.entries()) {
        const model = link.plannerModel;
        try {
          for (const reask of [false, true]) {
            attempts += 1;
            const controller = new AbortController();
            const reply = await within(
              timeouts.plannerMs,
              "planner",
              controller,
              link.provider.json({
                ...plannerPrompt(input, reask),
                model,
                schemaName: "plan",
                schema: PLAN_JSON_SCHEMA,
                signal: controller.signal,
              }),
            );
            usage = add(usage, reply.usage);
            const plan = parsePlan(reply.text);
            if (plan) return { plan, usage, provider: link.provider.name, model, fallback_used: i > 0, attempts };
            logger.warn("llm planner: malformed plan", { provider: link.provider.name, model, reask });
          }
        } catch (err) {
          if (!failed("planner", link, model, err)) throw new LlmUpstreamError("planner request failed", attempts);
        }
      }
      throw new LlmUpstreamError("no provider produced a plan", attempts);
    },

    async compose(input) {
      const prompt = composerPrompt(input);
      let attempts = 0;
      for (const [i, link] of deps.chain.entries()) {
        const model = link.composerModel;
        attempts += 1;
        const controller = new AbortController();
        const stream = link.provider.stream({ ...prompt, model, signal: controller.signal });
        /** The next non-empty text, or the usage once the stream ends. */
        const next = async (ms: number): Promise<{ text: string } | { usage: LlmUsage }> => {
          while (true) {
            const r = await within(ms, "composer", controller, stream.next());
            if (r.done) return { usage: r.value };
            if (r.value) return { text: r.value };
          }
        };
        let first: string;
        try {
          const r = await next(timeouts.composerFirstTokenMs);
          if (!("text" in r)) throw new ProviderError("empty composition", true);
          first = r.text;
        } catch (err) {
          controller.abort();
          if (!failed("composer", link, model, err)) throw new LlmUpstreamError("composer request failed", attempts);
          continue;
        }

        let settle!: (usage: LlmUsage) => void;
        const usage = new Promise<LlmUsage>((resolve) => (settle = resolve));
        async function* chunks(): AsyncGenerator<string> {
          let ended = false;
          try {
            yield first;
            while (true) {
              const r = await next(timeouts.composerIdleMs);
              if ("usage" in r) {
                ended = true;
                settle(r.usage);
                return;
              }
              yield r.text;
            }
          } catch (err) {
            failed("composer", link, model, err);
            throw new LlmUpstreamError("composer stream broke after its first text", 0);
          } finally {
            if (!ended) {
              controller.abort();
              settle({ input_tokens: 0, output_tokens: 0 });
            }
          }
        }
        const composition: Composition = {
          provider: link.provider.name,
          model,
          fallback_used: i > 0,
          attempts,
          chunks: chunks(),
          usage,
        };
        return composition;
      }
      throw new LlmUpstreamError("no provider composed an answer", attempts);
    },
  };
}
