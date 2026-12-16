// S10: guest reviewer identity, pure. The database stores only the keyed hash: never a raw IP or token.
import { createHmac } from "node:crypto";

/** What the request tells about the guest. The token wins when present: one device, one reviewer. */
export interface ReviewerIdentity {
  token?: string;
  ip: string | null;
}

/**
 * HMAC-SHA256 (hex) under REVIEWER_HASH_SECRET. The "t:" and "ip:" prefixes keep a token that happens
 * to spell an IP apart from that IP. A request with neither shares the "ip:unknown" reviewer.
 */
export function reviewerHash(secretHex: string, identity: ReviewerIdentity): string {
  const subject = identity.token !== undefined ? `t:${identity.token}` : `ip:${identity.ip ?? "unknown"}`;
  return createHmac("sha256", Buffer.from(secretHex, "hex")).update(subject).digest("hex");
}

/**
 * Four hex characters that tell the authors of one community thread apart (ADR-F11). The post's ID is part
 * of it, so nobody can follow one author from thread to thread.
 */
export function authorTag(secretHex: string, postId: string, authorHash: string): string {
  return createHmac("sha256", Buffer.from(secretHex, "hex"))
    .update(`tag:${postId}:${authorHash}`).digest("hex").slice(0, 4).toUpperCase();
}

/**
 * The client's IP. A forwarding header is trusted only when FOOD_CLIENT_IP_HEADER names it, because
 * any client can send one; its last entry is the one the trusted proxy added.
 */
export function clientIp(headers: Headers, socketIp: string | null, trustedHeader: string | null): string | null {
  if (trustedHeader !== null) {
    const entries = (headers.get(trustedHeader) ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
    const last = entries.at(-1);
    if (last !== undefined) return last;
  }
  return socketIp;
}
