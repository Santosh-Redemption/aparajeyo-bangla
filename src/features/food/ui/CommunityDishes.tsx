"use client";
// v0.9 (spec §10, ADR-F16): the prices that guests reported at a place, and the reader's own. A price is never
// shown without "Community-reported" and its date. It offers only what the API would take from this reader.
import { useState } from "react";
import { DISH_CATEGORIES, DISH_PRICE_REPORT_REASONS } from "../contract/enums";
import type { FoodService } from "../foodService";
import type { DishPriceReportReason, FoodCommunityDish, FoodCommunityMenu, OwnDishPrice } from "../types";
import { DishFailureText, useDishAction } from "./dishAction";
import { DishPriceForm, newDishDraft } from "./DishPriceForm";
import { formatCount, formatDate, type Language, STRINGS } from "./i18n";
import { canPersist, type DishDraft, readDishDraft, writeDishDraft } from "./storage";
import { DANGER, PANEL, QUIET, SECONDARY, SMALL } from "./styles";

export type DishPrices = ReturnType<FoodService["dishPrices"]>;

interface CommunityDishesProps {
  placeId: string;
  community: FoodCommunityMenu;
  /** The reader's prices at this place, in any state. */
  own: OwnDishPrice[];
  language: Language;
  prices: DishPrices;
  hasToken: boolean;
  /** After a write that changes what is listed. */
  onChanged: () => void;
}

/** In `language`, or else in the other one. Empty once the text is erased. */
const dishName = (dish: { name_en: string | null; name_bn: string | null }, language: Language) =>
  (language === "bn" ? dish.name_bn ?? dish.name_en : dish.name_en ?? dish.name_bn) ?? "";

const taka = (amount: number, language: Language) => `৳${formatCount(amount, language)}`;

function priceLine(dish: { price_bdt: number; option: string | null; servings: number | null }, language: Language) {
  const portion = dish.option
    ?? (dish.servings === null ? null : STRINGS[language].menu.servings(formatCount(dish.servings, language)));
  return portion === null ? taka(dish.price_bdt, language) : `${taka(dish.price_bdt, language)} · ${portion}`;
}

export function CommunityDishes({ placeId, community, own, language, prices, hasToken, onChanged }: CommunityDishesProps) {
  const t = STRINGS[language].dishes;
  const [isStored] = useState(canPersist);
  // A stored draft opens the form again, with what was written.
  const [draft, setDraft] = useState(() => readDishDraft(placeId));
  const [sent, setSent] = useState<"published" | "pending" | null>(null);
  /** Counts "Price changed" presses: each one takes the guest to the price field. A restored draft takes nobody anywhere. */
  const [priceRequest, setPriceRequest] = useState(0);
  // Without storage, nobody could later prove which prices are theirs.
  const canAct = hasToken && isStored;
  const canWrite = community.accepts_submissions && canAct;
  const needsStorage = community.mode === "on" && community.closed_reason !== "official_menu" && !canAct;
  const ownIds = new Set(own.map((price) => price.id));
  // In the order of DishCategory, whatever order the sections come in.
  const sections = DISH_CATEGORIES.flatMap((category) => community.sections.filter((s) => s.category === category));
  const hasDishes = sections.length > 0;

  const write = (next: DishDraft | null) => {
    writeDishDraft(placeId, next);
    setDraft(next);
    setSent(null);
  };

  if (!hasDishes && own.length === 0 && !canWrite && !needsStorage) return null;
  return (
    <section aria-label={t.title} className="min-w-0 space-y-3">
      {hasDishes && (
        <>
          <h3 className="text-sm font-semibold leading-relaxed text-[var(--hud-text)]">{t.title}</h3>
          <div className={`${PANEL} space-y-3`}>
            {sections.map((section) => (
              <div key={section.category} className="space-y-1">
                <h4 className="break-words text-xs font-semibold leading-relaxed text-[var(--hud-text)]">
                  {t.categories[section.category]}
                </h4>
                <ul className="divide-y divide-[var(--hud-border)]">
                  {section.items.map((dish) => (
                    <DishRow
                      key={dish.id} dish={dish} language={language} prices={prices}
                      canJudge={canWrite && !ownIds.has(dish.id)}
                      // The same dish again, at its new price: the API then replaces nobody's report but the reader's own.
                      onPriceChanged={() => {
                        write(newDishDraft({
                          category: dish.category, name: dishName(dish, language), option: dish.option ?? "",
                          servings: dish.servings === null ? "" : String(dish.servings),
                        }));
                        setPriceRequest((n) => n + 1);
                      }}
                    />
                  ))}
                </ul>
              </div>
            ))}
            <p className={SMALL}>{language === "bn" ? community.attribution.text_bn : community.attribution.text}</p>
          </div>
        </>
      )}
      {own.length > 0 && (
        // Deleting one's own text is never refused (ADR-F12): not in read_only, without storage or under an official menu.
        <div className={`${PANEL} space-y-1`}>
          <h4 className="text-xs font-semibold leading-relaxed text-[var(--hud-text)]">{t.mine}</h4>
          <ul className="divide-y divide-[var(--hud-border)]">
            {own.map((price) => (
              <OwnRow key={price.id} price={price} language={language} prices={prices} onDeleted={onChanged} />
            ))}
          </ul>
        </div>
      )}
      {needsStorage && <p className={SMALL}>{t.needsStorage}</p>}
      {sent !== null && <p role="status" className={SMALL}>{sent === "pending" ? t.pending : t.published}</p>}
      {canWrite && draft === null && (
        <button type="button" className={`${SECONDARY} w-full text-left leading-relaxed`} onClick={() => write(newDishDraft())}>
          {hasDishes ? t.add : t.addFirst}
        </button>
      )}
      {canWrite && draft !== null && (
        <DishPriceForm
          placeId={placeId} language={language} prices={prices} draft={draft} priceRequest={priceRequest}
          onCancel={() => write(null)}
          onChange={(next) => {
            writeDishDraft(placeId, next);
            setDraft(next);
          }}
          onSent={(state, clientId) => {
            setDraft((current) => (current?.clientId === clientId ? null : current));
            setSent(state === "pending" ? "pending" : "published");
            onChanged();
          }}
        />
      )}
    </section>
  );
}

