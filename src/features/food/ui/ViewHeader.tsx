"use client";
// The top of a view that replaced the feed.
import { STRINGS, type Language } from "./i18n";
import { QUIET } from "./styles";

export function ViewHeader({ title, onBack, language }: { title: string; onBack: () => void; language: Language }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" className={QUIET} onClick={onBack}>
        <span aria-hidden="true">←</span>{STRINGS[language].back}
      </button>
      <h3 data-view-heading tabIndex={-1} className="focus:outline-none min-w-0 truncate text-sm font-semibold text-[var(--hud-text)]">{title}</h3>
    </div>
  );
}
