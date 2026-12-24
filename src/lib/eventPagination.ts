/** Updates shown at first, and added by each "Show earlier updates". */
export const EVENT_PAGE_SIZE = 20;

/**
 * The newest `count` of a chronological list. Reaches further back when the selected update (picked
 * on the map or the day stepper) is older than that.
 */
export function paginateEventSteps<T extends { cluster: { id: string } }>(
  steps: readonly T[],
  count: number,
  selectedId: string | null
): { shown: T[]; hiddenCount: number } {
  let start = Math.max(0, steps.length - count);
  const selected = selectedId ? steps.findIndex((s) => s.cluster.id === selectedId) : -1;
  if (selected !== -1) start = Math.min(start, selected);
  return { shown: steps.slice(start), hiddenCount: start };
}
