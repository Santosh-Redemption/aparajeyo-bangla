"use client";
// One write at a time, with its failure. The guest starts every try.
import { useState } from "react";
import type { CommunityAccess } from "./access";
import { type Failure, toFailure } from "./failure";

export function useAction({ onUnavailable }: CommunityAccess) {
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  async function run(work: () => Promise<void>) {
    if (isBusy) return;
    setIsBusy(true);
    setFailure(null);
    try {
      await work();
    } catch (err) {
      const reason = toFailure(err);
      setFailure(reason);
      if (reason.code === "COMMUNITY_UNAVAILABLE") onUnavailable();
    } finally {
      setIsBusy(false);
    }
  }

  return { isBusy, failure, run };
}
