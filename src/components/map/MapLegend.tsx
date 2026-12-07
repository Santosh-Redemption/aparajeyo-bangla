'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { FOOD_CATEGORIES, SUGGESTED_CATEGORY_STYLE } from '@/features/food';
import { useMapStore } from '@/store/useMapStore';
import { latinCaps, t, type MapCopyKey } from '@/i18n/map';
import { cn } from '@/lib/utils';

export interface MapLegendProps {
  layout?: 'v1' | 'v2';
}

export default function MapLegend({ layout = 'v1' }: MapLegendProps) {
  const isV2 = layout === 'v2';
  const [collapsed, setCollapsed] = useState(true);
  const theme = useMapStore((s) => s.theme);
  const language = useMapStore((s) => s.language);
  const activeLayers = useMapStore((s) => s.activeLayers);
  const foodPinsStatus = useMapStore((s) => s.foodPinsStatus);
  const isDark = theme === 'dark';
  const isPriorityActive = activeLayers.has('priority');
  const isFoodActive = activeLayers.has('food');

  if (!isPriorityActive && !isFoodActive) {
    return null;
  }

  const legendItems: { labelKey: MapCopyKey; color: string }[] = [
    {
      labelKey: 'severity.critical',
      color: isDark ? 'bg-red-500/80 border-red-400' : 'bg-red-500 border-red-600',
    },
    {
      labelKey: 'severity.high',
      color: isDark ? 'bg-amber-500/80 border-amber-400' : 'bg-amber-500 border-amber-600',
    },
    {
      labelKey: 'severity.advisory',
      color: isDark ? 'bg-sky-400/80 border-sky-300' : 'bg-sky-500 border-sky-600',
    },
    {
      labelKey: 'severity.normal',
      color: isDark ? 'bg-slate-700/50 border-slate-600' : 'bg-slate-200 border-slate-300',
    },
  ];

  return (
    <div
      data-testid="map-legend"
      className={cn(
        'rounded-xl transition-all duration-200 select-none shadow-xl border',
        isV2 ? 'relative' : 'fixed bottom-5 left-20 z-40',
        isDark
          ? 'bg-slate-950/85 backdrop-blur-md border-slate-800 text-slate-100'
          : 'bg-white/92 backdrop-blur-md border-slate-200 text-slate-900'
      )}
    >
      {/* Header / Collapse Toggle */}
      <button
        data-testid="map-legend-toggle"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        className={cn(
          'flex w-full items-center justify-between gap-3 px-3.5 py-2 text-xs font-semibold cursor-pointer',
          latinCaps(language, 'tracking-wide'),
          isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'
        )}
      >
        <span>{t('hud.legend', language)}</span>
        {collapsed ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />}
      </button>

      {/* Legend Items */}
      {!collapsed && (
        <div className="flex flex-col gap-2 px-3.5 pb-3 pt-1.5 border-t border-slate-100 dark:border-slate-800/60">
          {isPriorityActive &&
            legendItems.map((item) => (
              <div key={item.labelKey} className="flex items-center gap-2.5">
                <span
                  className={cn(
                    'inline-block h-3 w-3 rounded-full border shadow-sm shrink-0',
                    item.color
                  )}
                />
                <span className={cn('text-[11px] font-medium leading-none', isDark ? 'text-slate-300' : 'text-slate-600')}>
                  {t(item.labelKey, language)}
                </span>
              </div>
            ))}

          {isFoodActive && (
            <div
              className={cn(
                'flex flex-col gap-1.5',
                isPriorityActive && 'pt-2 mt-1 border-t border-slate-200/70 dark:border-slate-800/70'
              )}
            >
              <span
                className={cn(
                  'text-[10px] font-bold',
                  latinCaps(language),
                  isDark ? 'text-emerald-400' : 'text-emerald-700'
                )}
              >
                {t('lens.food', language)}
              </span>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                {FOOD_CATEGORIES.map((category) => {
                  const style = SUGGESTED_CATEGORY_STYLE[category];
                  return (
                    <div key={category} className="flex items-center gap-1.5">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: style.color }}
                      />
                      <span className={cn('text-[10px] font-medium truncate', isDark ? 'text-slate-300' : 'text-slate-600')}>
                        {language === 'bn' ? style.label_bn : style.label_en}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-1.5 pt-0.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full ring-2 ring-rose-500/80 bg-rose-500/20 shrink-0" />
                <span className={cn('text-[10px] font-medium', isDark ? 'text-slate-300' : 'text-slate-600')}>
                  {t('food.videoFilter', language)}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mandatory OSM / Overture attribution whenever Food overlay is active (even when legend is collapsed) */}
      {isFoodActive && (
        <div
          className={cn(
            'px-3.5 py-1.5 text-[10px] leading-tight border-t max-w-[240px]',
            isDark
              ? 'border-slate-800/80 text-slate-400 bg-slate-950/60 rounded-b-xl'
              : 'border-slate-200/80 text-slate-500 bg-slate-50/70 rounded-b-xl'
          )}
        >
          {foodPinsStatus.attributionText || t('food.attributionFallback', language)}
        </div>
      )}
    </div>
  );
}
