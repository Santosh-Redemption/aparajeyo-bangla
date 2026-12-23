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
