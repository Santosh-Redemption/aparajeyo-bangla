"use client";
// v0.8 (spec §10, ADR-F15): a place's menus, read from the brand's own website. The Map mounts it in the place
// card (FRONTEND_HANDOFF §11 and §12). A slow answer shows a placeholder, and a server or network failure a retry.
// A place that turns out to have nothing to show takes no room.
// v0.9 (spec §10, ADR-F16): a place without an official menu shows the prices that guests reported, and takes new
// ones. One tier per place: an official menu is rendered as before.
import { useEffect, useMemo, useState } from "react";
import { FoodApiError, type FoodService } from "../foodService";
import type { FoodMenu, FoodMenuItem, FoodPlaceMenuResponse, OwnDishPrice } from "../types";
import { CommunityDishes } from "./CommunityDishes";
import { formatCount, formatDate, type Language, STRINGS } from "./i18n";
import { LoadFailed } from "./LoadFailed";
import { MenuSkeleton } from "./Skeletons";
import { CARD, MUTED, SMALL } from "./styles";

export interface PlaceMenuProps {
  placeId: string;
  /** In `language`. */
  language: Language;
  service: FoodService;
  /** v0.9: the guest's food.reviewer_token. Without it, community prices are read-only. */
  authorToken?: string;
}

/** A quicker answer than this shows no placeholder: most places have no menu, and nothing should flash there. */
const SLOW_MS = 200;

/** The network or the server, so trying again may help. Any other refusal leaves the card as it was. */
const isWorthRetrying = (err: unknown) => err instanceof FoodApiError && (err.status === 0 || err.status >= 500);

export function PlaceMenu(props: PlaceMenuProps) {
  // Another place, or another reader, starts from nothing: no menu, list or message of the one before shows.
  return <MenuOfPlace key={`${props.placeId} ${props.authorToken ?? ""}`} {...props} />;
}

function MenuOfPlace({ placeId, language, service, authorToken }: PlaceMenuProps) {
  const [found, setFound] = useState<FoodPlaceMenuResponse | null>(null);
  const [own, setOwn] = useState<OwnDishPrice[]>([]);
  /** Counts the reader's own writes: each one reads both again. */
  const [revision, setRevision] = useState(0);
  const [isSlow, setIsSlow] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const prices = useMemo(() => service.dishPrices(authorToken), [service, authorToken]);

  useEffect(() => {
    let isCurrent = true;
    const slow = setTimeout(() => setIsSlow(true), SLOW_MS);
    service.getFoodPlaceMenu(placeId, { includeCommunity: true }).then(
      (response) => {
        clearTimeout(slow);
        if (!isCurrent) return;
        setFound(response);
        setHasFailed(false);
        // With the mode off there is nothing to ask for, so a card costs one request, as it did before.
        if (authorToken === undefined || response.community === undefined || response.community.mode === "off") return;
        prices.mine(placeId).then(
          (mine) => isCurrent && setOwn(mine.items),
          // The list is extra: without it the prices still show.
          () => {},
        );
      },
      // What was read before stays: a form with the guest's text may be open in it.
      (err) => {
        clearTimeout(slow);
        if (isCurrent) setHasFailed(isWorthRetrying(err));
      },
    );
    return () => {
      isCurrent = false;
      clearTimeout(slow);
    };
  }, [placeId, service, authorToken, prices, revision]);

  const t = STRINGS[language].menu;
  const retry = hasFailed && (
    <LoadFailed
      text={t.failed} action={t.retry} language={language}
      onRetry={() => {
        setHasFailed(false);
        setIsSlow(true); // the press is answered at once
        setRevision((n) => n + 1);
      }}
    />
  );
  if (found === null) return retry || (isSlow ? <MenuSkeleton label={STRINGS[language].loading} /> : null);
  return (
    <>
      {found.menus.length > 0 && (
        <section aria-label={t.title} className="space-y-3">
          <h3 className="text-sm font-semibold text-[var(--hud-text)]">{t.title}</h3>
          {found.menus.map((menu) => <Menu key={menu.menu_source_id} menu={menu} language={language} />)}
        </section>
      )}
      {found.community !== undefined && found.community.mode !== "off" && (
        <CommunityDishes
          placeId={found.place_id} community={found.community} own={own} language={language} prices={prices}
          hasToken={authorToken !== undefined} onChanged={() => setRevision((n) => n + 1)}
        />
      )}
      {retry}
    </>
  );
}

function Menu({ menu, language }: { menu: FoodMenu; language: Language }) {
  const t = STRINGS[language].menu;
  const brand = language === "bn" && menu.brand_bn !== null ? menu.brand_bn : menu.brand;
  return (
    <div className={`${CARD} space-y-3 p-3`}>
      <h4 className="text-sm font-semibold text-[var(--hud-text)]">
        {menu.outlet_label === null ? brand : `${brand} · ${menu.outlet_label}`}
      </h4>
      {menu.prices_may_vary && <p className={MUTED}>{t.pricesMayVary}</p>}
      {menu.sections.map((section, index) => (
        <div key={`${section.category ?? ""}-${index}`} className="space-y-1">
          {section.category !== null && (
            <h5 className="text-xs font-semibold uppercase tracking-wide text-[var(--hud-text-muted)]">{section.category}</h5>
          )}
          <ul className="space-y-1">
            {section.items.map((item, row) => <MenuRow key={row} item={item} language={language} />)}
          </ul>
        </div>
      ))}
      <p className={MUTED}>
        {t.seenOn(formatDate(menu.observed_at, language))}
        {" · "}
        <a href={menu.attribution.url} target="_blank" rel="noopener noreferrer" className="underline">
          {menu.attribution.text}
        </a>
      </p>
    </div>
  );
}

function MenuRow({ item, language }: { item: FoodMenuItem; language: Language }) {
  const t = STRINGS[language].menu;
  const name = (language === "bn" ? item.name_bn ?? item.name_en : item.name_en ?? item.name_bn) ?? "";
  const portion = item.option ?? (item.servings === null ? null : t.servings(formatCount(item.servings, language)));
  const price = `৳${formatCount(item.price_bdt, language)}`;
  return (
    <li className="flex items-baseline justify-between gap-3 text-sm text-[var(--hud-text)]">
      <span className="min-w-0 break-words">
        <span className="block">{name}</span>
        {portion !== null && <span className={`block ${SMALL}`}>{portion}</span>}
      </span>
      <span className="shrink-0 tabular-nums">{price}</span>
    </li>
  );
}
