// Class names shared by the community's parts. They repeat the District panel's look: 44 px targets and the HUD variables.

const FOCUS = "focus-visible:outline-2 focus-visible:outline-[var(--map-brand)]";
const TARGET = `min-h-[44px] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;

export const CARD = "rounded-xl border border-[var(--hud-border)] bg-slate-50/75 dark:bg-slate-900/55";
export const CARD_BUTTON = `${CARD} ${TARGET} block w-full p-4 text-left transition-colors hover:border-[var(--lens-food)]`;
export const MUTED = "text-xs text-[var(--hud-text-muted)]";

export const PRIMARY =
  `inline-flex ${TARGET} w-full items-center justify-center gap-2 rounded-[var(--radius-hud-control)] bg-[var(--map-brand)] px-4 py-2.5 `
  + "text-sm font-semibold text-white transition-opacity hover:opacity-92 dark:text-slate-950";
export const SECONDARY =
  `inline-flex ${TARGET} items-center justify-center gap-2 rounded-[var(--radius-hud-control)] border border-[var(--hud-border)] px-4 py-2 `
  + "text-sm font-semibold text-[var(--hud-text)] transition-colors hover:bg-slate-900/5 dark:hover:bg-white/8";
/** 16 px text, so that iOS does not zoom into the field. */
export const FIELD =
  "min-h-[44px] w-full resize-none rounded-[var(--radius-hud-control)] border border-[var(--hud-border)] bg-white px-3 py-2.5 text-base "
  + `text-slate-900 placeholder:text-slate-400 ${FOCUS} dark:bg-slate-900 dark:text-slate-100`;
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
