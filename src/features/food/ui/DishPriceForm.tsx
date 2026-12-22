"use client";
// v0.9 (spec §10.4): what a guest saw a dish cost. It checks what the API would refuse before it is sent.
import { type Ref, useEffect, useRef, useState } from "react";
import { asciiDigits } from "../contract/contact";
import { hasContactDetails } from "../contract/dish_text";
import {
  DISH_CATEGORIES, DISH_NAME_MAX, DISH_NAME_MIN, DISH_OPTION_MAX, DISH_PRICE_MAX, DISH_PRICE_MIN, DISH_PRICE_OBSERVED_DAYS,
  DISH_SERVINGS_MAX,
} from "../contract/enums";
import { CreateDishPriceInputSchema } from "../contract/schemas";
import type { DishPriceState } from "../types";
import type { DishPrices } from "./CommunityDishes";
import { DishFailureText, useDishAction } from "./dishAction";
import { type Language, STRINGS } from "./i18n";
import { type DishDraft, readDishDraft, writeDishDraft } from "./storage";
import { FIELD, PANEL, PRIMARY, QUIET, SMALL } from "./styles";

/** The calendar day in Dhaka, `daysBefore` days ago. Bangladesh has no daylight saving time. */
const dhakaDay = (daysBefore = 0) =>
  new Date(Date.now() + 6 * 3_600_000 - daysBefore * 86_400_000).toISOString().slice(0, 10);

/** Its `clientId` is sent with every try, so that trying again never makes a second price. */
export const newDishDraft = (fields: Partial<DishDraft> = {}): DishDraft => ({
  clientId: crypto.randomUUID(), category: "", name: "", option: "", servings: "", price: "", observedOn: dhakaDay(),
  isTried: false, ...fields,
});

/** A whole number from `min` to `max`, written in Latin or Bangla digits. Null: it is none. */
function wholeNumber(text: string, min: number, max: number): number | null {
  const digits = asciiDigits(text.trim());
  const value = /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
  return value >= min && value <= max ? value : null;
}

/** What the draft would send, and why it cannot be sent yet. */
function checkDishDraft(draft: DishDraft) {
  const option = draft.option.trim();
  const price = wholeNumber(draft.price, DISH_PRICE_MIN, DISH_PRICE_MAX);
  const servings = wholeNumber(draft.servings, 1, DISH_SERVINGS_MAX);
  const problems = {
    text: hasContactDetails(draft.name) || hasContactDetails(option),
    price: draft.price.trim() !== "" && price === null,
    servings: draft.servings.trim() !== "" && servings === null,
    date: draft.observedOn < dhakaDay(DISH_PRICE_OBSERVED_DAYS) || draft.observedOn > dhakaDay(),
  };
  const input = CreateDishPriceInputSchema.safeParse({
    client_id: draft.clientId,
    category: draft.category,
    dish_name: draft.name,
    ...(option ? { option } : {}),
    ...(servings === null ? {} : { servings }),
    price_bdt: price,
    observed_on: draft.observedOn,
  });
  const isSendable = input.success && input.data.dish_name.length >= DISH_NAME_MIN && !Object.values(problems).some(Boolean);
  return { problems, input: isSendable ? input.data : null };
}

interface DishPriceFormProps {
  placeId: string;
  language: Language;
  prices: DishPrices;
  draft: DishDraft;
  /** Above 0 and new: move to the price field. */
  priceRequest: number;
  onChange: (draft: DishDraft) => void;
  onCancel: () => void;
  /** `clientId` is the sent draft's: the guest may have begun another meanwhile. */
  onSent: (state: DishPriceState, clientId: string) => void;
}

export function DishPriceForm({ placeId, language, prices, draft, priceRequest, onChange, onCancel, onSent }: DishPriceFormProps) {
  const strings = STRINGS[language];
  const t = strings.dishes;
  const { isBusy, failure, run } = useDishAction();
  const [today] = useState(dhakaDay);
  const { problems, input } = checkDishDraft(draft);
  const priceField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (priceRequest > 0) priceField.current?.focus();
  }, [priceRequest]);

  /** A price that was tried may be stored already, so a changed one must not be taken for a repeat of it. */
  const change = (fields: Partial<DishDraft>) =>
    onChange({ ...draft, ...fields, ...(draft.isTried ? { clientId: crypto.randomUUID(), isTried: false } : {}) });

  const send = () => {
    if (input === null) return;
    const tried = { ...draft, isTried: true };
    onChange(tried);
    return run(async () => {
      const { dish_price } = await prices.create(placeId, input);
      if (readDishDraft(placeId)?.clientId === input.client_id) writeDishDraft(placeId, null);
      onSent(dish_price.state, input.client_id);
    });
  };

  return (
    <form
      noValidate aria-label={t.add} className={`${PANEL} space-y-3`}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <p className={SMALL}>{t.notice}</p>
      <label className="block space-y-1 text-xs font-semibold leading-relaxed text-[var(--hud-text)]">
        <span>{t.category}</span>
        <select className={FIELD} value={draft.category} onChange={(event) => {
          const category = DISH_CATEGORIES.find((value) => value === event.target.value) ?? "";
          change({ category });
        }}>
          <option value="">{t.chooseCategory}</option>
          {DISH_CATEGORIES.map((category) => <option key={category} value={category}>{t.categories[category]}</option>)}
        </select>
      </label>
      <TextField label={t.name} value={draft.name} maxLength={DISH_NAME_MAX} onChange={(name) => change({ name })} />
      <TextField label={t.option} value={draft.option} maxLength={DISH_OPTION_MAX} onChange={(option) => change({ option })} />
      <TextField label={t.servings} value={draft.servings} inputMode="numeric" onChange={(servings) => change({ servings })} />
      <TextField ref={priceField} label={t.price} value={draft.price} inputMode="numeric" onChange={(price) => change({ price })} />
      <TextField
        label={t.seen} value={draft.observedOn} type="date" className="dark:[color-scheme:dark]" min={dhakaDay(DISH_PRICE_OBSERVED_DAYS)} max={today}
        onChange={(observedOn) => change({ observedOn })}
      />
      <div role="status" className="space-y-1">
        {problems.text && <p className={SMALL}>{t.errors.DISH_TEXT_NOT_ALLOWED}</p>}
        {problems.price && <p className={SMALL}>{t.priceRange}</p>}
        {problems.servings && <p className={SMALL}>{t.servingsRange}</p>}
        {problems.date && <p className={SMALL}>{t.dateRange}</p>}
      </div>
      <DishFailureText failure={failure} language={language} />
      <button type="submit" disabled={isBusy || input === null} className={PRIMARY}>{isBusy ? strings.sending : t.send}</button>
      <button type="button" className={QUIET} onClick={onCancel}>{strings.cancel}</button>
    </form>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "date";
  inputMode?: "numeric";
  maxLength?: number;
  min?: string;
  max?: string;
  className?: string;
  ref?: Ref<HTMLInputElement>;
}

function TextField({ label, onChange, type = "text", className = "", ...input }: TextFieldProps) {
  return (
    <label className="block space-y-1 text-xs font-semibold leading-relaxed text-[var(--hud-text)]">
      <span>{label}</span>
      <input {...input} type={type} className={`${FIELD} min-w-0 ${className}`} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
