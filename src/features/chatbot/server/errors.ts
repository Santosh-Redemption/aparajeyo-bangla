// Pre-stream JSON errors (Chatbot API contract §4.1).
import type { ChatErrorResponse } from "../contract/schemas";

export function errorBody(
  code: ChatErrorResponse["error"]["code"],
  message: string,
  retryAfterSeconds?: number,
): ChatErrorResponse {
  return { error: { code, message, ...(retryAfterSeconds === undefined ? {} : { retry_after_s: retryAfterSeconds }) } };
}
