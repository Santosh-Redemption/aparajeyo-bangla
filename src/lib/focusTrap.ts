/** Keeps Tab and Shift+Tab inside an open modal dialog. */

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

interface Focusable {
  tabIndex: number;
  getClientRects(): { length: number };
  focus(): void;
}

interface TrapKeyEvent {
  key: string;
  shiftKey: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

/**
 * Handles one keydown for a modal `container`. Tab never reaches handlers of the page behind it.
 * Focus wraps at the two ends, and returns to the dialog if it has left.
 */
export function trapTabKey(
  event: TrapKeyEvent,
  container: { querySelectorAll(selector: string): ArrayLike<unknown> },
  active: unknown
): void {
  if (event.key !== 'Tab') return;
  event.stopPropagation();

  const stops = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR) as ArrayLike<Focusable>)
    // Skips hidden controls and roving-tabindex items
    .filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
  if (stops.length === 0) {
    event.preventDefault();
    return;
  }

  const at = stops.indexOf(active as Focusable);
  const atEdge = event.shiftKey ? at <= 0 : at === -1 || at === stops.length - 1;
  if (!atEdge) return;
  event.preventDefault();
  stops[event.shiftKey ? stops.length - 1 : 0].focus();
}
