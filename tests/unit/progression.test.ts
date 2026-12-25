import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPLORER_RANKS,
  PASSPORT_DIVISIONS,
  TOTAL_DISTRICTS,
  advanceStreak,
  decodeVisitedBitmask,
  encodeVisitedBitmask,
  getCompletedDivisions,
  resolveExplorerRank,
  shouldTriggerTourCompleteCard,
  useProgressionStore,
  type StreakState,
} from '../../src/store/useProgressionStore';

function resetProgressionStore() {
  useProgressionStore.setState({
    version: 1,
    onboardingStatus: 'new',
    onboardingGoal: null,
    completedStarterSteps: [],
    homeDistrictSlug: null,
    visitedDistricts: {},
    dailyQuests: {
      date: '2026-12-23',
      exploreOutsideHome: false,
      weatherForecastChecked: false,
      spotsViewed: 0,
      reviewsToday: 0,
      livePulseAnswered: false,
      livePulseCorrect: false,
    },
    streak: {
      current: 0,
      longest: 0,
      lastActiveBstDate: null,
      freezesLeft: 2,
      lastFreezeWeek: '2026-W52',
    },
    xp: 0,
    totalReviewsSubmitted: 0,
    livePulseCorrectTotal: 0,
    soundEnabled: true,
    showExploredLayer: false,
    hydrated: true,
    arrivedViaDeepLink: false,
    passportOpen: false,
    celebrationNotice: null,
    oraCelebrateNonce: 0,
  });
}

describe('useProgressionStore & 64-District Passport', () => {
  beforeEach(() => {
    resetProgressionStore();
  });

  it('covers all 64 districts across 8 divisions with zero duplicates', () => {
    assert.equal(PASSPORT_DIVISIONS.length, 8);
    assert.equal(TOTAL_DISTRICTS, 64);
    const seen = new Set<string>();
    for (const div of PASSPORT_DIVISIONS) {
      assert.ok(div.nameEn.length > 0 && div.nameBn.length > 0);
      assert.ok(div.stampEn.length > 0 && div.stampBn.length > 0);
      for (const d of div.districts) {
        assert.equal(seen.has(d.slug), false, `duplicate slug ${d.slug}`);
        seen.add(d.slug);
      }
    }
    assert.equal(seen.size, 64);
  });

  it('enforces strict safety guardrail: never stamps or celebrates alert-context district opens', () => {
    const store = useProgressionStore.getState();
    store.recordDistrictVisit('dhaka', { source: 'alert', lens: 'map' });
    store.recordDistrictVisit('chattogram', {
      source: 'map',
      lens: 'map',
      isAlertContext: true,
    });

    const after = useProgressionStore.getState();
    assert.equal(Object.keys(after.visitedDistricts).length, 0);
    assert.equal(after.xp, 0);
    assert.equal(after.oraCelebrateNonce, 0);
    assert.equal(after.celebrationNotice, null);
  });

  it('stamps districts, completes Sylhet division (4/4), and unlocks division stamp', () => {
    const sylhet = PASSPORT_DIVISIONS.find((d) => d.id === 'Sylhet');
    assert.ok(sylhet);
    assert.equal(sylhet.districts.length, 4);

    for (const d of sylhet.districts) {
      useProgressionStore.getState().recordDistrictVisit(d.slug, { source: 'map', lens: 'map' });
    }

    const state = useProgressionStore.getState();
    assert.equal(Object.keys(state.visitedDistricts).length, 4);
    const completed = getCompletedDivisions(state.visitedDistricts);
    assert.equal(completed.length, 1);
    assert.equal(completed[0].id, 'Sylhet');
    assert.equal(state.celebrationNotice?.kind, 'division');
    assert.equal(resolveExplorerRank(4).current.level, EXPLORER_RANKS[1].level);
  });

  it('supports non-linear 6-step feature tour completion and awards First Explorer badge', () => {
    useProgressionStore.getState().startGuidedTour();
    useProgressionStore.getState().completeStarterStep('food');
    useProgressionStore.getState().completeStarterStep('news');
    useProgressionStore.getState().completeStarterStep('travel');
    useProgressionStore.getState().completeStarterStep('weather');
    useProgressionStore.getState().completeStarterStep('passport');
    assert.equal(useProgressionStore.getState().onboardingStatus, 'in_progress');

    useProgressionStore.getState().completeStarterStep('district');
    const finalState = useProgressionStore.getState();
    assert.equal(finalState.onboardingStatus, 'completed');
    assert.equal(finalState.completedStarterSteps.length, 6);
    assert.equal(finalState.celebrationNotice?.kind, 'starter_complete');
  });

  it('clears arrivedViaDeepLink when starting or replaying the guided tour', () => {
    useProgressionStore.setState({ arrivedViaDeepLink: true, passportOpen: true });
    useProgressionStore.getState().startGuidedTour();
    const afterStart = useProgressionStore.getState();
    assert.equal(afterStart.arrivedViaDeepLink, false);
    assert.equal(afterStart.passportOpen, false);
    assert.equal(afterStart.onboardingStatus, 'in_progress');
  });

  it('advances streaks cleanly and applies forgiving weekly freezes on missed days', () => {
    const start: StreakState = {
      current: 3,
      longest: 5,
      lastActiveBstDate: '2026-12-21',
      freezesLeft: 2,
      lastFreezeWeek: '2026-W52',
    };

    // Same day -> unchanged
    assert.equal(advanceStreak(start, '2026-12-21').current, 3);

    // Consecutive day -> +1
    const nextDay = advanceStreak(start, '2026-12-22');
    assert.equal(nextDay.current, 4);
    assert.equal(nextDay.freezesLeft, 2);

    // Missed 1 day (Dec 22 skipped, active Dec 23) -> consumes 1 freeze, streak survives
    const frozen = advanceStreak(start, '2026-12-23');
    assert.equal(frozen.current, 4);
    assert.equal(frozen.freezesLeft, 1);

    // Missed 4 days -> exceeds freezes, resets gently to 1
    const reset = advanceStreak(start, '2026-12-26');
    assert.equal(reset.current, 1);
    assert.equal(reset.longest, 5);
  });

  it('round-trips 64-district bitmask and zero-login Transfer Code accurately', () => {
    useProgressionStore.getState().recordDistrictVisit('dhaka', { source: 'map' });
    useProgressionStore.getState().recordDistrictVisit('sylhet', { source: 'map' });
    useProgressionStore.getState().recordDistrictVisit('coxs_bazar', { source: 'map' });
    useProgressionStore.getState().recordDistrictVisit('panchagarh', { source: 'map' });

    const before = useProgressionStore.getState();
    const mask = encodeVisitedBitmask(before.visitedDistricts);
    assert.equal(mask.length, 16);
    assert.deepEqual(decodeVisitedBitmask(mask).sort(), [
      'coxs_bazar',
      'dhaka',
      'panchagarh',
      'sylhet',
    ]);

    const code = before.exportPassportCode();
    assert.ok(code.startsWith('AB-PASS-1:'));

    // Reset and import onto a "fresh device"
    resetProgressionStore();
    const res = useProgressionStore.getState().importPassportCode(code);
    assert.equal(res.ok, true);
    const restored = useProgressionStore.getState();
    assert.equal(Object.keys(restored.visitedDistricts).length, 4);
    assert.equal(restored.homeDistrictSlug, 'dhaka');

    // Invalid codes are rejected cleanly
    assert.equal(useProgressionStore.getState().importPassportCode('not-a-code').ok, false);
    assert.equal(useProgressionStore.getState().importPassportCode('AB-PASS-1:!!!').ok, false);
  });

  it('does not throw when window.localStorage throws SecurityError', () => {
    const prevWindow = globalThis.window;
    const blocked = {} as Record<string, unknown>;
    Object.defineProperty(blocked, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: blocked,
    });
    try {
      assert.doesNotThrow(() => useProgressionStore.getState().hydrateProgress(false));
      assert.doesNotThrow(() =>
        useProgressionStore.getState().recordDistrictVisit('tangail', { source: 'map' })
      );
      assert.doesNotThrow(() => useProgressionStore.getState().setSoundEnabled(true));
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: prevWindow,
      });
    }
  });
});

