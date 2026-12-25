import { create } from 'zustand';
import { districts } from '@/data/mockData';
import { getTodayBstDate } from '@/features/news';
import { track } from '@/lib/analytics';
import { markFirstRunHintDismissed } from '@/lib/panelHelpers';
import {
  playMilestoneFanfare,
  playStampChime,
  playStepTick,
  playTourStart,
  triggerHaptic,
} from '@/lib/soundFx';
import type { SelectionSource } from '@/store/useMapStore';

export const PROGRESS_STORAGE_KEY = 'ab.progress.v1';
export const TRANSFER_CODE_PREFIX = 'AB-PASS-1:';
export const TOTAL_DISTRICTS = districts.length; // 64

export type OnboardingStatus = 'new' | 'in_progress' | 'completed' | 'skipped';

/**
 * Returns true only when onboarding transitions to `'completed'` after hydration
 * has already settled — never when refreshing a page whose stored status is
 * already `'completed'`.
 */
export function shouldTriggerTourCompleteCard(
  prevStatus: OnboardingStatus | null,
  nextStatus: OnboardingStatus,
  hydrated: boolean
): boolean {
  if (!hydrated || prevStatus === null) return false;
  return (
    (prevStatus === 'in_progress' || prevStatus === 'new') &&
    nextStatus === 'completed'
  );
}
export type OnboardingGoal = 'food' | 'weather' | 'news' | 'explore';
export type StarterStepId =
  | 'district'
  | 'food'
  | 'news'
  | 'travel'
  | 'weather'
  | 'passport';

export const STARTER_STEPS: readonly StarterStepId[] = [
  'district',
  'food',
  'news',
  'travel',
  'weather',
  'passport',
] as const;

export interface DivisionMeta {
  readonly id: string;
  readonly nameEn: string;
  readonly nameBn: string;
  readonly stampEn: string;
  readonly stampBn: string;
  readonly districts: readonly {
    readonly slug: string;
    readonly nameEn: string;
    readonly nameBn: string;
    readonly lat: number;
    readonly lng: number;
  }[];
}

const DIVISION_ORDER: readonly {
  id: string;
  nameEn: string;
  nameBn: string;
  stampEn: string;
  stampBn: string;
}[] = [
  // Ordered smallest-first for motivating early division completions (4 -> 13 districts)
  {
    id: 'Sylhet',
    nameEn: 'Sylhet',
    nameBn: 'সিলেট',
    stampEn: 'Sylhet Tea Explorer',
    stampBn: 'সিলেট চা-অভিযাত্রী',
  },
  {
    id: 'Mymensingh',
    nameEn: 'Mymensingh',
    nameBn: 'ময়মনসিংহ',
    stampEn: 'Brahmaputra Path',
    stampBn: 'ব্রহ্মপুত্র পথিক',
  },
  {
    id: 'Barishal',
    nameEn: 'Barishal',
    nameBn: 'বরিশাল',
    stampEn: 'River Delta Voyager',
    stampBn: 'নদীবিধৌত পর্যটক',
  },
  {
    id: 'Rangpur',
    nameEn: 'Rangpur',
    nameBn: 'রংপুর',
    stampEn: 'Northern Horizon',
    stampBn: 'উত্তরবঙ্গ অভিযাত্রী',
  },
  {
    id: 'Rajshahi',
    nameEn: 'Rajshahi',
    nameBn: 'রাজশাহী',
    stampEn: 'Silk & Heritage Scout',
    stampBn: 'রেশম ও ঐতিহ্য পথিক',
  },
  {
    id: 'Khulna',
    nameEn: 'Khulna',
    nameBn: 'খুলনা',
    stampEn: 'Sundarbans Ranger',
    stampBn: 'সুন্দরবন অভিযাত্রী',
  },
  {
    id: 'Chattogram',
    nameEn: 'Chattogram',
    nameBn: 'চট্টগ্রাম',
    stampEn: 'Hills & Coast Explorer',
    stampBn: 'পাহাড় ও সৈকত পথিক',
  },
  {
    id: 'Dhaka',
    nameEn: 'Dhaka',
    nameBn: 'ঢাকা',
    stampEn: 'Heartland Navigator',
    stampBn: 'রাজধানী বিশারদ',
  },
];

