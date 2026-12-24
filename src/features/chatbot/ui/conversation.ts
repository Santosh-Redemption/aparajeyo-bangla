// The conversation, held in page memory so that closing Ora, or tapping a source on a phone, never
// loses it. A reload or "New chat" clears it. Never written to storage (ADR-0008).
import type { ChatMessage } from "./useChatStream";

const EMPTY: ChatMessage[] = [];
let messages = EMPTY;
const listeners = new Set<() => void>();

export const getConversation = () => messages;
export const getEmptyConversation = () => EMPTY;

export function subscribeConversation(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function updateConversation(change: (current: ChatMessage[]) => ChatMessage[]) {
  messages = change(messages);
  for (const listener of listeners) listener();
}

/** "New chat". Tests call it too, so one test's turns never reach the next. */
export function resetConversation() {
  updateConversation(() => EMPTY);
}
