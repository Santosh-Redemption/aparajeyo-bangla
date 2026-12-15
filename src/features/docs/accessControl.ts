import type { DocsAccessConfig, DocsAccessEvaluation } from './types';

export const DEFAULT_DOCS_TIMEZONE = 'Asia/Dhaka (UTC+06:00)';

export function getDefaultJuneWindow(year = 2026): {
  scheduleStart: string;
  scheduleEnd: string;
} {
  return {
    scheduleStart: `${year}-06-10T00:00:00+06:00`,
    scheduleEnd: `${year}-06-14T23:59:59+06:00`,
  };
}

export function createDefaultAccessConfig(year = 2026): DocsAccessConfig {
  const { scheduleStart, scheduleEnd } = getDefaultJuneWindow(year);
  return {
    enabled: true,
    visibilityMode: 'scheduled',
    scheduleStart,
    scheduleEnd,
    durationHours: null,
    timezone: DEFAULT_DOCS_TIMEZONE,
    restrictedTitle: 'Documentation & Pitch Deck Unavailable',
    restrictedMessage:
      'This live documentation and investor briefing portal is currently outside its scheduled public availability window (June 10, 00:00 – June 14, 23:59 UTC+06:00). Authorized administrators can sign in to preview or update the publishing schedule.',
    updatedAt: new Date().toISOString(),
    updatedBy: 'system',
  };
}

export function computeDurationWindow(
  durationHours: number,
  from: Date = new Date()
): { scheduleStart: string; scheduleEnd: string } {
  const safeHours = Math.max(0.5, Math.min(8760, durationHours));
  const startMs = from.getTime();
  const endMs = startMs + safeHours * 60 * 60 * 1000;
  return {
    scheduleStart: new Date(startMs).toISOString(),
    scheduleEnd: new Date(endMs).toISOString(),
  };
}

export function evaluateDocsAccess(
  config: DocsAccessConfig,
  now: Date = new Date()
): DocsAccessEvaluation {
  const startMs = Date.parse(config.scheduleStart);
  const endMs = Date.parse(config.scheduleEnd);
  const nowMs = now.getTime();

  const validDates = !Number.isNaN(startMs) && !Number.isNaN(endMs) && startMs <= endMs;
  const isScheduledWindow = validDates && nowMs >= startMs && nowMs <= endMs;

  if (config.visibilityMode === 'force_off') {
    return {
      allowed: false,
      reason: 'force_off',
      isScheduledWindow,
      windowStart: config.scheduleStart,
      windowEnd: config.scheduleEnd,
      nextChangeAt: null,
    };
  }

  if (config.visibilityMode === 'force_on') {
    return {
      allowed: true,
      reason: 'force_on',
      isScheduledWindow,
      windowStart: config.scheduleStart,
      windowEnd: config.scheduleEnd,
      nextChangeAt: null,
    };
  }

  if (!config.enabled) {
    return {
      allowed: false,
      reason: 'disabled',
      isScheduledWindow,
      windowStart: config.scheduleStart,
      windowEnd: config.scheduleEnd,
      nextChangeAt: null,
    };
  }

  if (!validDates) {
    return {
      allowed: false,
      reason: 'invalid_schedule',
      isScheduledWindow: false,
      windowStart: config.scheduleStart,
      windowEnd: config.scheduleEnd,
      nextChangeAt: null,
    };
  }

  if (nowMs < startMs) {
    return {
      allowed: false,
      reason: 'before_schedule',
      isScheduledWindow: false,
      windowStart: config.scheduleStart,
      windowEnd: config.scheduleEnd,
      nextChangeAt: new Date(startMs).toISOString(),
    };
  }

  if (nowMs > endMs) {
    return {
      allowed: false,
      reason: 'after_schedule',
      isScheduledWindow: false,
      windowStart: config.scheduleStart,
      windowEnd: config.scheduleEnd,
      nextChangeAt: null,
    };
  }

  return {
    allowed: true,
    reason: 'within_schedule',
    isScheduledWindow: true,
    windowStart: config.scheduleStart,
    windowEnd: config.scheduleEnd,
    nextChangeAt: new Date(endMs).toISOString(),
  };
}
