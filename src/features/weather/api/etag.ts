/**
 * Formats the weak ETag `W/"weather-<epoch>"` from `weather:epoch`.
 * When Valkey is cold or unreachable (`epoch === null || epoch <= 0`), falls back to the
 * deterministic Unix-second timestamp of `issued_at` so PG fallback responses still carry a
 * valid weak `W/"weather-<epoch>"` tag that rotates on every new sync.
 */
export function formatWeatherWeakEtag(epoch: number | null, issuedAtIso: string): string {
  const parsedSeconds = Math.floor(Date.parse(issuedAtIso) / 1000);
  const effectiveEpoch =
    epoch !== null && Number.isInteger(epoch) && epoch > 0
      ? epoch
      : Number.isFinite(parsedSeconds) && parsedSeconds > 0
        ? parsedSeconds
        : 1;
  return `W/"weather-${effectiveEpoch}"`;
}

function stripWeakPrefix(tag: string): string {
  const trimmed = tag.trim();
  return trimmed.startsWith("W/") ? trimmed.slice(2).trim() : trimmed;
}

/**
 * RFC 9110 §8.8.3.2 weak entity-tag comparison for `If-None-Match`.
 * Supports `*`, single tags (`W/"weather-42"` or `"weather-42"`), and comma-separated lists.
 */
export function matchesIfNoneMatch(
  ifNoneMatchHeader: string | undefined | null,
  currentEtag: string,
): boolean {
  if (!ifNoneMatchHeader) return false;
  const trimmed = ifNoneMatchHeader.trim();
  if (trimmed.length === 0) return false;
  if (trimmed === "*") return true;

  const targetOpaque = stripWeakPrefix(currentEtag);
  if (!targetOpaque.startsWith('"') || !targetOpaque.endsWith('"')) {
    return false;
  }

  // Split on commas outside quotes.
  const candidates = trimmed.match(/(?:W\/)?"[^"]*"|\*/g);
  if (!candidates) return false;

  for (const candidate of candidates) {
    if (candidate === "*") return true;
    if (stripWeakPrefix(candidate) === targetOpaque) return true;
  }
  return false;
}
