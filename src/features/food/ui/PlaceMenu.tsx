"use client";
// v0.8 (spec §10, ADR-F15): a place's menus, read from the brand's own website. The Map mounts it in the place
// card (FRONTEND_HANDOFF §11). It shows nothing while loading, on failure, or when the place has no menu.
import { useEffect, useState } from "react";
import type { FoodService } from "../foodService";
import type { FoodMenu, FoodMenuItem, FoodPlaceMenuResponse } from "../types";
import { formatCount, formatDate, type Language, STRINGS } from "./i18n";
import { CARD, MUTED } from "./styles";

export interface PlaceMenuProps {
  placeId: string;
  /** In `language`. */
  language: Language;
  service: FoodService;
}

export function PlaceMenu({ placeId, language, service }: PlaceMenuProps) {
  // Kept with the place it is for, so another place's menu never shows while this one loads.
  const [loaded, setLoaded] = useState<{ placeId: string; response: FoodPlaceMenuResponse | null } | null>(null);

  useEffect(() => {
    let isCurrent = true;
    service.getFoodPlaceMenu(placeId).then(
      (response) => isCurrent && setLoaded({ placeId, response }),
      // A menu is extra: a failed read leaves the card as it was.
      () => isCurrent && setLoaded({ placeId, response: null }),
    );
    return () => {
      isCurrent = false;
    };
  }, [placeId, service]);

  const found = loaded?.placeId === placeId ? loaded.response : null;
  if (found === null || found.menus.length === 0) return null;
  const t = STRINGS[language].menu;
  return (
    <section aria-label={t.title} className="space-y-3">
      <h3 className="text-sm font-semibold text-[var(--hud-text)]">{t.title}</h3>
      {found.menus.map((menu) => <Menu key={menu.menu_source_id} menu={menu} language={language} />)}
    </section>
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
      <span className="min-w-0">{name}</span>
      <span className="shrink-0 tabular-nums">{portion === null ? price : `${price} · ${portion}`}</span>
    </li>
  );
}