export const PASSPORT_DIVISIONS: readonly DivisionMeta[] = DIVISION_ORDER.map((meta) => ({
  ...meta,
  districts: districts
    .filter((d) => d.division.toLowerCase() === meta.id.toLowerCase())
    .sort((a, b) => a.nameEn.localeCompare(b.nameEn))
    .map((d) => ({
      slug: d.districtCode,
      nameEn: d.nameEn,
      nameBn: d.nameBn,
      lat: d.lat,
      lng: d.lng,
    })),
}));

const CANONICAL_SLUGS: readonly string[] = districts
  .map((d) => d.districtCode)
  .sort((a, b) => a.localeCompare(b));

const DISTRICT_BY_SLUG = new Map(districts.map((d) => [d.districtCode, d]));

export function getDistrictMeta(slug: string | null | undefined) {
  if (!slug) return null;
  return DISTRICT_BY_SLUG.get(slug.toLowerCase()) ?? null;
}

export interface ExplorerRank {
  readonly level: number;
  readonly minDistricts: number;
  readonly titleEn: string;
  readonly titleBn: string;
}

export const EXPLORER_RANKS: readonly ExplorerRank[] = [
  { level: 1, minDistricts: 0, titleEn: 'Newcomer', titleBn: 'নতুন পথিক' },
  { level: 2, minDistricts: 4, titleEn: 'District Explorer', titleBn: 'জেলা অভিযাত্রী' },
  { level: 3, minDistricts: 12, titleEn: 'Division Navigator', titleBn: 'বিভাগীয় পথিক' },
  { level: 4, minDistricts: 32, titleEn: 'Map Master', titleBn: 'মানচিত্র বিশারদ' },
  { level: 5, minDistricts: 64, titleEn: 'Aparajeyo Ambassador', titleBn: 'অপরাজেয় দূত' },
] as const;

export function resolveExplorerRank(stampedCount: number): {
  current: ExplorerRank;
  next: ExplorerRank | null;
} {
  let current = EXPLORER_RANKS[0];
  let next: ExplorerRank | null = EXPLORER_RANKS[1] ?? null;
  for (let i = 0; i < EXPLORER_RANKS.length; i++) {
    if (stampedCount >= EXPLORER_RANKS[i].minDistricts) {
      current = EXPLORER_RANKS[i];
      next = EXPLORER_RANKS[i + 1] ?? null;
    }
  }
  return { current, next };
}

export interface DistrictStampRecord {
  firstAt: string;
  lensesUsed: string[];
}

export interface DailyQuestState {
  date: string;
  exploreOutsideHome: boolean;
  weatherForecastChecked: boolean;
  spotsViewed: number;
  reviewsToday: number;
  livePulseAnswered: boolean;
  livePulseCorrect: boolean;
}

export interface StreakState {
  current: number;
  longest: number;
  lastActiveBstDate: string | null;
  freezesLeft: number;
  lastFreezeWeek: string | null;
}

export interface CelebrationNotice {
  id: number;
  kind: 'step' | 'stamp' | 'division' | 'quest' | 'starter_complete';
  titleEn: string;
  titleBn: string;
  subtitleEn?: string;
  subtitleBn?: string;
}

export interface PersistedProgressV1 {
  version: 1;
  onboardingStatus: OnboardingStatus;
  onboardingGoal: OnboardingGoal | null;
  completedStarterSteps: StarterStepId[];
  homeDistrictSlug: string | null;
  visitedDistricts: Record<string, DistrictStampRecord>;
  dailyQuests: DailyQuestState;
  streak: StreakState;
  xp: number;
  totalReviewsSubmitted: number;
  livePulseCorrectTotal: number;
  soundEnabled: boolean;
  showExploredLayer: boolean;
}

export interface ProgressionState extends PersistedProgressV1 {
  hydrated: boolean;
  arrivedViaDeepLink: boolean;
  passportOpen: boolean;
  passportInitialTab: 'passport' | 'quests' | 'card';
  celebrationNotice: CelebrationNotice | null;
  oraCelebrateNonce: number;

  // Lifecycle
  hydrateProgress: (hasDeepLink?: boolean) => void;
  setPassportOpen: (open: boolean, tab?: 'passport' | 'quests' | 'card') => void;
  setPassportTab: (tab: 'passport' | 'quests' | 'card') => void;
  dismissCelebration: () => void;

