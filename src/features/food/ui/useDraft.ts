"use client";
// A draft that outlives its form: it is stored with every change.
import { useState } from "react";
import { isBlank, newDraft } from "./drafts";
import { type Draft, readDraft, readName, writeDraft, writeName } from "./storage";

/** The stored draft of a new post, or of a reply to `postId`, or a new one. */
export function useDraft(districtId: string, postId?: string) {
  const [draft, setDraft] = useState(() => readDraft(districtId, postId) ?? newDraft({ name: readName() }));

  function change(next: Draft) {
    setDraft(next);
    writeDraft(isBlank(next) ? null : next, districtId, postId);
  }

  /** After `sent` was stored by the API. Meanwhile the guest may have left the form, or begun another draft. */
  function finish(sent: Draft) {
    writeName(sent.name.trim());
    if (readDraft(districtId, postId)?.clientId === sent.clientId) writeDraft(null, districtId, postId);
    setDraft(newDraft({ name: sent.name }));
  }

  return { draft, change, finish };
}
