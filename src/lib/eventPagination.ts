/** Updates shown at first, and added by each "Show earlier updates". */
export const EVENT_PAGE_SIZE = 20;

/**
 * The newest `count` of a chronological list. When the selected update (picked on the map or the
 * day stepper) is older than that tail, returns a window centered forward from the selected update
 * that can be expanded in either direction via `extraBefore` and `extraAfter`.
 */
export function paginateEventSteps<T extends { cluster: { id: string } }>(
  steps: readonly T[],
  count: number,
  selectedId: string | null,
  extraBefore = 0,
  extraAfter = 0
): { shown: T[]; hiddenCount: number; hiddenNewerCount: number } {
  const tailStart = Math.max(0, steps.length - count);
  const selected = selectedId ? steps.findIndex((s) => s.cluster.id === selectedId) : -1;
  if (selected !== -1 && selected < tailStart) {
    const start = Math.max(0, selected - extraBefore);
    const end = Math.min(steps.length, selected + Math.max(count, EVENT_PAGE_SIZE) + extraAfter);
    return {
      shown: steps.slice(start, end),
      hiddenCount: start,
      hiddenNewerCount: steps.length - end,
    };
  }
  return { shown: steps.slice(tailStart), hiddenCount: tailStart, hiddenNewerCount: 0 };
}
