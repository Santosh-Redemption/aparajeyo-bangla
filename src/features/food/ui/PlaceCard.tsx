"use client";
// The place that a post or a reply is about. It opens the place on the Map.
import { SUGGESTED_CATEGORY_STYLE } from "../constants";
import { getFoodDisplayName } from "../foodService";
import type { CommunityPlaceCard } from "../types";
import type { CommunityAccess } from "./access";
import { formatCount } from "./i18n";
import { CARD_BUTTON } from "./styles";

export function PlaceCard({ access, place }: { access: CommunityAccess; place: CommunityPlaceCard }) {
  const { language, onOpenPlace } = access;
  const category = SUGGESTED_CATEGORY_STYLE[place.category];
  return (
    <div className="space-y-1">
      <button
        type="button" className={`${CARD_BUTTON} flex items-center gap-3 !p-2.5`} onClick={() => onOpenPlace(place.id, place.coordinates)}
      >
        {place.thumbnail_url !== null && (
          // Signed by the Food image proxy, at the size shown here.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={place.thumbnail_url} alt="" loading="lazy" width={48} height={48} className="h-12 w-12 shrink-0 rounded-lg object-cover" />
        )}
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-[var(--hud-text)]">{getFoodDisplayName(place, language)}</span>
          <span className="block text-xs text-[var(--hud-text-muted)]">
            {language === "bn" ? category.label_bn : category.label_en}
            {place.rating !== null && ` · ★ ${formatCount(place.rating, language)}`}
          </span>
        </span>
      </button>
      <p className="text-[10px] text-[var(--hud-text-muted)]">{place.attribution_text}</p>
    </div>
  );
}
