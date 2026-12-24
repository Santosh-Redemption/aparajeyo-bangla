"use client";
// What a failed request tells the guest. The API's own message is English and never shown.
import { FoodCommunityApiError } from "../foodService";
import { type ErrorCode, formatCount, STRINGS, type Language } from "./i18n";

export interface Failure {
  code: ErrorCode;
  retryAfterSeconds?: number;
}

export const toFailure = (err: unknown): Failure =>
  err instanceof FoodCommunityApiError
    ? { code: err.code, retryAfterSeconds: err.retryAfterSeconds }
    : { code: "INTERNAL_ERROR" };

/** `note` follows the reason: what became of the guest's text, say. */
export function FailureText({ failure, language, note }: { failure: Failure | null; language: Language; note?: string }) {
  if (failure === null) return null;
  const t = STRINGS[language];
  const minutes = Math.max(1, Math.ceil((failure.retryAfterSeconds ?? 60) / 60));
  return (
    <p role="alert" className="text-sm font-medium text-rose-600 dark:text-rose-400">
      {failure.code === "RATE_LIMITED" ? t.rateLimited(formatCount(minutes, language)) : t.errors[failure.code]}
      {note && ` ${note}`}
    </p>
  );
}
