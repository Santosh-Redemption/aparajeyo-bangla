"use client";
// v0.9 (spec §10.4): what a guest saw a dish cost. It checks what the API would refuse before it is sent.
import { type Ref, useEffect, useId, useRef, useState } from "react";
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
import { FieldError, invalidProps } from "./FieldError";
import { type Language, STRINGS } from "./i18n";
import { type DishDraft, readDishDraft, writeDishDraft } from "./storage";
import { ACTION_BAR, FIELD, LABEL, PANEL, PRIMARY, QUIET, SMALL } from "./styles";
import { bringIntoView, keepAboveBar, useFocusInvalid } from "./useFocusInvalid";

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
    name: draft.name.trim().length < DISH_NAME_MIN,
    // The portion, when it alone holds the number or link; else the name, or the two together.
    text: hasContactDetails(option) ? "option" : hasContactDetails(`${draft.name} ${option}`) ? "name" : null,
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
  const isSendable = input.success && !Object.values(problems).some(Boolean);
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
    if (priceRequest > 0 && priceField.current) bringIntoView(priceField.current);
  }, [priceRequest]);

  const id = useId();
  const { form, request: focusInvalid } = useFocusInvalid();
  /** The draft for which Send was refused: from then on what is missing is marked too, not only what is wrong. */
  const [refused, setRefused] = useState<string | null>(null);
  const isRefused = refused === draft.clientId;
  const errors = {
    category: isRefused && draft.category === "" ? t.chooseCategory : null,
    name: problems.text === "name" ? t.errors.DISH_TEXT_NOT_ALLOWED : isRefused && problems.name ? t.nameShort : null,
    option: problems.text === "option" ? t.errors.DISH_TEXT_NOT_ALLOWED : null,
    servings: problems.servings ? t.servingsRange : null,
    price: problems.price || (isRefused && draft.price.trim() === "") ? t.priceRange : null,
    date: problems.date ? t.dateRange : null,
  };
  const categoryError = `${id}-category`;

  /** A price that was tried may be stored already, so a changed one must not be taken for a repeat of it. */
  const change = (fields: Partial<DishDraft>) =>
    onChange({ ...draft, ...fields, ...(draft.isTried ? { clientId: crypto.randomUUID(), isTried: false } : {}) });

  const send = () => {
    if (input === null) {
      setRefused(draft.clientId);
      return focusInvalid();
    }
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
      ref={form} noValidate onFocus={keepAboveBar} aria-label={t.add} className={`${PANEL} space-y-3`}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <p className={SMALL}>{t.notice}</p>
      <div className="space-y-1">
        <label className={LABEL}>
          <span>{t.category}</span>
          <select className={FIELD} {...invalidProps(categoryError, errors.category)} value={draft.category} onChange={(event) => {
            const category = DISH_CATEGORIES.find((value) => value === event.target.value) ?? "";
            change({ category });
          }}>
            <option value="">{t.chooseCategory}</option>
            {DISH_CATEGORIES.map((category) => <option key={category} value={category}>{t.categories[category]}</option>)}
          </select>
        </label>
        <FieldError id={categoryError} message={errors.category} />
      </div>
      <TextField label={t.name} error={errors.name} value={draft.name} maxLength={DISH_NAME_MAX} onChange={(name) => change({ name })} />
      <TextField label={t.option} error={errors.option} value={draft.option} maxLength={DISH_OPTION_MAX} onChange={(option) => change({ option })} />
      <TextField
        label={t.servings} error={errors.servings} value={draft.servings} inputMode="numeric" onChange={(servings) => change({ servings })}
      />
      <TextField
        ref={priceField} label={t.price} error={errors.price} value={draft.price} inputMode="numeric" onChange={(price) => change({ price })}
      />
      <TextField
        label={t.seen} error={errors.date} value={draft.observedOn} type="date" className="dark:[color-scheme:dark]"
        min={dhakaDay(DISH_PRICE_OBSERVED_DAYS)} max={today} onChange={(observedOn) => change({ observedOn })}
      />
      <div className={ACTION_BAR}>
        {/* A refusal that no field explains. */}
        {isRefused && input === null && !Object.values(errors).some(Boolean) && <p className={SMALL}>{t.errors.INVALID_DISH_PRICE_INPUT}</p>}
        <DishFailureText failure={failure} language={language} note={failure?.code === "COMMUNITY_MENUS_UNAVAILABLE" ? strings.draftSaved : undefined} />
        <div className="flex gap-2">
          <button type="button" className={QUIET} onClick={onCancel}>{strings.cancel}</button>
          <button type="submit" disabled={isBusy} className={PRIMARY}>{isBusy ? strings.sending : t.send}</button>
        </div>
      </div>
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
  error: string | null;
}

function TextField({ label, onChange, type = "text", className = "", error, ...input }: TextFieldProps) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label className={LABEL}>
        <span>{label}</span>
        <input
          {...input} {...invalidProps(id, error)} type={type} className={`${FIELD} min-w-0 ${className}`}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <FieldError id={id} message={error} />
    </div>
  );
}