  // Onboarding
  pickOnboardingGoal: (goal: OnboardingGoal) => void;
  startGuidedTour: () => void;
  skipOnboarding: () => void;
  completeStarterStep: (step: StarterStepId) => void;

  // Exploration & Quests (strictly excludes alert/crisis interactions)
  recordDistrictVisit: (
    slug: string,
    opts?: { source?: SelectionSource; lens?: string; isAlertContext?: boolean }
  ) => void;
  recordWeatherInteraction: () => void;
  recordSpotDiscovery: () => void;
  recordFoodReviewSubmitted: () => void;
  recordLivePulseAnswer: (correct: boolean) => void;

  // Preferences & Portability
  setSoundEnabled: (enabled: boolean) => void;
  setShowExploredLayer: (show: boolean) => void;
  exportPassportCode: () => string;
  importPassportCode: (rawCode: string) => { ok: boolean; error?: string };
}

function emptyDailyQuests(date: string): DailyQuestState {
  return {
    date,
    exploreOutsideHome: false,
    weatherForecastChecked: false,
    spotsViewed: 0,
    reviewsToday: 0,
    livePulseAnswered: false,
    livePulseCorrect: false,
  };
}

/** ISO week key `YYYY-Www` from a `YYYY-MM-DD` BST date string. */
export function getIsoWeekKey(bstDate: string): string {
  const parts = bstDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return bstDate;
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Calendar day difference (`later - earlier`) between two `YYYY-MM-DD` dates. */
export function diffBstDays(earlier: string, later: string): number {
  const a = earlier.split('-').map(Number);
  const b = later.split('-').map(Number);
  if (a.length !== 3 || b.length !== 3) return 0;
  const tA = Date.UTC(a[0], a[1] - 1, a[2]);
  const tB = Date.UTC(b[0], b[1] - 1, b[2]);
  return Math.round((tB - tA) / 86_400_000);
}

/** Pure streak updater with 2 forgiving weekly Streak Freezes. */
export function advanceStreak(prev: StreakState, todayBstDate: string): StreakState {
  const currentWeek = getIsoWeekKey(todayBstDate);
  const freezesRefilled = prev.lastFreezeWeek !== currentWeek ? 2 : prev.freezesLeft;

  if (!prev.lastActiveBstDate) {
    return {
      current: 1,
      longest: Math.max(prev.longest, 1),
      lastActiveBstDate: todayBstDate,
      freezesLeft: freezesRefilled,
      lastFreezeWeek: currentWeek,
    };
  }

  const gap = diffBstDays(prev.lastActiveBstDate, todayBstDate);
  if (gap <= 0) {
    return {
      ...prev,
      freezesLeft: freezesRefilled,
      lastFreezeWeek: currentWeek,
    };
  }

  if (gap === 1) {
    const nextCurrent = prev.current + 1;
    return {
      current: nextCurrent,
      longest: Math.max(prev.longest, nextCurrent),
      lastActiveBstDate: todayBstDate,
      freezesLeft: freezesRefilled,
      lastFreezeWeek: currentWeek,
    };
  }

  const missedDays = gap - 1;
  if (missedDays <= freezesRefilled) {
    const nextCurrent = prev.current + 1;
    return {
      current: nextCurrent,
      longest: Math.max(prev.longest, nextCurrent),
      lastActiveBstDate: todayBstDate,
      freezesLeft: freezesRefilled - missedDays,
      lastFreezeWeek: currentWeek,
    };
  }

  return {
    current: 1,
    longest: Math.max(prev.longest, 1),
    lastActiveBstDate: todayBstDate,
    freezesLeft: freezesRefilled,
    lastFreezeWeek: currentWeek,
  };
}

function createInitialPersisted(today: string): PersistedProgressV1 {
  return {
    version: 1,
    onboardingStatus: 'in_progress',
    onboardingGoal: 'explore',
    completedStarterSteps: [],
    homeDistrictSlug: null,
    visitedDistricts: {},
    dailyQuests: emptyDailyQuests(today),
    streak: {
      current: 0,
      longest: 0,
      lastActiveBstDate: null,
      freezesLeft: 2,
      lastFreezeWeek: getIsoWeekKey(today),
    },
    xp: 0,
    totalReviewsSubmitted: 0,
    livePulseCorrectTotal: 0,
    soundEnabled: false,
    showExploredLayer: false,
  };
}

function readProgressStorage(): PersistedProgressV1 | null {
  if (typeof window === 'undefined') return null;
  try {
    if (typeof window.localStorage === 'undefined') return null;
    const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedProgressV1>;
    if (!parsed || parsed.version !== 1) return null;
    return parsed as PersistedProgressV1;
  } catch {
    return null;
  }
}

function writeProgressStorage(data: PersistedProgressV1): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof window.localStorage === 'undefined') return;
    window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Gracefully ignore SecurityError / quota errors
  }
}

