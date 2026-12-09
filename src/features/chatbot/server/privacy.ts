// One-way identifiers (ADR-0008): a Visitor ID or IP is never stored or logged as is.
import { createHash } from "node:crypto";

/**
 * A salted SHA-256 of an identifier, truncated to 32 hex characters. `kind` separates the hashes of
 * different identifiers; the salt (CHAT_ID_SALT) keeps them from being reversed by enumeration.
 */
export function hashId(kind: "visitor" | "ip", value: string, salt = ""): string {
  return createHash("sha256").update(`${salt}\u0000${kind}\u0000${value}`).digest("hex").slice(0, 32);
}
