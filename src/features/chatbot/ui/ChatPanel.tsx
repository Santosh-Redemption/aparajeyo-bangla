"use client";
// The Aparajeyo Assistant panel (issue 0006, ADR-0003). The host mounts it and passes `navigate`;
// the panel never touches the Map store. Client-safe: never imports server/.
import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { QUESTION_MAX_CHARS, type ChatLang, type Source } from "../contract/schemas";
import { AnswerText, citedNumbers } from "./AnswerText";
import { STRINGS, type ChatStrings } from "./i18n";
import { useChatDeepLink, type Navigate } from "./useChatDeepLink";
import { useChatStream, type AssistantMessage } from "./useChatStream";
import { useWarmup } from "./useWarmup";
import { prewarmFood, prewarmOnClientLoad } from "./warmup";

export interface ChatPanelProps {
  /** The Map UI language. Panel labels follow it; it is also sent as Map Context. */
  lang: ChatLang;
  /** The Map's selected district (ADM2_PCODE) or null: the Default Scope. */
  selectedDistrictPcode: string | null;
  lens: "map" | "food" | "news";
  /** Applies a relative Map deep link (`/?…`) through the host's URL-state machinery. */
  navigate: Navigate;
  /** Defaults to NEXT_PUBLIC_CHAT_API_BASE_URL. */
  apiBaseUrl?: string;
  /** Food API to pre-warm silently on mount. Defaults to NEXT_PUBLIC_FOOD_API_BASE_URL. */
  foodApiBaseUrl?: string;
  /** Shows a close button when given. */
  onClose?: () => void;
  /** Delay before the cold-start banner (ADR-0003: ~1.5 s). */
  wakeBannerDelayMs?: number;
  /** Pause between /health attempts while waking (default 3 s). Read when a warm-up starts. */
  wakeRetryMs?: number;
  /** Give up waking after this long (default 90 s). Read when a warm-up starts. */
  wakeTimeoutMs?: number;
  className?: string;
}

// Literal `process.env.NEXT_PUBLIC_*` reads, so Next.js inlines them at build time.
const ENV_BASE_URL = typeof process !== "undefined" ? process.env.NEXT_PUBLIC_CHAT_API_BASE_URL : undefined;
const ENV_FOOD_BASE_URL = typeof process !== "undefined" ? process.env.NEXT_PUBLIC_FOOD_API_BASE_URL : undefined;

// The Map imports this module eagerly but mounts the panel only when opened, so start waking the
// APIs on client load, while the user browses. Never on the server, never under the UI tests.
if (typeof window !== "undefined" && process.env.NODE_ENV !== "test") prewarmOnClientLoad(ENV_BASE_URL, ENV_FOOD_BASE_URL);

export function ChatPanel(props: ChatPanelProps) {
  const { lang, selectedDistrictPcode, lens, navigate, onClose, className } = props;
  const t = STRINGS[lang];
  const baseUrl = props.apiBaseUrl ?? ENV_BASE_URL ?? "";
  const warmup = useWarmup(baseUrl, props.wakeBannerDelayMs, { retryEveryMs: props.wakeRetryMs, giveUpAfterMs: props.wakeTimeoutMs });
  const foodBaseUrl = props.foodApiBaseUrl ?? ENV_FOOD_BASE_URL;
  useEffect(() => prewarmFood(foodBaseUrl), [foodBaseUrl]);
  const context = useMemo(
    () => ({ lang, selected_district_pcode: selectedDistrictPcode, lens }),
    [lang, selectedDistrictPcode, lens],
  );
  const { messages, send, retry, pending } = useChatStream({ baseUrl, context });
  const open = useChatDeepLink(navigate);
  const [draft, setDraft] = useState("");

  // While the API wakes, a Send is queued behind the shared warm-up instead of being blocked.
  // Once it gave up ("unreachable"), sends go straight out, as before.
  const gate = () => (warmup.state === "ready" || warmup.state === "unreachable" ? undefined : warmup.whenReady());
  const canSend = !pending && draft.trim().length > 0;
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!canSend) return;
    send(draft, gate());
    setDraft("");
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Bangla IMEs compose with Enter: never submit mid-composition.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  };

  return (
    <section
      lang={lang}
      aria-label={t.title}
      className={
        "flex h-full max-h-[100dvh] w-full flex-col overflow-hidden rounded-2xl border border-slate-200/70 bg-white/95 text-slate-900 shadow-2xl backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/90 dark:text-slate-100 " +
        (className ?? "")
      }
    >
      <header className="flex items-center justify-between gap-2 border-b border-slate-200/70 px-4 py-3 dark:border-slate-800/70">
        <h2 className="text-sm font-semibold">{t.title}</h2>
        {onClose && (
          <button type="button" onClick={onClose} aria-label={t.close} className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            ×
          </button>
        )}
      </header>

      {(warmup.state === "waking" || warmup.state === "unreachable") && (
        <p data-testid="warmup-banner" role="status" className="bg-sky-50 px-4 py-2 text-xs text-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
          {warmup.state === "waking" ? t.waking : t.unreachable}
        </p>
      )}

      <ol aria-live="polite" className="custom-scrollbar flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm">
        {messages.length === 0 && <li className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">{t.empty}</li>}
        {messages.map((m) =>
          m.role === "user" ? (
            <li key={m.id} className="ml-8 rounded-2xl rounded-br-sm bg-emerald-600 px-3 py-2 text-white">
              <span className="whitespace-pre-wrap">{m.text}</span>
            </li>
          ) : (
            <AssistantBubble
              key={m.id}
              m={m}
              t={t}
              lang={lang}
              onOpen={open}
              onRetry={() => retry(m.id, m.wakeFailed ? warmup.rewarm() : gate())}
              onPick={(reply) => send(reply, gate())}
            />
          ),
        )}
      </ol>

      <form onSubmit={submit} className="flex items-end gap-2 border-t border-slate-200/70 p-3 dark:border-slate-800/70">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          maxLength={QUESTION_MAX_CHARS}
          rows={2}
          placeholder={t.placeholder}
          aria-label={t.placeholder}
          className="min-h-10 flex-1 resize-none rounded-xl border border-slate-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700"
        />
        <button
          type="submit"
          disabled={!canSend}
          className="rounded-xl bg-emerald-600 px-3 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          {t.send}
        </button>
      </form>
    </section>
  );
}

