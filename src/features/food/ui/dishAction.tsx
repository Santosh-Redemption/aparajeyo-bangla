"use client";
// One write of a community price at a time, with what the guest is told when it fails.
import { useState } from "react";
import { type DishPriceClientErrorCode, FoodDishPriceApiError } from "../foodService";
import { formatCount, type Language, STRINGS } from "./i18n";

export interface DishFailure {
  code: DishPriceClientErrorCode;
  retryAfterSeconds?: number;
}

export function useDishAction() {
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState<DishFailure | null>(null);

  async function run(work: () => Promise<void>) {
    if (isBusy) return;
    setIsBusy(true);
    setFailure(null);
    try {
      await work();
    } catch (err) {
      setFailure(err instanceof FoodDishPriceApiError
        ? { code: err.code, retryAfterSeconds: err.retryAfterSeconds }
        : { code: "INTERNAL_ERROR" });
    } finally {
      setIsBusy(false);
    }
  }

  return { isBusy, failure, run };
}

/** The API's own message is English and never shown. */
/** `note` follows the reason: what became of the guest's text, say. */
export function DishFailureText({ failure, language, note }: { failure: DishFailure | null; language: Language; note?: string }) {
  if (failure === null) return null;
  const t = STRINGS[language];
  const minutes = Math.max(1, Math.ceil((failure.retryAfterSeconds ?? 60) / 60));
  return (
    <p role="alert" className="break-words text-sm font-medium leading-relaxed text-rose-700 dark:text-rose-300">
      {failure.code === "RATE_LIMITED" ? t.rateLimited(formatCount(minutes, language)) : t.dishes.errors[failure.code]}
      {note && ` ${note}`}
    </p>
  );
}
