/** Districts listed before the reader asks for the rest. */
export const ALERT_DISTRICT_PREVIEW = 5;

/** The reader's own district first (when covered), then the next few, or all when expanded. */
export function visibleAlertDistricts<T extends { pcode: string }>(
  districts: readonly T[],
  selectedPcode: string | null,
  expanded: boolean
): T[] {
  const own = districts.filter((d) => d.pcode === selectedPcode);
  const others = districts.filter((d) => d.pcode !== selectedPcode);
  return [...own, ...(expanded ? others : others.slice(0, ALERT_DISTRICT_PREVIEW))];
}
