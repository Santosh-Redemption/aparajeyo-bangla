"use client";
// Tags one place of the district, found by name.
import { useEffect, useId, useState } from "react";
import { SUGGESTED_CATEGORY_STYLE } from "../constants";
import { SEARCH_Q_MAX } from "../contract/enums";
import { getFoodDisplayName } from "../foodService";
import type { FoodSearchResponse } from "../types";
import type { CommunityAccess } from "./access";
import { STRINGS } from "./i18n";
import type { TaggedPlace } from "./storage";
import { CARD, FIELD, LABEL, MUTED, QUIET, SECONDARY } from "./styles";

const RESULTS = 8;
const QUERY_MIN = 2;
/** Long enough for a fast typist to finish a word. */
const PAUSE_MS = 300;

interface PlaceTagPickerProps {
  access: CommunityAccess;
  place: TaggedPlace | null;
  onChange: (place: TaggedPlace | null) => void;
}

export function PlaceTagPicker({ access, place, onChange }: PlaceTagPickerProps) {
  const { language } = access;
  const t = STRINGS[language];
  const [isOpen, setIsOpen] = useState(false);

  if (place !== null) {
    const name = getFoodDisplayName(place, language);
    return (
      <div className={`${CARD} flex items-center justify-between gap-2 px-3 py-1.5`}>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-[var(--hud-text)]">{name}</span>
          <span className="block text-[10px] text-[var(--hud-text-muted)]">{place.attribution_text}</span>
        </span>
        <button type="button" aria-label={t.removePlace(name)} className={QUIET} onClick={() => onChange(null)}>✕</button>
      </div>
    );
  }
  if (!isOpen) return <button type="button" className={`${SECONDARY} w-full`} onClick={() => setIsOpen(true)}>{t.tagPlace}</button>;
  return (
    <PlaceSearch
      access={access}
      onPick={(picked) => {
        onChange(picked);
        setIsOpen(false);
      }}
    />
  );
}

function PlaceSearch({ access, onPick }: { access: CommunityAccess; onPick: (place: TaggedPlace) => void }) {
  const { service, districtId, language } = access;
  const t = STRINGS[language];
  const [text, setText] = useState("");
  /** The answer to `q`; null when the search failed. */
  const [found, setFound] = useState<{ q: string; answer: FoodSearchResponse | null } | null>(null);
  const q = text.trim();
  const id = useId();

  useEffect(() => {
    if (q.length < QUERY_MIN) return;
    let isCurrent = true;
    const show = (answer: FoodSearchResponse | null) => {
      if (isCurrent) setFound({ q, answer });
    };
    const timer = setTimeout(
      () => service.searchFoodPlaces({ q, district_id: districtId, limit: RESULTS }).then(show, () => show(null)), PAUSE_MS,
    );
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [service, districtId, q]);

  const isAnswered = found?.q === q && q.length >= QUERY_MIN;
  const answer = isAnswered ? found.answer : null;
  return (
    <div className="space-y-2">
      <label htmlFor={id} className={LABEL}>{t.searchPlaces}</label>
      <input
        id={id} type="search" placeholder={t.examples.search} maxLength={SEARCH_Q_MAX} className={FIELD} value={text}
        onChange={(event) => setText(event.target.value)}
        // Enter would send the form around this field.
        onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
      />
      <div role="status" className={MUTED}>
        {q.length >= QUERY_MIN && !isAnswered && t.loading}
        {isAnswered && answer === null && t.placesFailed}
        {answer?.items.length === 0 && t.noPlaces}
      </div>
      {answer !== null && answer.items.length > 0 && (
        <>
          <ul className="space-y-1">
            {answer.items.map(({ id, name_en, name_bn, category }) => (
              <li key={id}>
                <button
                  type="button" className={`${SECONDARY} w-full !justify-between`}
                  onClick={() => onPick({ id, name_en, name_bn, attribution_text: answer.attribution_text })}
                >
                  <span className="min-w-0 truncate">{getFoodDisplayName({ name_en, name_bn }, language)}</span>
                  <span className={`${MUTED} shrink-0 font-normal`}>{SUGGESTED_CATEGORY_STYLE[category][language === "bn" ? "label_bn" : "label_en"]}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="text-[10px] text-[var(--hud-text-muted)]">{answer.attribution_text}</p>
        </>
      )}
    </div>
  );
}