interface DishRowProps {
  dish: FoodCommunityDish;
  language: Language;
  prices: DishPrices;
  canJudge: boolean;
  onPriceChanged: () => void;
}

function DishRow({ dish, language, prices, canJudge, onPriceChanged }: DishRowProps) {
  const strings = STRINGS[language];
  const t = strings.dishes;
  const { isBusy, failure, run } = useDishAction();
  const [isReporting, setIsReporting] = useState(false);
  const [done, setDone] = useState<{ confirmed?: boolean; reported?: boolean }>({});
  const name = dishName(dish, language);

  const confirm = () => run(async () => {
    await prices.confirm(dish.id);
    setDone((before) => ({ ...before, confirmed: true }));
  });
  const report = (reason: DishPriceReportReason) => run(async () => {
    await prices.report(dish.id, { reason });
    setIsReporting(false);
    setDone((before) => ({ ...before, reported: true }));
  });

  return (
    <li className="space-y-1 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm leading-relaxed text-[var(--hud-text)]">
        <span className="min-w-0 break-words font-medium">{name}</span>
        <span className="min-w-0 break-words tabular-nums">{priceLine(dish, language)}</span>
      </div>
      <p className={SMALL}>{t.reportedOn(formatDate(dish.observed_on, language))}</p>
      {dish.confirmations > 0 && <p className={SMALL}>{t.confirmedBy(formatCount(dish.confirmations, language))}</p>}
      {dish.earlier_price_bdt !== null && dish.earlier_observed_on !== null && (
        <p className={SMALL}>
          {t.earlier(taka(dish.earlier_price_bdt, language), formatDate(dish.earlier_observed_on, language))}
        </p>
      )}
      {canJudge && (
        <div className="flex flex-wrap items-center gap-1">
          {!done.confirmed && (
            <button type="button" aria-label={`${t.stillAccurate}: ${name}`} disabled={isBusy} className={QUIET} onClick={confirm}>
              {t.stillAccurate}
            </button>
          )}
          <button type="button" aria-label={`${t.priceChanged}: ${name}`} className={QUIET} onClick={onPriceChanged}>
            {t.priceChanged}
          </button>
          {!done.reported && !isReporting && (
            <button type="button" aria-label={`${strings.report}: ${name}`} className={QUIET} onClick={() => setIsReporting(true)}>
              {strings.report}
            </button>
          )}
        </div>
      )}
      {isReporting && (
        <div role="group" aria-label={strings.reportWhy} className="space-y-1">
          <p className={SMALL}>{strings.reportWhy}</p>
          <div className="flex flex-wrap gap-1">
            {DISH_PRICE_REPORT_REASONS.map((reason) => (
              <button key={reason} type="button" disabled={isBusy} className={SECONDARY} onClick={() => report(reason)}>
                {t.reasons[reason]}
              </button>
            ))}
            <button type="button" className={QUIET} onClick={() => setIsReporting(false)}>{strings.cancel}</button>
          </div>
        </div>
      )}
      {done.confirmed && <p role="status" className={SMALL}>{t.confirmed}</p>}
      {done.reported && <p role="status" className={SMALL}>{strings.reported}</p>}
      <DishFailureText failure={failure} language={language} />
    </li>
  );
}

interface OwnRowProps {
  price: OwnDishPrice;
  language: Language;
  prices: DishPrices;
  onDeleted: () => void;
}

function OwnRow({ price, language, prices, onDeleted }: OwnRowProps) {
  const strings = STRINGS[language];
  const t = strings.dishes;
  const { isBusy, failure, run } = useDishAction();
  const [isAsking, setIsAsking] = useState(false);
  const name = dishName(price, language);

  const erase = () => run(async () => {
    await prices.remove(price.id);
    setIsAsking(false);
    onDeleted();
  });

  return (
    <li className="space-y-1 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm leading-relaxed text-[var(--hud-text)]">
        <span className="min-w-0 break-words font-medium">{name}</span>
        <span className="min-w-0 break-words tabular-nums">{priceLine(price, language)}</span>
      </div>
      <p className={SMALL}>{formatDate(price.observed_on, language)} · {t.states[price.state]}</p>
      {!isAsking && (
        <button
          type="button" aria-label={[`${strings.delete}:`, name, taka(price.price_bdt, language)].filter(Boolean).join(" ")}
          className={QUIET} onClick={() => setIsAsking(true)}
        >
          {strings.delete}
        </button>
      )}
      {isAsking && (
        <div role="group" aria-label={strings.delete} className="space-y-2">
          <p className={SMALL}>{t.deleteWarning}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={isBusy} className={DANGER} onClick={erase}>{strings.deleteForGood}</button>
            <button type="button" className={QUIET} onClick={() => setIsAsking(false)}>{strings.cancel}</button>
          </div>
        </div>
      )}
      <DishFailureText failure={failure} language={language} />
    </li>
  );
}
