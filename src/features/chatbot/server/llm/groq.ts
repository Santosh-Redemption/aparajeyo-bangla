// Groq adapter, OpenAI-compatible (ADR-0007, fallback provider). Checked against the Groq docs on 2026-12-10:
// - POST https://api.groq.com/openai/v1/chat/completions, Authorization: Bearer.
// - Planner: temperature 0 and response_format json_schema with strict: true (supported on gpt-oss-20b
//   and -120b; every property required, additionalProperties false, nullable as a null union).
//   Structured outputs can't stream, so only the Planner uses them.
// - gpt-oss reasoning: reasoning_effort "low"; include_reasoning false keeps it out of the response
//   (reasoning_format is not supported on gpt-oss).
// - Streaming: data-only SSE ending in [DONE]; text in choices[0].delta.content; usage in the last
//   chunk's x_groq.usage (or usage), as prompt_tokens / completion_tokens.
import { ZERO_USAGE, parseEvent, postJson, postSse, type Fetch, type LlmProvider, type ProviderRequest } from "./http";
import type { LlmUsage } from "./port";

const URL = "https://api.groq.com/openai/v1/chat/completions";
/** Reasoning tokens count against this too. */
const COMPOSER_MAX_COMPLETION_TOKENS = 2048;

const messages = (request: ProviderRequest) => [
  { role: "system", content: request.system },
  { role: "user", content: request.user },
];

function usageOf(usage: any): LlmUsage {
  return { input_tokens: usage?.prompt_tokens ?? 0, output_tokens: usage?.completion_tokens ?? 0 };
}

export function groq(deps: { apiKey: string; fetch?: Fetch }): LlmProvider {
  const fetch = deps.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const headers = { authorization: `Bearer ${deps.apiKey}` };

  return {
    name: "groq",
    async json(request) {
      const response = await postJson(
        fetch,
        URL,
        headers,
        {
          model: request.model,
          messages: messages(request),
          temperature: 0,
          reasoning_effort: "low",
          include_reasoning: false,
          response_format: {
            type: "json_schema",
            json_schema: { name: request.schemaName, strict: true, schema: request.schema },
          },
        },
        request.signal,
      );
      const content = response?.choices?.[0]?.message?.content;
      return { text: typeof content === "string" ? content : "", usage: usageOf(response?.usage) };
    },
    async *stream(request) {
      let usage = ZERO_USAGE;
      const events = postSse(
        fetch,
        URL,
        headers,
        {
          model: request.model,
          messages: messages(request),
          stream: true,
          reasoning_effort: "low",
          include_reasoning: false,
          max_completion_tokens: COMPOSER_MAX_COMPLETION_TOKENS,
        },
        request.signal,
      );
      for await (const data of events) {
        const event = parseEvent(data);
        const reported = event.x_groq?.usage ?? event.usage;
        if (reported) usage = usageOf(reported);
        const text = event.choices?.[0]?.delta?.content;
        if (typeof text === "string" && text) yield text;
      }
      return usage;
    },
  };
}
