"use client";
// Conversation state for one panel (contract §7). The server is stateless, so the client keeps the
// turns and sends the last ≤6 as History, using the text the user saw (after any `replace`).
import { useCallback, useEffect, useRef, useState } from "react";
import { HISTORY_MAX_TURNS, TURN_MAX_CHARS, type ChatRequest } from "../contract/schemas";
import { streamChat, type ChatErrorCode, type ChatStreamEvent, type DoneEventData, type Source } from "./chatClient";
import { getVisitorId } from "./visitorId";

export type StatusState = Extract<ChatStreamEvent, { event: "status" }>["data"]["state"];

export interface UserMessage {
  id: string;
  role: "user";
  text: string;
}

export interface AssistantMessage {
  id: string;
  role: "assistant";
  /** streaming → done | failed | stopped (aborted by a newer question or unmount). */
  phase: "streaming" | "done" | "failed" | "stopped";
  text: string;
  sources: Source[];
  status: StatusState | null;
  done: DoneEventData | null;
  error: { code: ChatErrorCode; retry_after_s?: number } | null;
  /** The exact request, so Retry can send the same POST again (contract §3.7). */
  request: ChatRequest;
}

export type ChatMessage = UserMessage | AssistantMessage;

export interface ChatStreamOptions {
  baseUrl: string;
  context: ChatRequest["context"];
}

let seq = 0;
const nextId = () => `m${++seq}`;

/** History the server accepts: completed turns only, each 1–2,000 chars, at most the last 6. */
export function buildHistory(messages: ChatMessage[]): ChatRequest["history"] {
  const turns: ChatRequest["history"] = [];
  for (const m of messages) {
    if (m.role === "assistant" && m.phase !== "done") continue;
    const text = m.text.trim().slice(0, TURN_MAX_CHARS);
    if (text) turns.push({ role: m.role, text });
  }
  return turns.slice(-HISTORY_MAX_TURNS);
}

function apply(m: AssistantMessage, e: ChatStreamEvent): AssistantMessage {
  switch (e.event) {
    case "status":
      return { ...m, status: e.data.state };
    case "sources":
      return { ...m, sources: e.data.sources };
    case "delta":
      return { ...m, text: m.text + e.data.text };
    case "replace":
      return { ...m, text: e.data.text };
    case "done":
      return { ...m, phase: "done", status: null, done: e.data };
    case "error":
      return { ...m, phase: "failed", status: null, error: e.data };
  }
}

export function useChatStream({ baseUrl, context }: ChatStreamOptions) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const inFlight = useRef<{ id: string; controller: AbortController } | null>(null);

  const stopInFlight = useCallback(() => {
    const current = inFlight.current;
    if (!current) return;
    current.controller.abort();
    inFlight.current = null;
    setMessages((ms) =>
      ms.map((m) => (m.id === current.id && m.role === "assistant" && m.phase === "streaming" ? { ...m, phase: "stopped", status: null } : m)),
    );
  }, []);

  useEffect(() => stopInFlight, [stopInFlight]);

  const run = useCallback(
    async (id: string, request: ChatRequest) => {
      stopInFlight();
      const controller = new AbortController();
      inFlight.current = { id, controller };
      const update = (fn: (m: AssistantMessage) => AssistantMessage) =>
        setMessages((ms) => ms.map((m) => (m.id === id && m.role === "assistant" ? fn(m) : m)));

      for await (const event of streamChat({ baseUrl, request, signal: controller.signal })) {
        if (controller.signal.aborted) return;
        update((m) => apply(m, event));
      }
      if (inFlight.current?.id === id) inFlight.current = null;
    },
    [baseUrl, stopInFlight],
  );

  const send = useCallback(
    (question: string) => {
      const trimmed = question.trim();
      if (!trimmed) return;
      stopInFlight();
      const request: ChatRequest = {
        question: trimmed,
        history: buildHistory(messages),
        context,
        visitor_id: getVisitorId(),
      };
      const assistant: AssistantMessage = {
        id: nextId(), role: "assistant", phase: "streaming", text: "", sources: [], status: null, done: null, error: null, request,
      };
      setMessages((ms) => [...ms, { id: nextId(), role: "user", text: trimmed }, assistant]);
      void run(assistant.id, request);
    },
    [context, messages, run, stopInFlight],
  );

  const retry = useCallback(
    (id: string) => {
      const target = messages.find((m): m is AssistantMessage => m.id === id && m.role === "assistant");
      if (!target) return;
      setMessages((ms) =>
        ms.map((m) =>
          m.id === id && m.role === "assistant"
            ? { ...m, phase: "streaming", text: "", sources: [], status: null, done: null, error: null }
            : m,
        ),
      );
      void run(id, target.request);
    },
    [messages, run],
  );

  const pending = messages.some((m) => m.role === "assistant" && m.phase === "streaming");
  return { messages, send, retry, pending };
}
