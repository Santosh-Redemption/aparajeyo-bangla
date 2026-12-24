// Class names shared by the community's parts. They repeat the District panel's look: 44 px targets and the HUD variables.

const FOCUS = "focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]";
const TARGET = `min-h-[44px] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;

export const CARD = "rounded-xl border border-[var(--hud-border)] bg-slate-50/75 dark:bg-slate-900/55";
export const CARD_BUTTON = `${CARD} ${TARGET} block w-full p-4 text-left transition-colors hover:border-[var(--lens-food)]`;
export const MUTED = "text-xs text-[var(--hud-text-muted)]";

export const PRIMARY =
  `inline-flex ${TARGET} w-full items-center justify-center gap-2 rounded-[var(--radius-hud-control)] bg-[var(--map-brand)] px-4 py-2.5 `
  + "text-sm font-semibold text-white transition-opacity hover:opacity-92 dark:text-slate-950";
const OUTLINE =
  `inline-flex ${TARGET} items-center justify-center gap-2 rounded-[var(--radius-hud-control)] border border-[var(--hud-border)] px-4 py-2 `
  + "text-sm font-semibold transition-colors hover:bg-slate-900/5 dark:hover:bg-white/8";
export const SECONDARY = `${OUTLINE} text-[var(--hud-text)]`;
/** The button that erases for good. */
export const DANGER = `${OUTLINE} text-rose-600 dark:text-rose-400`;
/** 16 px text, so that iOS does not zoom into the field. */
export const FIELD =
  "min-h-[44px] w-full resize-none rounded-[var(--radius-hud-control)] border border-[var(--hud-border)] bg-white px-3 py-2.5 text-base "
  + `text-slate-900 placeholder:text-slate-400 ${FOCUS} dark:bg-slate-900 dark:text-slate-100 aria-[invalid=true]:border-rose-500`;
/** The label above a field. */
export const LABEL = "block space-y-1 text-xs font-semibold leading-relaxed text-[var(--hud-text)]";
/** A form's actions. Stuck to the bottom of the scrolling sheet, so Send stays in reach; opaque, so fields pass under it. */
export const ACTION_BAR =
  "sticky bottom-0 z-10 space-y-2 border-t border-[var(--hud-border)] bg-white pt-2 pb-[max(8px,env(safe-area-inset-bottom))] dark:bg-slate-900";
/** A grey bar that stands for content on its way. */
export const SKELETON = "animate-pulse rounded-xl bg-slate-200/80 motion-reduce:animate-none dark:bg-slate-800/80";
/** A small action in a row of them. */
export const QUIET =
  `inline-flex ${TARGET} min-w-[44px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--hud-text-muted)] `
  + "transition-colors hover:bg-slate-900/5 hover:text-[var(--hud-text)] dark:hover:bg-white/8";

export const segment = (isSelected: boolean) =>
  `flex ${TARGET} min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors `
  + (isSelected
    ? "bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white"
    : "text-[var(--hud-text-muted)] hover:text-[var(--hud-text)]");

export const pill = (isSelected: boolean) =>
  `inline-flex ${TARGET} min-w-[44px] items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors `
  + (isSelected
    ? "border-[var(--lens-food)] bg-[var(--lens-food)]/8 text-[var(--lens-food)]"
    : "border-[var(--hud-border)] text-[var(--hud-text)] hover:bg-slate-900/5 dark:hover:bg-white/8");

/** The filter button and the sort select of the feed's one-row toolbar: 44 px on touch, 36 px from md up. */
export const TOOLBAR_CONTROL =
  "inline-flex min-h-[44px] md:min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[var(--radius-hud-control)] border border-[var(--hud-border)] "
  + "bg-white px-3 text-[13px] font-semibold text-[var(--hud-text)] transition-colors hover:bg-slate-900/5 dark:bg-slate-900 dark:hover:bg-white/8 "
  + FOCUS;
/** Opaque, so the posts below never show through. */
export const POPOVER =
  "absolute left-0 top-full z-20 mt-1.5 w-[min(18rem,calc(100vw-2rem))] space-y-3 rounded-xl border border-[var(--hud-border)] "
  + "bg-white p-3 shadow-lg dark:bg-slate-900";

// v0.9, community dish prices: opaque, and small text that keeps 4.5:1 in both themes and wraps in Bangla.
export const PANEL = "rounded-xl border border-[var(--hud-border)] bg-white p-3 dark:bg-slate-900";
export const SMALL = "break-words text-xs leading-relaxed text-slate-600 dark:text-slate-300";