describe('sound is off until the reader turns it on (AUD-082)', () => {
  const realWindow = globalThis.window;
  const stored = new Map<string, string>();

  beforeEach(() => {
    stored.clear();
    globalThis.window = {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => void stored.set(key, value),
      },
    } as unknown as Window & typeof globalThis;
    resetProgressionStore();
    useProgressionStore.setState({ hydrated: false });
  });

  afterEach(() => {
    globalThis.window = realWindow;
  });

  it('starts muted for a new reader', () => {
    assert.equal(useProgressionStore.getInitialState().soundEnabled, false);
    useProgressionStore.getState().hydrateProgress();
    assert.equal(useProgressionStore.getState().soundEnabled, false);
  });

  it('keeps a saved choice to have sound on', () => {
    stored.set('ab.progress.v1', JSON.stringify({ version: 1, soundEnabled: true }));
    useProgressionStore.getState().hydrateProgress();
    assert.equal(useProgressionStore.getState().soundEnabled, true);
  });
});

describe('shouldTriggerTourCompleteCard', () => {
  it('never replays the completion card on refresh after hydration', () => {
    assert.equal(shouldTriggerTourCompleteCard(null, 'completed', true), false);
    assert.equal(shouldTriggerTourCompleteCard('in_progress', 'completed', false), false);
    assert.equal(shouldTriggerTourCompleteCard('completed', 'completed', true), false);
    assert.equal(shouldTriggerTourCompleteCard('skipped', 'completed', true), false);
  });

  it('triggers only on live post-hydration completion transitions', () => {
    assert.equal(shouldTriggerTourCompleteCard('in_progress', 'completed', true), true);
    assert.equal(shouldTriggerTourCompleteCard('new', 'completed', true), true);
  });
});
