// Placeholders in the shape of what is loading.
import { CARD, SKELETON } from "./styles";

/** Three cards shaped like posts. */
export function PostSkeletons({ label }: { label: string }) {
  return (
    <div role="status" className="space-y-2.5">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((card) => (
        <div key={card} aria-hidden="true" className={`${CARD} animate-pulse space-y-2 p-4 motion-reduce:animate-none`}>
          <div className="h-4 w-20 rounded-full bg-slate-200/80 dark:bg-slate-800/80" />
          <div className="h-4 w-3/4 rounded bg-slate-200/80 dark:bg-slate-800/80" />
          <div className="h-3 w-full rounded bg-slate-200/70 dark:bg-slate-800/70" />
          <div className="h-3 w-1/3 rounded bg-slate-200/60 dark:bg-slate-800/60" />
        </div>
      ))}
    </div>
  );
}

/** A few lines, for a menu that may turn out not to exist: no heading promises one. */
export function MenuSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="space-y-2">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className={`${SKELETON} h-4 w-1/3`} />
      <div aria-hidden="true" className={`${SKELETON} h-11`} />
    </div>
  );
}