function AssistantBubble(props: {
  m: AssistantMessage;
  t: ChatStrings;
  lang: ChatLang;
  onOpen: (s: Source) => boolean;
  onRetry: () => void;
  onPick: (reply: string) => void;
}) {
  const { m, t, lang } = props;
  const title = (s: Source) => (lang === "bn" ? s.title_bn : s.title_en);
  const attributions = footerAttributions(m.text, m.sources);
  const canRetry = m.phase === "failed" && (m.wakeFailed || m.error?.code === "upstream_down" || m.error?.code === "internal");
  const options = m.done?.clarification?.options ?? [];

  return (
    <li data-testid="assistant-bubble" data-phase={m.phase} data-queued={m.queued ? "true" : undefined} className="mr-8 rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 dark:bg-slate-900">
      {m.sources.length > 0 && (
        <ul aria-label={t.sources} className="mb-2 flex flex-wrap gap-1.5">
          {m.sources.map((s) => (
            <li key={s.n}>
              <button
                type="button"
                data-testid="source-chip"
                disabled={!s.deep_link}
                onClick={() => props.onOpen(s)}
                className="inline-flex max-w-[16rem] items-center gap-1 rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[11px] hover:border-emerald-500 disabled:cursor-default dark:border-slate-700 dark:bg-slate-950"
              >
                <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">{s.n}</span>
                <span className="truncate">{title(s)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {m.text && <AnswerText text={m.text} sources={m.sources} onOpen={props.onOpen} label={title} />}
      {m.phase === "streaming" && !m.text && (
        <span className={"text-xs text-slate-500 dark:text-slate-400" + (m.queued ? " animate-pulse" : "")}>
          {m.queued ? t.queuedWaking : m.status ? t.status[m.status] : t.status.planning}
        </span>
      )}
      {m.phase === "stopped" && <p className="mt-1 text-xs text-slate-500">{t.stopped}</p>}
      {m.phase === "failed" && m.error && (
        <p role="alert" className="mt-1 text-xs text-rose-700 dark:text-rose-300">
          {m.wakeFailed ? t.wakeFailed : t.error(m.error.code, m.error.retry_after_s)}
          {canRetry && (
            <button type="button" onClick={props.onRetry} className="ml-2 font-semibold underline">
              {t.retry}
            </button>
          )}
        </p>
      )}

      {options.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {options.map((o) => (
            <button
              key={o.reply}
              type="button"
              onClick={() => props.onPick(o.reply)}
              className="rounded-full border border-emerald-600/40 px-2.5 py-1 text-xs text-emerald-800 hover:bg-emerald-600/10 dark:text-emerald-200"
            >
              {lang === "bn" ? o.label_bn : o.label_en}
            </button>
          ))}
        </div>
      )}

      {attributions.length > 0 && (
        <footer data-testid="attribution" className="mt-2 border-t border-slate-200 pt-1 text-[10px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
          {attributions.join(" · ")}
        </footer>
      )}
    </li>
  );
}

/**
 * Each distinct attribution of the cited Sources (contract §5.1), plus every Food Source's
 * attribution: its chip shows OSM/Overture data, and ODbL needs the credit wherever that is shown.
 */
export function footerAttributions(text: string, sources: Source[]): string[] {
  const cited = citedNumbers(text);
  const out = new Set<string>();
  for (const s of sources) if (cited.has(s.n) || s.type === "food") out.add(s.attribution);
  return [...out];
}
