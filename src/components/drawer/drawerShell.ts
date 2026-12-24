import { cn } from '@/lib/utils';

/**
 * Shared header, action-row, and close-button styling for the news, alert, and developing-event
 * drawers. All three drawers now mount inside `MapPanel` (which owns the mobile bottom sheet,
 * drag physics, backdrop, focus management, and exit slide) and share only these inner styles here.
 */

export function drawerHeaderClass(isDark: boolean): string {
  return cn('shrink-0 border-b px-5 py-4', isDark ? 'border-slate-800' : 'border-slate-200');
}

/**
 * Header action rows pull 10px into the header padding, so 44px buttons keep their icons on the
 * padding line.
 */
export const DRAWER_HEADER_ACTIONS_CLASS = '-mr-2.5 -mt-2.5 flex shrink-0 items-center gap-1';

/** A true 44×44px close button. */
export function drawerCloseButtonClass(isDark: boolean): string {
  return cn(
    'inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors duration-[var(--motion-fast)]',
    'focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]',
    isDark
      ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
  );
}
