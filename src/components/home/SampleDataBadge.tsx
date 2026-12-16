import { cn } from '@/lib/utils';

/** Marks /home preview figures that come from mock data, not from a live feed. */
export default function SampleDataBadge({
  isBangla,
  className,
}: {
  isBangla: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center px-2 py-0.5 rounded-full border border-dashed border-amber-600/50 bg-amber-500/10 text-[11px] font-semibold text-amber-800 dark:text-amber-300',
        className
      )}
    >
      {isBangla ? 'নমুনা তথ্য' : 'Example data'}
    </span>
  );
}
