"use client";
// The Aparajeyo Assistant panel (issue 0006, ADR-0003). The host mounts it and passes `navigate`;
// the panel never touches the Map store. Client-safe: never imports server/.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { QUESTION_MAX_CHARS, type ChatLang, type Source } from "../contract/schemas";
import { AnswerText, citedNumbers } from "./AnswerText";
import { resetConversation } from "./conversation";
import { STRINGS, localDigits, type ChatStrings } from "./i18n";
import { useChatDeepLink, type Navigate } from "./useChatDeepLink";
import { useChatStream, type AssistantMessage } from "./useChatStream";
import { useFollowAnswer } from "./useFollowAnswer";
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
  const { messages, send, retry, pending, stop } = useChatStream({ baseUrl, context });
  const open = useChatDeepLink(navigate);
  const [draft, setDraft] = useState("");

  const listRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const stopRef = useRef<HTMLButtonElement>(null);
  const lastQuestion = messages.findLast((m) => m.role === "user")?.id;
  useFollowAnswer(listRef, lastQuestion, messages);

  // On touch, focusing the text box would pop the keyboard open over the answer.
  const focusRest = () => (window.matchMedia("(pointer: coarse)").matches ? listRef : inputRef).current?.focus({ preventScroll: true });

  // Send and Stop swap in place, and a starter question goes away once asked. Whichever had focus
  // hands it on, so a keyboard user is never dropped.
  const handFocusOn = useRef(false);
  useLayoutEffect(() => {
    if (!handFocusOn.current) return;
    handFocusOn.current = false;
    // The user has since moved to another control
    const active = document.activeElement;
    if (active && active !== document.body && active !== sendRef.current) return;
    if (pending) stopRef.current?.focus({ preventScroll: true });
    else focusRest();
  }, [pending]);
  const trackFocus = {
    onFocus: () => { handFocusOn.current = true; },
    // No `relatedTarget`: the button was hidden under the focus, not left by the user.
    onBlur: (e: { relatedTarget: EventTarget | null }) => { if (e.relatedTarget) handFocusOn.current = false; },
  };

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
  // The button goes away with the conversation, so focus moves on first.
  const startNewChat = () => {
    focusRest();
    resetConversation();
  };
  const onStop = (e: MouseEvent) => {
    // The second half of a double-click on Send lands here; it is not a wish to stop.
    if (e.detail > 1) return;
    stop();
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
        "flex h-full max-h-[100dvh] w-full flex-col overflow-hidden max-md:pl-[env(safe-area-inset-left)] max-md:pr-[env(safe-area-inset-right)] rounded-2xl border border-amber-950/15 bg-[#FFFDF9] text-[#18110A] shadow-2xl dark:border-amber-500/20 dark:bg-[#120D09] dark:text-[#FAF4EC] " +
        (className ?? "")
      }
    >
      <header className="flex items-center justify-between gap-2 border-b border-amber-950/10 bg-amber-500/[0.06] px-4 py-3 max-md:pt-[max(0.75rem,env(safe-area-inset-top))] dark:border-amber-500/15 dark:bg-amber-500/[0.08]">
        <div className="flex items-center gap-2">
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 64 64"
            fill="none"
            className="shrink-0"
          >
            <path
              d="M 18 14 C 13 10, 8 15, 11 23 C 8 28, 8 36, 10 42 C 12 52, 22 57, 32 57 C 42 57, 52 52, 54 42 C 56 36, 56 28, 53 23 C 56 15, 51 10, 46 14 C 42 12, 37 11.5, 32 11.5 C 27 11.5, 22 12, 18 14 Z"
              fill="#DF6B0E"
            />
            <rect x="30.6" y="13" width="2.8" height="6" rx="1.4" fill="#1A1008" />
            <rect x="24.8" y="14.5" width="2.3" height="4.6" rx="1.15" transform="rotate(-14 26 16.8)" fill="#1A1008" />
            <rect x="36.9" y="14.5" width="2.3" height="4.6" rx="1.15" transform="rotate(14 38 16.8)" fill="#1A1008" />
            <rect x="22.5" y="28.5" width="4.8" height="10.2" rx="2.4" fill="#FFFBEB" stroke="#1A1008" strokeWidth="1.4" />
            <rect x="36.7" y="28.5" width="4.8" height="10.2" rx="2.4" fill="#FFFBEB" stroke="#1A1008" strokeWidth="1.4" />
          </svg>
          <h2 translate="no" className="notranslate text-sm font-semibold">{t.title}</h2>
        </div>
        <div className="-my-1.5 -mr-2 flex items-center gap-1">
          {messages.length > 0 && !pending && (
            <button type="button" data-testid="new-chat" onClick={startNewChat} className="min-h-[44px] rounded-md px-2 text-xs font-semibold text-[#9A3805] hover:bg-amber-900/10 focus-visible:outline-2 focus-visible:outline-[var(--map-brand)] dark:text-[#FDE68A] dark:hover:bg-amber-500/15">
              {t.newChat}
            </button>
          )}
          {onClose && (
            <button type="button" onClick={onClose} aria-label={t.close} className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-amber-950/60 hover:bg-amber-900/10 hover:text-amber-950 dark:text-amber-200/70 dark:hover:bg-amber-500/15 dark:hover:text-amber-100">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      </header>

      {(warmup.state === "waking" || warmup.state === "unreachable") && (
        <p data-testid="warmup-banner" role="status" className="bg-amber-50 px-4 py-2 text-xs text-amber-950 dark:bg-amber-950/50 dark:text-amber-200">
          {warmup.state === "waking" ? t.waking : t.unreachable}
        </p>
      )}

      <ol ref={listRef} tabIndex={-1} aria-live="polite" className="custom-scrollbar relative flex-1 outline-none space-y-3 overflow-y-auto px-4 py-3 text-sm">
        {messages.length === 0 && <li className="py-6 text-center text-xs text-[#6B5744] dark:text-amber-200/65">{t.empty}</li>}
        {messages.length === 0 &&
          (selectedDistrictPcode ? t.askDistrict : t.askCountry).map((question) => (
            <li key={question}>
              <button
                type="button"
                data-testid="starter-question"
                onClick={() => { handFocusOn.current = true; send(question, gate()); }}
                className="min-h-[44px] w-full rounded-xl border border-[#C24E0A]/30 px-3 py-2 text-left text-sm text-[#9A3805] transition-colors hover:bg-[#D9650E]/10 focus-visible:outline-2 focus-visible:outline-[#D9650E] dark:border-[#F0851B]/35 dark:text-[#FDE68A] dark:hover:bg-[#F0851B]/15"
              >
                {question}
              </button>
            </li>
          ))}
        {messages.map((m) =>
          m.role === "user" ? (
            <li key={m.id} data-last-question={m.id === lastQuestion ? "" : undefined} className="ml-8 rounded-2xl rounded-br-sm bg-[#C24E0A] px-3 py-2 text-[#FFFDF7] dark:bg-[#E07410] dark:text-[#160E06]">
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

      <form onSubmit={submit} className="flex items-end gap-2 border-t border-amber-950/10 p-3 max-md:pb-[max(12px,env(safe-area-inset-bottom))] dark:border-amber-500/15">
        <textarea
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          maxLength={QUESTION_MAX_CHARS}
          rows={2}
          enterKeyHint="send"
          placeholder={t.placeholder}
          aria-label={t.placeholder}
          className="min-h-10 flex-1 resize-none rounded-xl border border-amber-950/20 bg-transparent px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--map-brand)] md:text-sm dark:border-amber-500/25"
        />
        {/* Send stays mounted while hidden: the companion reads its disabled state. */}
        <button
          ref={sendRef}
          type="submit"
          disabled={!canSend}
          {...trackFocus}
          className={(pending ? "hidden " : "") + "min-h-[44px] rounded-xl bg-[#C24E0A] px-3 py-2 text-sm font-semibold text-[#FFFDF7] transition-colors hover:bg-[#A64006] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#E07410] dark:text-[#160E06] dark:hover:bg-[#F0851B]"}
        >
          {t.send}
        </button>
        {pending && (
          <button
            ref={stopRef}
            type="button"
            data-testid="chat-stop"
            onClick={onStop}
            {...trackFocus}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#C24E0A]/40 px-3 py-2 text-sm font-semibold text-[#9A3805] transition-colors hover:bg-[#D9650E]/10 dark:border-[#F0851B]/45 dark:text-[#FDE68A] dark:hover:bg-[#F0851B]/15"
          >
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[2px] bg-current" />
            {t.stop}
          </button>
        )}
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
  // Below the text, and only once the turn settles, so chips never flash first or jump while streaming.
  const settled = m.phase !== "streaming";
  const chips = settled ? visibleSources(m.text, m.sources) : [];
  // Mid-stream there are no chips yet: credit what the text already cites.
  const cited = citedNumbers(m.text);
  const attributions = footerAttributions(m.text, settled ? chips : m.sources.filter((s) => cited.has(s.n)));
  const canRetry = m.phase === "stopped" || (m.phase === "failed" && (m.wakeFailed || m.error?.code === "upstream_down" || m.error?.code === "internal"));
  const retryButton = canRetry && (
    <button type="button" onClick={props.onRetry} className="relative ml-2 font-semibold underline after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-['']">
      {t.retry}
    </button>
  );
  const options = m.done?.clarification?.options ?? [];
  // That Refusal's only Source is a button to the Map, not something the text cites.
  const mapLink = m.done?.refusal_reason === "unsupported_domain";

  return (
    <li data-testid="assistant-bubble" data-phase={m.phase} data-queued={m.queued ? "true" : undefined} className="mr-8 rounded-2xl rounded-bl-sm border border-amber-950/10 bg-[#F7F1E8] px-3 py-2 text-[#1A120B] dark:border-amber-500/15 dark:bg-[#1D150E] dark:text-[#F8F1E7]">
      {m.text && <AnswerText text={m.text} sources={m.sources} lang={lang} streaming={m.phase === "streaming"} onOpen={props.onOpen} label={title} />}
      {m.phase === "streaming" && !m.text && (
        <span className={"text-xs text-slate-500 dark:text-slate-400" + (m.queued ? " animate-pulse motion-reduce:animate-none" : "")}>
          {m.queued ? t.queuedWaking : m.status ? t.status[m.status] : t.status.planning}
        </span>
      )}
      {m.phase === "stopped" && (
        <p className="mt-1 text-xs text-[#6B5744] dark:text-amber-200/65">
          {t.stopped}
          {retryButton}
        </p>
      )}
      {m.phase === "failed" && m.error && (
        <p role="alert" className="mt-1 text-xs text-rose-700 dark:text-rose-300">
          {m.wakeFailed ? t.wakeFailed : t.error(m.error.code, m.error.retry_after_s)}
          {retryButton}
        </p>
      )}

      {options.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-x-1.5 gap-y-3">
          {options.map((o) => (
            <button
              key={o.reply}
              type="button"
              onClick={() => props.onPick(o.reply)}
              className="relative min-h-8 rounded-full border border-[#C24E0A]/40 px-3 py-1 text-xs after:absolute after:-inset-x-0.5 after:-inset-y-1.5 after:content-[''] text-[#9A3805] hover:bg-[#D9650E]/10 dark:border-[#F0851B]/45 dark:text-[#FDE68A] dark:hover:bg-[#F0851B]/15"
            >
              {lang === "bn" ? o.label_bn : o.label_en}
            </button>
          ))}
        </div>
      )}

      {chips.length > 0 && (
        <ul aria-label={mapLink ? undefined : t.sources} className="mt-3 flex flex-wrap gap-x-1.5 gap-y-3">
          {chips.map((s) => (
            <li key={s.n} className="min-w-0 max-w-full">
              <button
                type="button"
                data-testid="source-chip"
                disabled={!s.deep_link}
                onClick={() => props.onOpen(s)}
                className="relative inline-flex min-h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-amber-950/20 bg-white px-3 py-1 text-xs after:absolute after:-inset-x-0.5 after:-inset-y-1.5 after:content-[''] hover:border-[#D9650E] disabled:cursor-default dark:border-amber-500/25 dark:bg-[#120D09] dark:hover:border-[#F0851B]"
              >
                {!mapLink && <span className="shrink-0 font-semibold tabular-nums text-[#B84908] dark:text-[#FBBF24]">{localDigits(s.n, lang)}</span>}
                <span className="min-w-0 truncate">{title(s)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {attributions.length > 0 && (
        <footer data-testid="attribution" className="mt-2 border-t border-amber-950/10 pt-1 text-[10px] text-amber-950/60 dark:border-amber-500/15 dark:text-amber-200/65">
          {attributions.join(" · ")}
        </footer>
      )}
    </li>
  );
}

/**
 * The Sources that get a chip: the cited ones, or all of them when the text cites none. A Pinned
 * Alert is a safety warning, so it is shown either way.
 */
function visibleSources(text: string, sources: Source[]): Source[] {
  const cited = citedNumbers(text);
  if (!sources.some((s) => cited.has(s.n))) return sources;
  return sources.filter((s) => cited.has(s.n) || (s.type === "alert" && s.pinned));
}

/**
 * Each distinct attribution of the cited Sources (contract §5.1), plus every shown Food Source's
 * attribution: its chip shows OSM/Overture data, and ODbL needs the credit wherever that is shown.
 */
export function footerAttributions(text: string, sources: Source[]): string[] {
  const cited = citedNumbers(text);
  const out = new Set<string>();
  for (const s of sources) if (cited.has(s.n) || s.type === "food") out.add(s.attribution);
  return [...out];
}
