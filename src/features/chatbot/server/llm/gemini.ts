// Gemini REST adapter (ADR-0007, primary provider). Checked against the Gemini API docs on 2026-12-10:
// - generateContent / streamGenerateContent?alt=sse under /v1beta/models/{model}, key in x-goog-api-key.
// - Thinking: generationConfig.thinkingConfig.thinkingLevel "MINIMAL" (the near-off level; Flash-Lite
//   models cannot turn thinking off). Thought parts (part.thought) are never answer text.
// - temperature/topP/topK are ignored by gemini-3.5-flash-lite and slated to return 400: never sent.
// - JSON: responseMimeType "application/json" + responseJsonSchema (JSON Schema, nullable as anyOf null).
// - Usage: usageMetadata.promptTokenCount in; candidatesTokenCount + thoughtsTokenCount out (both billed).
import { ZERO_USAGE, parseEvent, postJson, postSse, type Fetch, type LlmProvider, type ProviderRequest } from "./http";
import type { LlmUsage } from "./port";

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models";
/** ~150 words of English or ~120 of Bangla, with room to spare. */
const COMPOSER_MAX_OUTPUT_TOKENS = 1024;

function body(request: ProviderRequest, generationConfig: Record<string, unknown>) {
  return {
    systemInstruction: { parts: [{ text: request.system }] },
    contents: [{ role: "user", parts: [{ text: request.user }] }],
    generationConfig: { thinkingConfig: { thinkingLevel: "MINIMAL" }, ...generationConfig },
  };
}

/** The answer text of a GenerateContentResponse: every non-thought text part of the first candidate. */
function textOf(response: any): string {
  const parts: any[] = response?.candidates?.[0]?.content?.parts ?? [];
  return parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text as string).join("");
}

function usageOf(metadata: any): LlmUsage {
  return {
    input_tokens: metadata?.promptTokenCount ?? 0,
    output_tokens: (metadata?.candidatesTokenCount ?? 0) + (metadata?.thoughtsTokenCount ?? 0),
  };
}

export function gemini(deps: { apiKey: string; fetch?: Fetch }): LlmProvider {
  const fetch = deps.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const headers = { "x-goog-api-key": deps.apiKey };
  const url = (model: string, method: string) => `${BASE_URL}/${encodeURIComponent(model)}:${method}`;

  return {
    name: "gemini",
    async json(request) {
      const response = await postJson(
        fetch,
        url(request.model, "generateContent"),
        headers,
        body(request, { responseMimeType: "application/json", responseJsonSchema: request.schema }),
        request.signal,
      );
      return { text: textOf(response), usage: usageOf(response?.usageMetadata) };
    },
    async *stream(request) {
      let usage = ZERO_USAGE;
      const events = postSse(
        fetch,
        url(request.model, "streamGenerateContent?alt=sse"),
        headers,
        body(request, { maxOutputTokens: COMPOSER_MAX_OUTPUT_TOKENS }),
        request.signal,
      );
      for await (const data of events) {
        const event = parseEvent(data);
        if (event.usageMetadata) usage = usageOf(event.usageMetadata);
        const text = textOf(event);
        if (text) yield text;
      }
      return usage;
    },
  };
}
