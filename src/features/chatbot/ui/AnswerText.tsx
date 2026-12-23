"use client";
// Answer text with Citation Markers: each `[n]` that matches a Source becomes a link to it
// (contract §7.3); a `[n]` without a Source stays plain text.
import { Fragment, type ReactNode } from "react";
import type { ChatLang, Source } from "../contract/schemas";
import { localDigits } from "./i18n";

const MARKER = /\[(\d{1,3})\]/g;
/** A run of markers, the space before it and the punctuation after it. */
const MARKER_RUN = /[ \t\u00a0]*(\[\d{1,3}\](?:[ ,]*\[\d{1,3}\])*)([।.,;:!?]*)/g;
/** A marker that is still arriving, held back so "[1" never flashes as text. */
const HALF_MARKER = /[ \t\u00a0]*\[\d{0,3}$/;
/** Marks a number that belongs to the word before it. */
const JOINER = "\u2060";

export function citedNumbers(text: string): Set<number> {
  return new Set(Array.from(text.matchAll(MARKER), (m) => Number(m[1])));
}

type Part = string | { n: number; at: number };

/** Splits an answer so numbers follow the sentence mark: "পারেন [1]।" reads "পারেন।¹". */
export function answerParts(text: string, known: ReadonlySet<number>, streaming = false): Part[] {
  const shown = streaming ? text.replace(HALF_MARKER, "") : text;
  const parts: Part[] = [];
  let last = 0;
  for (const run of shown.matchAll(MARKER_RUN)) {
    const markers = Array.from(run[1].matchAll(MARKER), (m) => ({ n: Number(m[1]), at: run.index + m.index }));
    if (!markers.every((m) => known.has(m.n))) {
      // At least one number has no source: leave the writer's text alone and link what we can.
      let from = last;
      for (const m of run[0].matchAll(MARKER)) {
        if (!known.has(Number(m[1]))) continue;
        const at = run.index + m.index;
        parts.push(shown.slice(from, at), { n: Number(m[1]), at });
        from = at + m[0].length;
      }
      last = from;
      continue;
    }
    parts.push(shown.slice(last, run.index) + run[2]);
    for (const m of markers) parts.push(JOINER, m);
    last = run.index + run[0].length;
  }
  parts.push(shown.slice(last));
  return parts.filter((p) => p !== "");
}

export function AnswerText(props: {
  text: string;
  sources: Source[];
  lang: ChatLang;
  streaming?: boolean;
  onOpen: (s: Source) => void;
  label: (s: Source) => string;
}) {
  const { lang } = props;
  const byN = new Map(props.sources.map((s) => [s.n, s]));
  const parts = answerParts(props.text, new Set(byN.keys()), props.streaming);

  const number = (p: { n: number; at: number }, i: number) => {
    const source = byN.get(p.n)!;
    // Neighbouring numbers share the gap between them, so their hit areas never overlap.
    const prev = typeof parts[i - 2] === "object";
    const next = typeof parts[i + 2] === "object" && parts[i + 1] === JOINER;
    return (
      <button
        key={`c${p.at}`}
        type="button"
        data-testid="citation"
        onClick={() => props.onOpen(source)}
        aria-label={`${localDigits(p.n, lang)}: ${props.label(source)}`}
        title={props.label(source)}
        className={
          "relative -top-1 mx-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded bg-[#D9650E]/15 px-1 text-[11px] leading-none font-semibold tabular-nums text-[#A64006] hover:bg-[#D9650E]/25 dark:bg-[#F0851B]/20 dark:text-[#FCD34D] dark:hover:bg-[#F0851B]/30 " +
          "after:absolute after:-inset-y-3 after:content-[''] " +
          (prev ? "after:-left-0.5 " : "after:-left-3 ") +
          (next ? "after:-right-0.5" : "after:-right-3")
        }
      >
        {localDigits(p.n, lang)}
      </button>
    );
  };

  const out: ReactNode[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (typeof p !== "string") {
      out.push(number(p, i));
      continue;
    }
    if (parts[i + 1] !== JOINER && p !== JOINER) {
      out.push(<Fragment key={i}>{p}</Fragment>);
      continue;
    }
    // The last word and its numbers move to the next line as one box. A word wider than the whole
    // line still breaks inside that box.
    const word = p === JOINER ? "" : (p.match(/\S+$/)?.[0] ?? "");
    if (p !== JOINER) out.push(<Fragment key={i}>{p.slice(0, p.length - word.length)}</Fragment>);
    const held: ReactNode[] = [];
    let k = p === JOINER ? i : i + 1;
    const first = parts[k + 1] as { at: number };
    for (; parts[k] === JOINER; k += 2) held.push(JOINER, number(parts[k + 1] as { n: number; at: number }, k + 1));
    out.push(
      <span key={`w${first.at}`} className="inline-block max-w-full">
        {word}
        {held.map((h, j) => <Fragment key={j}>{h}</Fragment>)}
      </span>,
    );
    i = k - 1;
  }

  return <span className="whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">{out}</span>;
}
