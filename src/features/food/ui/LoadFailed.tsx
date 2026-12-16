"use client";
// A read that failed, with a way to repeat it.
import { STRINGS, type Language } from "./i18n";
import { QUIET } from "./styles";

export function LoadFailed({ text, onRetry, language }: { text: string; onRetry: () => void; language: Language }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-2 text-sm text-[var(--hud-text-muted)]">
      <span>{text}</span>
      <button type="button" className={QUIET} onClick={onRetry}>{STRINGS[language].tryAgain}</button>
    </div>
  );
}
