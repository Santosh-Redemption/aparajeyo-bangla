/** How many filters narrow the active lens, for the phone Layers badge. */
export interface LensFilterState {
  lens: string;
  overlays: { alerts: boolean };
  foodCategories: readonly string[];
  foodHasVideoOnly: boolean;
  foodDistrictPcode: string | null;
  foodSort: string;
  travelCategories: readonly string[];
  travelSeasons: readonly string[];
  travelHasVideoOnly: boolean;
  travelShowNewsAlerts: boolean;
  travelDistrictPcode: string | null;
  travelSort: string;
  alertCategories: readonly string[];
  alertSeverities: readonly string[];
  alertHighPriorityOnly: boolean;
  alertShowNational: boolean;
}

export function countActiveFilters(s: LensFilterState): number {
  let count = 0;
  if (s.lens === 'food') {
    count +=
      s.foodCategories.length +
      Number(s.foodHasVideoOnly) +
      Number(s.foodDistrictPcode !== null) +
      Number(s.foodSort !== 'default');
  }
  if (s.lens === 'travel') {
    count +=
      s.travelCategories.length +
      s.travelSeasons.length +
      Number(s.travelHasVideoOnly) +
      Number(!s.travelShowNewsAlerts) +
      Number(s.travelDistrictPcode !== null) +
      Number(s.travelSort !== 'default');
  }
  if (s.overlays.alerts) {
    count +=
      s.alertCategories.length +
      s.alertSeverities.length +
      Number(s.alertHighPriorityOnly) +
      Number(!s.alertShowNational);
  }
  return count;
}

export interface LayersButtonIndicatorInput {
  isMobile: boolean;
  lens: string;
  overlays: { alerts: boolean; weather?: boolean };
  weatherHidden?: boolean;
  showExploredLayer: boolean;
  lensFailed: boolean;
  filterCount: number;
}

export interface LayersButtonIndicator {
  active: boolean;
  showDot: boolean;
  dotColor: string | null;
  badgeCount: number;
}

/** Resolves the Layers trigger button highlight, status dot, and phone filter badge. */
export function resolveLayersButtonIndicator({
  isMobile,
  lens,
  overlays,
  weatherHidden = false,
  showExploredLayer,
  lensFailed,
  filterCount,
}: LayersButtonIndicatorInput): LayersButtonIndicator {
  const mobileAlertsFilterActive = isMobile && overlays.alerts;
  const mobileWeatherMetricActive =
    isMobile && Boolean(overlays.weather) && !weatherHidden && lens !== 'map';
  const mobileLensFilterActive =
    isMobile &&
    (lens === 'food' ||
      lens === 'travel' ||
      mobileAlertsFilterActive ||
      mobileWeatherMetricActive);
  const active = showExploredLayer || mobileLensFilterActive;
  const badgeCount = isMobile ? filterCount : 0;
  const showError = isMobile && lensFailed;
  const showDot = showError || (active && badgeCount === 0);

  let dotColor: string | null = null;
  if (showError) {
    dotColor = 'var(--alert-critical)';
  } else if (isMobile && lens === 'travel') {
    dotColor = 'var(--lens-travel)';
  } else if (isMobile && lens === 'food') {
    dotColor = 'var(--lens-food)';
  } else if (mobileAlertsFilterActive) {
    dotColor = 'var(--alert-critical)';
  } else if (mobileWeatherMetricActive || showExploredLayer) {
    dotColor = 'var(--map-brand)';
  }

  return { active, showDot, dotColor, badgeCount };
}