function extractPersisted(s: ProgressionState): PersistedProgressV1 {
  return {
    version: 1,
    onboardingStatus: s.onboardingStatus,
    onboardingGoal: s.onboardingGoal,
    completedStarterSteps: s.completedStarterSteps,
    homeDistrictSlug: s.homeDistrictSlug,
    visitedDistricts: s.visitedDistricts,
    dailyQuests: s.dailyQuests,
    streak: s.streak,
    xp: s.xp,
    totalReviewsSubmitted: s.totalReviewsSubmitted,
    livePulseCorrectTotal: s.livePulseCorrectTotal,
    soundEnabled: s.soundEnabled,
    showExploredLayer: s.showExploredLayer,
  };
}

/** Encodes 64 visited districts into a 16-char hex bitmask (two 32-bit halves). */
export function encodeVisitedBitmask(visited: Record<string, DistrictStampRecord>): string {
  let low = 0;
  let high = 0;
  for (let i = 0; i < CANONICAL_SLUGS.length; i++) {
    if (!visited[CANONICAL_SLUGS[i]]) continue;
    if (i < 32) {
      low = (low | (1 << i)) >>> 0;
    } else {
      high = (high | (1 << (i - 32))) >>> 0;
    }
  }
  return `${high.toString(16).padStart(8, '0')}${low.toString(16).padStart(8, '0')}`;
}

export function decodeVisitedBitmask(hex: string): string[] {
  if (!/^[0-9a-f]{16}$/i.test(hex)) return [];
  const high = parseInt(hex.slice(0, 8), 16) >>> 0;
  const low = parseInt(hex.slice(8, 16), 16) >>> 0;
  const slugs: string[] = [];
  for (let i = 0; i < CANONICAL_SLUGS.length; i++) {
    const bit = i < 32 ? (low >>> i) & 1 : (high >>> (i - 32)) & 1;
    if (bit === 1) slugs.push(CANONICAL_SLUGS[i]);
  }
  return slugs;
}

