"use client";
// A read that failed, with a way to repeat it.
import { STRINGS, type Language } from "./i18n";
import { QUIET } from "./styles";

interface LoadFailedProps {
  text: string;
  onRetry: () => void;
  language: Language;
  /** The button's words, when not "Try again". */
  action?: string;
}

export function LoadFailed({ text, onRetry, language, action }: LoadFailedProps) {
  return (
    <div role="alert" className="flex items-center justify-between gap-2 text-sm text-[var(--hud-text-muted)]">
      <span>{text}</span>
      <button type="button" className={QUIET} onClick={onRetry}>{action ?? STRINGS[language].tryAgain}</button>
    </div>
  );
}
