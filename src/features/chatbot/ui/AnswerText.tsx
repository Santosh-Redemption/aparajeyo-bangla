"use client";
// Answer text with Citation Markers: each `[n]` that matches a Source becomes a link to it
// (contract §7.3); a `[n]` without a Source stays plain text.
import { Fragment, type ReactNode } from "react";
import type { Source } from "../contract/schemas";

const MARKER = /\[(\d{1,3})\]/g;

export function citedNumbers(text: string): Set<number> {
  return new Set(Array.from(text.matchAll(MARKER), (m) => Number(m[1])));
}

export function AnswerText(props: { text: string; sources: Source[]; onOpen: (s: Source) => void; label: (s: Source) => string }) {
  const byN = new Map(props.sources.map((s) => [s.n, s]));
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of props.text.matchAll(MARKER)) {
    const source = byN.get(Number(m[1]));
    if (!source) continue;
    parts.push(props.text.slice(last, m.index));
    parts.push(
      <button
        key={`c${m.index}`}
        type="button"
        data-testid="citation"
        onClick={() => props.onOpen(source)}
        title={props.label(source)}
        className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded bg-[#D9650E]/15 px-1 align-super text-[10px] font-semibold text-[#A64006] hover:bg-[#D9650E]/25 dark:bg-[#F0851B]/20 dark:text-[#FCD34D] dark:hover:bg-[#F0851B]/30"
      >
        {source.n}
      </button>,
    );
    last = m.index + m[0].length;
  }
  parts.push(props.text.slice(last));
  return (
    <span className="whitespace-pre-wrap">
      {parts.map((p, i) => (
        <Fragment key={i}>{p}</Fragment>
      ))}
    </span>
  );
}
