/**
 * True only when location was already granted, so reading it on load shows no prompt. Without the
 * Permissions API there is no way to know, so the answer is no.
 */
export async function hasGeolocationGrant(
  permissions: Pick<Permissions, 'query'> | undefined
): Promise<boolean> {
  if (!permissions?.query) return false;
  try {
    const status = await permissions.query({ name: 'geolocation' });
    return status.state === 'granted';
  } catch {
    return false;
  }
}
