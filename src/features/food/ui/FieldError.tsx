// The message under one field. Always there, so that a screen reader hears it arrive; unseen while empty.
export function FieldError({ id, message }: { id: string; message: string | null | undefined }) {
  return (
    <p
      id={id} aria-live="polite"
      className={message ? "break-words text-xs font-medium leading-relaxed text-rose-700 dark:text-rose-300" : "sr-only"}
    >
      {message}
    </p>
  );
}

/** What marks a field as wrong, and ties it to its message. */
export const invalidProps = (id: string, message: string | null | undefined) =>
  message ? { "aria-invalid": true, "aria-describedby": id } : {};