function toBase64Url(input: string): string {
  if (typeof btoa === 'function') {
    return btoa(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  return Buffer.from(input, 'utf8').toString('base64url');
}

function fromBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  if (typeof atob === 'function') {
    return atob(padded);
  }
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function getCompletedDivisions(
  visited: Record<string, DistrictStampRecord>
): DivisionMeta[] {
  return PASSPORT_DIVISIONS.filter(
    (div) => div.districts.length > 0 && div.districts.every((d) => Boolean(visited[d.slug]))
  );
}

let noticeCounter = 1;

export const useProgressionStore = create<ProgressionState>((set, get) => {
  const today = getTodayBstDate();
  const initial = createInitialPersisted(today);

  const persistCurrent = () => {
    writeProgressStorage(extractPersisted(get()));
  };

  return {
    ...initial,
    hydrated: false,
    arrivedViaDeepLink: false,
    passportOpen: false,
    passportInitialTab: 'passport',
    celebrationNotice: null,
    oraCelebrateNonce: 0,

    hydrateProgress: (hasDeepLink = false) => {
      const todayBst = getTodayBstDate();
      const stored = readProgressStorage();
      if (stored) {
        const mergedDaily =
          stored.dailyQuests?.date === todayBst
            ? stored.dailyQuests
            : emptyDailyQuests(todayBst);
        const weekKey = getIsoWeekKey(todayBst);
        const streak: StreakState = stored.streak
          ? {
              ...stored.streak,
              freezesLeft:
                stored.streak.lastFreezeWeek !== weekKey
                  ? 2
                  : Math.max(0, Math.min(2, stored.streak.freezesLeft)),
              lastFreezeWeek: weekKey,
            }
          : createInitialPersisted(todayBst).streak;

        const validSteps = Array.isArray(stored.completedStarterSteps)
          ? stored.completedStarterSteps.filter((id): id is StarterStepId =>
              (STARTER_STEPS as readonly string[]).includes(id)
            )
          : [];
        const normalizedStatus: OnboardingStatus =
          stored.onboardingStatus === 'new' ? 'in_progress' : (stored.onboardingStatus ?? 'in_progress');

        set({
          ...createInitialPersisted(todayBst),
          ...stored,
          onboardingStatus: normalizedStatus,
          completedStarterSteps: validSteps,
          dailyQuests: mergedDaily,
          streak,
          hydrated: true,
          arrivedViaDeepLink: hasDeepLink,
        });
        persistCurrent();
        return;
      }

      // First visit under v1 progression: auto-start Ora's interactive tour right away
      set({
        ...createInitialPersisted(todayBst),
        onboardingStatus: 'in_progress',
        hydrated: true,
        arrivedViaDeepLink: hasDeepLink,
      });
    },

    setPassportOpen: (open, tab) => {
      if (open) {
        const state = get();
        const count = Object.keys(state.visitedDistricts).length;
        track('passport_opened', { stampedCount: count });
        if (state.onboardingStatus === 'in_progress') {
          state.completeStarterStep('passport');
        }
      }
      set((s) => ({
        passportOpen: open,
        passportInitialTab: tab ?? s.passportInitialTab,
      }));
    },

    setPassportTab: (tab) => set({ passportInitialTab: tab }),

    dismissCelebration: () => set({ celebrationNotice: null }),

    pickOnboardingGoal: (goal) => {
      track('onboarding_goal_picked', { goal });
      markFirstRunHintDismissed();
      playStepTick(get().soundEnabled);
      triggerHaptic(10);
      set({
        onboardingGoal: goal,
        onboardingStatus: 'in_progress',
        arrivedViaDeepLink: false,
      });
      persistCurrent();
    },

    startGuidedTour: () => {
      markFirstRunHintDismissed();
      playTourStart(get().soundEnabled);
      triggerHaptic(12);
      set((s) => ({
        onboardingStatus: 'in_progress',
        onboardingGoal: s.onboardingGoal ?? 'explore',
        arrivedViaDeepLink: false,
        completedStarterSteps:
          s.onboardingStatus === 'completed' ? [] : s.completedStarterSteps,
        passportOpen: false,
      }));
      persistCurrent();
    },

    skipOnboarding: () => {
      const doneCount = get().completedStarterSteps.length;
      track('onboarding_skipped', { atStep: doneCount });
      markFirstRunHintDismissed();
      set({
        onboardingStatus: 'skipped',
      });
      persistCurrent();
    },

    completeStarterStep: (step) => {
      const state = get();
      if (state.onboardingStatus === 'completed') return;
      if (state.completedStarterSteps.includes(step)) return;

      const nextSteps = [...state.completedStarterSteps, step];
      const allDone = STARTER_STEPS.every((id) => nextSteps.includes(id));

      track('onboarding_step_completed', { step });
      if (allDone) {
        track('onboarding_completed', { steps: nextSteps.length });
        markFirstRunHintDismissed();
      }

      const showFeedback = state.onboardingStatus === 'in_progress';
      if (showFeedback) {
        if (allDone) {
          playMilestoneFanfare(state.soundEnabled);
          triggerHaptic([12, 40, 18]);
        } else {
          playStepTick(state.soundEnabled);
          triggerHaptic(10);
        }
      }

      set((s) => ({
        completedStarterSteps: nextSteps,
        onboardingStatus: allDone ? 'completed' : s.onboardingStatus,
        xp: s.xp + (allDone ? 40 : 15),
        oraCelebrateNonce: showFeedback ? s.oraCelebrateNonce + 1 : s.oraCelebrateNonce,
        celebrationNotice:
          showFeedback && allDone
            ? {
                id: ++noticeCounter,
                kind: 'starter_complete',
                titleEn: 'First Explorer Unlocked!',
                titleBn: 'প্রথম অভিযাত্রী ব্যাজ অর্জিত!',
                subtitleEn: 'Your 64-District Passport is ready.',
                subtitleBn: 'আপনার ৬৪ জেলার পাসপোর্ট এখন প্রস্তুত।',
              }
            : s.celebrationNotice,
      }));
      persistCurrent();
    },

    recordDistrictVisit: (slug, opts) => {
      // STRICT SAFETY GUARDRAIL: never gamify alert/crisis navigation
      if (opts?.source === 'alert' || opts?.isAlertContext) return;
      const normalized = slug.trim().toLowerCase();
      const meta = getDistrictMeta(normalized);
      if (!meta) return;

      const todayBst = getTodayBstDate();
      const state = get();
      const daily =
        state.dailyQuests.date === todayBst
          ? state.dailyQuests
          : emptyDailyQuests(todayBst);
      const nextStreak = advanceStreak(state.streak, todayBst);

      const existing = state.visitedDistricts[normalized];
      const isNewStamp = !existing;
      const lensTag = opts?.lens ?? 'map';
      const nextLenses = existing
        ? existing.lensesUsed.includes(lensTag)
          ? existing.lensesUsed
          : [...existing.lensesUsed, lensTag]
        : [lensTag];

      const nextVisited: Record<string, DistrictStampRecord> = {
        ...state.visitedDistricts,
        [normalized]: {
          firstAt: existing?.firstAt ?? new Date().toISOString(),
          lensesUsed: nextLenses,
        },
      };

      const homeSlug = state.homeDistrictSlug ?? normalized;
      const homeMeta = getDistrictMeta(homeSlug);
      const exploredOutsideHome =
        daily.exploreOutsideHome ||
        Boolean(homeMeta && homeMeta.division !== meta.division);
      const justCompletedExploreQuest = !daily.exploreOutsideHome && exploredOutsideHome;

      // Check if this stamp just completed an entire division
      const prevDivCount = getCompletedDivisions(state.visitedDistricts).length;
      const nextCompletedDivs = getCompletedDivisions(nextVisited);
      const newlyCompletedDivision =
        isNewStamp && nextCompletedDivs.length > prevDivCount
          ? nextCompletedDivs.find((div) =>
              div.districts.some((d) => d.slug === normalized)
            ) ?? null
          : null;

      let notice: CelebrationNotice | null = state.celebrationNotice;
      let celebrateBump = 0;

      if (newlyCompletedDivision) {
        playMilestoneFanfare(state.soundEnabled);
        triggerHaptic([14, 45, 20]);
        celebrateBump = 1;
        notice = {
          id: ++noticeCounter,
          kind: 'division',
          titleEn: `${newlyCompletedDivision.stampEn} Unlocked!`,
          titleBn: `${newlyCompletedDivision.stampBn} স্ট্যাম্প অর্জিত!`,
          subtitleEn: `All ${newlyCompletedDivision.districts.length} districts in ${newlyCompletedDivision.nameEn} Division stamped`,
          subtitleBn: `${newlyCompletedDivision.nameBn} বিভাগের সব জেলা ভ্রমণ সম্পন্ন`,
        };
      } else if (isNewStamp) {
        const total = Object.keys(nextVisited).length;
        track('district_stamped', { total });
        playStampChime(state.soundEnabled);
        triggerHaptic(12);
        celebrateBump = 1;
        notice = {
          id: ++noticeCounter,
          kind: 'stamp',
          titleEn: `${meta.nameEn} Stamped`,
          titleBn: `${meta.nameBn} স্ট্যাম্পড`,
          subtitleEn: `${total}/${TOTAL_DISTRICTS} districts explored`,
          subtitleBn: `${total}/${TOTAL_DISTRICTS}টি জেলা দেখা হয়েছে`,
        };
      }

      if (justCompletedExploreQuest) {
        track('quest_completed', { kind: 'explore_division' });
      }

      set({
        homeDistrictSlug: homeSlug,
        visitedDistricts: nextVisited,
        streak: nextStreak,
        dailyQuests: {
          ...daily,
          exploreOutsideHome: exploredOutsideHome,
        },
        xp:
          state.xp +
          (isNewStamp ? 20 : 0) +
          (newlyCompletedDivision ? 60 : 0) +
          (justCompletedExploreQuest ? 25 : 0),
        oraCelebrateNonce: state.oraCelebrateNonce + celebrateBump,
        celebrationNotice: notice,
      });
      persistCurrent();

      // Credit starter step 1 cleanly
      get().completeStarterStep('district');
    },

    recordWeatherInteraction: () => {
      const todayBst = getTodayBstDate();
      const state = get();
      const daily =
        state.dailyQuests.date === todayBst
          ? state.dailyQuests
          : emptyDailyQuests(todayBst);
      const justCompleted = !daily.weatherForecastChecked;

      if (justCompleted) {
        track('quest_completed', { kind: 'weather_check' });
      }

      set({
        streak: advanceStreak(state.streak, todayBst),
        dailyQuests: {
          ...daily,
          weatherForecastChecked: true,
        },
        xp: state.xp + (justCompleted ? 20 : 0),
      });
      persistCurrent();
      get().completeStarterStep('weather');
    },

    recordSpotDiscovery: () => {
      const todayBst = getTodayBstDate();
      const state = get();
      const daily =
        state.dailyQuests.date === todayBst
          ? state.dailyQuests
          : emptyDailyQuests(todayBst);
      const wasDone = daily.spotsViewed >= 2 || daily.reviewsToday >= 1;
      const nextSpots = daily.spotsViewed + 1;
      const nowDone = nextSpots >= 2 || daily.reviewsToday >= 1;
      const justCompleted = !wasDone && nowDone;

      if (justCompleted) {
        track('quest_completed', { kind: 'spot_discovery' });
        playStepTick(state.soundEnabled);
        triggerHaptic(10);
      }

      set({
        streak: advanceStreak(state.streak, todayBst),
        dailyQuests: {
          ...daily,
          spotsViewed: nextSpots,
        },
        xp: state.xp + (justCompleted ? 25 : 5),
        oraCelebrateNonce: state.oraCelebrateNonce + (justCompleted ? 1 : 0),
        celebrationNotice: justCompleted
          ? {
              id: ++noticeCounter,
              kind: 'quest',
              titleEn: 'Daily Discovery Quest Complete',
              titleBn: 'আজকের অন্বেষণ মিশন সম্পন্ন',
              subtitleEn: 'You explored 2 spots on the map today.',
              subtitleBn: 'আজ মানচিত্রে ২টি স্থান ঘুরে দেখেছেন।',
            }
          : state.celebrationNotice,
      });
      persistCurrent();
    },

    recordFoodReviewSubmitted: () => {
      const todayBst = getTodayBstDate();
      const state = get();
      const daily =
        state.dailyQuests.date === todayBst
          ? state.dailyQuests
          : emptyDailyQuests(todayBst);
      const wasDone = daily.spotsViewed >= 2 || daily.reviewsToday >= 1;
      const justCompleted = !wasDone;

      if (justCompleted) {
        track('quest_completed', { kind: 'spot_discovery' });
      }
      playMilestoneFanfare(state.soundEnabled);
      triggerHaptic([12, 35, 16]);

      set({
        streak: advanceStreak(state.streak, todayBst),
        dailyQuests: {
          ...daily,
          reviewsToday: daily.reviewsToday + 1,
        },
        totalReviewsSubmitted: state.totalReviewsSubmitted + 1,
        xp: state.xp + 35,
        oraCelebrateNonce: state.oraCelebrateNonce + 1,
        celebrationNotice: {
          id: ++noticeCounter,
          kind: 'quest',
          titleEn: 'Food Scout Stamp!',
          titleBn: 'খাদ্য অনুসন্ধানী স্ট্যাম্প!',
          subtitleEn: 'Thanks for helping others discover local food.',
          subtitleBn: 'অন্যদের ভালো খাবার খুঁজতে সাহায্য করার জন্য ধন্যবাদ।',
        },
      });
      persistCurrent();
    },

    recordLivePulseAnswer: (correct) => {
      const todayBst = getTodayBstDate();
      const state = get();
      const daily =
        state.dailyQuests.date === todayBst
          ? state.dailyQuests
          : emptyDailyQuests(todayBst);
      if (daily.livePulseAnswered) return;

      track('quest_completed', { kind: 'live_pulse' });
      if (correct) {
        playStampChime(state.soundEnabled);
        triggerHaptic(12);
      }

      set({
        streak: advanceStreak(state.streak, todayBst),
        dailyQuests: {
          ...daily,
          livePulseAnswered: true,
          livePulseCorrect: correct,
        },
        livePulseCorrectTotal: state.livePulseCorrectTotal + (correct ? 1 : 0),
        xp: state.xp + (correct ? 30 : 10),
        oraCelebrateNonce: state.oraCelebrateNonce + (correct ? 1 : 0),
      });
      persistCurrent();
    },

    setSoundEnabled: (soundEnabled) => {
      set({ soundEnabled });
      persistCurrent();
      if (soundEnabled) playStepTick(true);
    },

    setShowExploredLayer: (showExploredLayer) => {
      set({ showExploredLayer });
      persistCurrent();
    },

    exportPassportCode: () => {
      const s = get();
      const payload = {
        v: 1,
        m: encodeVisitedBitmask(s.visitedDistricts),
        h: s.homeDistrictSlug,
        st: s.streak.current,
        sl: s.streak.longest,
        sd: s.streak.lastActiveBstDate,
        xp: s.xp,
        rv: s.totalReviewsSubmitted,
        lp: s.livePulseCorrectTotal,
        ob: s.onboardingStatus,
      };
      return `${TRANSFER_CODE_PREFIX}${toBase64Url(JSON.stringify(payload))}`;
    },

    importPassportCode: (rawCode) => {
      const trimmed = rawCode.trim();
      if (!trimmed.startsWith(TRANSFER_CODE_PREFIX)) {
        return { ok: false, error: 'invalid_prefix' };
      }
      try {
        const encoded = trimmed.slice(TRANSFER_CODE_PREFIX.length);
        const parsed = JSON.parse(fromBase64Url(encoded)) as {
          v?: number;
          m?: string;
          h?: string | null;
          st?: number;
          sl?: number;
          sd?: string | null;
          xp?: number;
          rv?: number;
          lp?: number;
          ob?: OnboardingStatus;
        };
        if (!parsed || parsed.v !== 1 || typeof parsed.m !== 'string') {
          return { ok: false, error: 'invalid_payload' };
        }
        const slugs = decodeVisitedBitmask(parsed.m);
        if (slugs.length === 0 && parsed.m !== '0000000000000000') {
          return { ok: false, error: 'invalid_mask' };
        }
        const nowIso = new Date().toISOString();
        const current = get();
        const mergedVisited: Record<string, DistrictStampRecord> = {
          ...current.visitedDistricts,
        };
        for (const slug of slugs) {
          if (!mergedVisited[slug]) {
            mergedVisited[slug] = { firstAt: nowIso, lensesUsed: ['map'] };
          }
        }
        const validHome =
          parsed.h && getDistrictMeta(parsed.h)
            ? parsed.h.toLowerCase()
            : current.homeDistrictSlug;
        const safeCurrentStreak =
          typeof parsed.st === 'number' && Number.isFinite(parsed.st) && parsed.st >= 0
            ? Math.min(3650, Math.floor(parsed.st))
            : current.streak.current;
        const safeLongestStreak =
          typeof parsed.sl === 'number' && Number.isFinite(parsed.sl) && parsed.sl >= 0
            ? Math.min(3650, Math.floor(parsed.sl))
            : current.streak.longest;
        const safeXp =
          typeof parsed.xp === 'number' && Number.isFinite(parsed.xp) && parsed.xp >= 0
            ? Math.min(1_000_000, Math.floor(parsed.xp))
            : current.xp;

        set({
          visitedDistricts: mergedVisited,
          homeDistrictSlug: validHome,
          streak: {
            ...current.streak,
            current: Math.max(current.streak.current, safeCurrentStreak),
            longest: Math.max(current.streak.longest, safeLongestStreak),
            lastActiveBstDate:
              typeof parsed.sd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.sd)
                ? parsed.sd
                : current.streak.lastActiveBstDate,
          },
          xp: Math.max(current.xp, safeXp),
          totalReviewsSubmitted: Math.max(
            current.totalReviewsSubmitted,
            typeof parsed.rv === 'number' && parsed.rv >= 0 ? Math.floor(parsed.rv) : 0
          ),
          livePulseCorrectTotal: Math.max(
            current.livePulseCorrectTotal,
            typeof parsed.lp === 'number' && parsed.lp >= 0 ? Math.floor(parsed.lp) : 0
          ),
          onboardingStatus:
            parsed.ob === 'completed' || current.onboardingStatus === 'completed'
              ? 'completed'
              : current.onboardingStatus,
        });
        persistCurrent();
        return { ok: true };
      } catch {
        return { ok: false, error: 'decode_failed' };
      }
    },
  };
});
