// The client IP behind exactly one trusted proxy hop (ADR-0003): Render's proxy appends the address
// it saw to X-Forwarded-For, so only the last entry can be trusted; the client wrote the rest.

/** The last X-Forwarded-For entry, or null when the header is absent or empty. */
export function clientIp(forwardedFor: string | undefined): string | null {
  const last = forwardedFor?.split(",").at(-1)?.trim();
  return last ? last : null;
}
