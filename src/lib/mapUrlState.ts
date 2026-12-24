import {
  FOOD_CATEGORIES,
  type FoodCategory,
  type FoodPinSort,
} from '@/features/food';
import {
  TRAVEL_CATEGORIES,
  TRAVEL_SEASONS,
  type TravelCategory,
  type TravelPinSort,
  type TravelSeason,
} from '@/features/travel';
import {
  formatBstMinute,
  isValidBstDate,
  parseBstTimeParam,
} from '@/features/news';
import {
  FOOD_GROUPS,
  FOOD_GROUP_BY_ID,
  groupsToCategories,
  isGroupSelected,
  type FoodGroupId,
} from '@/lib/foodGroups';
import { type DataSourceStatus } from '@/config/dataStatus';
import { districtPcodeToSlug, districtSlugToPcode } from '@/lib/districtPcodes';
import { isFoodPinSort } from '@/lib/foodFormat';
import { isValidAdm2Pcode } from '@/lib/foodGeo';
import { isTravelPinSort } from '@/lib/travelMeta';
import {
  formatWeatherHourParam,
  parseWeatherHourParam,
  parseWeatherMetricParam,
  type WeatherUiMetric,
} from '@/lib/weatherUi';
import {
  sectionForLens,
  type MapLens,
  type MapPanelState,
  type MapSelection,
} from '@/store/useMapStore';

export interface UrlCameraState {
  /** Center as `[lng, lat]` (MapLibre convention). */
  center: [number, number];
  zoom: number | null;
}

export interface ParsedV2UrlState {
  lens: MapLens;
  alertsOn: boolean | null;
  weatherOn: boolean | null;
  weatherMetric: WeatherUiMetric;
  weatherHour: number | null;
  selection: MapSelection;
  panelOpen: boolean;
  panelSection: MapPanelState['section'];
  selectedDistrictCode: string | null;
  selectedDistrictPcode: string | null;
  selectedFoodPinId: string | null;
  selectedTravelPinId: string | null;
  selectedNewsPinId: string | null;
  selectedAlertId: string | null;
  newsDate: string | null;
  newsScrubberMinute: number | null;
  developingEventId: string | null;
  developingEventDate: string | null;
  foodCategories: FoodCategory[];
  foodHasVideoOnly: boolean;
  foodDistrictPcode: string | null;
  foodSort: FoodPinSort;
  travelCategories: TravelCategory[];
  travelSeasons: TravelSeason[];
  travelHasVideoOnly: boolean;
  travelShowNewsAlerts: boolean;
  travelDistrictPcode: string | null;
  travelSort: TravelPinSort;
  camera: UrlCameraState | null;
}

export interface SerializableV2UrlState {
  lens: MapLens;
  selection: MapSelection;
  panel: Pick<MapPanelState, 'open' | 'section'>;
  selectedDistrictCode: string | null;
  foodCategories: FoodCategory[];
  foodHasVideoOnly: boolean;
  foodDistrictPcode: string | null;
  foodSort?: FoodPinSort;
  travelCategories?: TravelCategory[];
  travelSeasons?: TravelSeason[];
  travelHasVideoOnly?: boolean;
  travelShowNewsAlerts?: boolean;
  travelDistrictPcode?: string | null;
  travelSort?: TravelPinSort;
  alertsOn?: boolean;
  weatherOn?: boolean;
  weatherMetric?: WeatherUiMetric;
  weatherHour?: number | null;
  selectedNewsPinId?: string | null;
  selectedAlertId?: string | null;
  newsDate?: string | null;
  newsScrubberMinute?: number | null;
  developingEventId?: string | null;
  developingEventDate?: string | null;
}

const VALID_LENSES = new Set<MapLens>(['map', 'food', 'news', 'travel']);
const VALID_SECTIONS = new Set<MapPanelState['section']>([
  'overview',
  'weather',
  'alerts',
  'news',
  'food',
  'travel',
]);
const VALID_CATEGORIES = new Set<string>(FOOD_CATEGORIES);
const VALID_TRAVEL_CATEGORIES = new Set<string>(TRAVEL_CATEGORIES);
const VALID_TRAVEL_SEASONS = new Set<string>(TRAVEL_SEASONS);

const MANAGED_URL_KEYS = [
  'lens',
  'd',
  'place',
  'tplace',
  'story',
  'alert',
  's',
  'g',
  'c',
  'v',
  'fd',
  'tc',
  'ts',
  'tv',
  'td',
  'ta',
  'tsort',
  'll',
  'z',
  'date',
  'time',
  'event',
  'eday',
  'metric',
  'hour',
  // Legacy keys stripped on v2 serialization
  'overlay',
  'pin',
  'district',
  'view',
  'sort',
] as const;

function parseDistrictSlugOrPcode(raw: string | null): {
  slug: string | null;
  pcode: string | null;
} {
  if (!raw) return { slug: null, pcode: null };
  const trimmed = raw.trim();
  if (!trimmed) return { slug: null, pcode: null };

  const upper = trimmed.toUpperCase();
  if (isValidAdm2Pcode(upper)) {
    const slug = districtPcodeToSlug(upper);
    return slug ? { slug, pcode: upper } : { slug: null, pcode: null };
  }

  const lower = trimmed.toLowerCase();
  const pcode = districtSlugToPcode(lower);
  return pcode ? { slug: lower, pcode } : { slug: null, pcode: null };
}

function parseCameraParams(
  llParam: string | null,
  zParam: string | null
): UrlCameraState | null {
  if (!llParam) return null;
  const parts = llParam.split(',');
  if (parts.length !== 2) return null;
  const lat = Number(parts[0].trim());
  const lng = Number(parts[1].trim());
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

  let zoom: number | null = null;
  if (zParam !== null && zParam.trim() !== '') {
    const parsedZoom = Number(zParam.trim());
    if (Number.isFinite(parsedZoom) && parsedZoom >= 1 && parsedZoom <= 22) {
      zoom = parsedZoom;
    }
  }
  return { center: [lng, lat], zoom };
}

/**
 * Encodes selected backend food categories into minimal canonical `g` (whole groups)
 * and `c` (partial extra categories) parameters.
 */
export function encodeFoodFiltersForUrl(selectedCategories: readonly FoodCategory[]): {
  g: FoodGroupId[];
  c: FoodCategory[];
} {
  if (selectedCategories.length === 0) {
    return { g: [], c: [] };
  }

  const selectedSet = new Set<FoodCategory>(selectedCategories);
  const wholeGroups: FoodGroupId[] = [];
  const coveredByGroups = new Set<FoodCategory>();

  for (const group of FOOD_GROUPS) {
    if (isGroupSelected(group.id, selectedCategories)) {
      wholeGroups.push(group.id);
      for (const cat of group.categories) {
        coveredByGroups.add(cat);
      }
    }
  }

  const extraCategories = FOOD_CATEGORIES.filter(
    (cat) => selectedSet.has(cat) && !coveredByGroups.has(cat)
  );

  return { g: wholeGroups, c: extraCategories };
}

/**
 * Parses Map UI v2 query parameters (plus legacy deep-link fallbacks when canonical
 * params are absent). Invalid values are ignored silently; `theme`/`lang` are never read.
 */
export function parseV2UrlState(
  search: string,
  options?: { alertsStatus?: DataSourceStatus }
): ParsedV2UrlState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const alertsHidden = options?.alertsStatus === 'hidden';

  const rawLens = params.get('lens')?.trim().toLowerCase() ?? null;
  const legacyOverlay = params.get('overlay')?.trim().toLowerCase() ?? null;
  const legacyView = params.get('view')?.trim().toLowerCase() ?? null;

  let lens: MapLens = 'map';
  if (rawLens && VALID_LENSES.has(rawLens as MapLens)) {
    lens = rawLens as MapLens;
  } else if (!rawLens && legacyOverlay && VALID_LENSES.has(legacyOverlay as MapLens)) {
    lens = legacyOverlay as MapLens;
  }

  let alertsOn: boolean | null = alertsHidden
    ? false
    : legacyOverlay === 'alerts' || legacyView === 'priority'
      ? true
      : null;
  let weatherOn: boolean | null = legacyOverlay === 'weather' ? true : null;
  if (!alertsHidden && (legacyOverlay === 'alerts' || legacyView === 'priority')) {
    weatherOn = false;
  }
  const weatherMetric = parseWeatherMetricParam(params.get('metric'));
  const weatherHour = parseWeatherHourParam(params.get('hour'));

  const rawDate = params.get('date')?.trim() ?? null;
  const newsDate = isValidBstDate(rawDate) ? rawDate : null;
  const newsScrubberMinute = parseBstTimeParam(params.get('time'));

  const rawEvent = params.get('event')?.trim() || null;
  const rawEday = params.get('eday')?.trim() ?? null;
  const developingEventId = rawEvent;
  const developingEventDate = developingEventId
    ? isValidBstDate(rawEday)
      ? rawEday
      : newsDate
    : null;

  // Selection parsing
  const rawPlace = params.get('place')?.trim() || null;
  const rawTplace = params.get('tplace')?.trim() || null;
  const rawStory = params.get('story')?.trim() || null;
  const rawAlert = params.get('alert')?.trim() || null;
  const rawPin = params.get('pin')?.trim() || null;
  const dInfo = parseDistrictSlugOrPcode(params.get('d'));
  const legacyDistrictInfo = parseDistrictSlugOrPcode(params.get('district'));

  const rawSection = params.get('s')?.trim().toLowerCase() ?? null;
  const explicitSection =
    rawSection && VALID_SECTIONS.has(rawSection as MapPanelState['section'])
      ? (rawSection as MapPanelState['section'])
      : null;

  const isTravelPinContext = legacyOverlay === 'travel' || rawLens === 'travel';
  const travelPlaceId = rawTplace || (isTravelPinContext ? rawPin : null);
  const placeId =
    rawPlace ||
    (legacyOverlay !== 'news' &&
    legacyOverlay !== 'alerts' &&
    legacyOverlay !== 'weather' &&
    !isTravelPinContext
      ? rawPin
      : null);
  const storyId = rawStory || (legacyOverlay === 'news' ? rawPin : null);
  const alertId = alertsHidden
    ? null
    : rawAlert || (legacyOverlay === 'alerts' ? rawPin : null);
  if (developingEventId) {
    lens = 'news';
    weatherOn = false;
  } else if (travelPlaceId) {
    lens = 'travel';
    weatherOn = false;
  } else if (placeId) {
    lens = 'food';
    weatherOn = false;
  } else if (storyId) {
    if (lens !== 'travel') lens = 'news';
    weatherOn = false;
  }
  if (alertId && !developingEventId && !alertsHidden) {
    alertsOn = true;
    weatherOn = false;
  }

  // Food filters parsing
  const parsedGroups: FoodGroupId[] = [];
  const rawG = params.get('g');
  if (rawG) {
    for (const token of rawG.split(',')) {
      const id = token.trim() as FoodGroupId;
      if (id in FOOD_GROUP_BY_ID && !parsedGroups.includes(id)) {
        parsedGroups.push(id);
      }
    }
  }
  const categorySet = new Set<FoodCategory>(groupsToCategories(parsedGroups));
  const rawC = params.get('c');
  if (rawC) {
    for (const token of rawC.split(',')) {
      const cat = token.trim() as FoodCategory;
      if (VALID_CATEGORIES.has(cat)) {
        categorySet.add(cat);
      }
    }
  }
  const foodCategories = FOOD_CATEGORIES.filter((cat) => categorySet.has(cat));
  const rawVideo = params.get('v')?.trim().toLowerCase();
  const foodHasVideoOnly = rawVideo === '1' || rawVideo === 'true';

  const fdInfo = parseDistrictSlugOrPcode(params.get('fd'));
  let foodDistrictPcode = fdInfo.pcode;
  if (!foodDistrictPcode && legacyOverlay === 'food' && legacyDistrictInfo.pcode) {
    foodDistrictPcode = legacyDistrictInfo.pcode;
  }

  const rawSort = params.get('sort')?.trim() ?? null;
  const foodSort: FoodPinSort = rawSort && isFoodPinSort(rawSort) ? rawSort : 'default';

  // Travel filters parsing
  const travelCategorySet = new Set<TravelCategory>();
  const rawTc = params.get('tc');
  if (rawTc) {
    for (const token of rawTc.split(',')) {
      const cat = token.trim() as TravelCategory;
      if (VALID_TRAVEL_CATEGORIES.has(cat)) {
        travelCategorySet.add(cat);
      }
    }
  }
  const travelCategories = TRAVEL_CATEGORIES.filter((cat) => travelCategorySet.has(cat));

  const travelSeasonSet = new Set<TravelSeason>();
  const rawTs = params.get('ts');
  if (rawTs) {
    for (const token of rawTs.split(',')) {
      const season = token.trim() as TravelSeason;
      if (VALID_TRAVEL_SEASONS.has(season)) {
        travelSeasonSet.add(season);
      }
    }
  }
  const travelSeasons = TRAVEL_SEASONS.filter((s) => travelSeasonSet.has(s));

  const rawTravelVideo = params.get('tv')?.trim().toLowerCase();
  const travelHasVideoOnly = rawTravelVideo === '1' || rawTravelVideo === 'true';

  const rawTravelAlerts = params.get('ta')?.trim().toLowerCase();
  const travelShowNewsAlerts = !(rawTravelAlerts === '0' || rawTravelAlerts === 'false');

  const tdInfo = parseDistrictSlugOrPcode(params.get('td'));
  let travelDistrictPcode = tdInfo.pcode;
  if (!travelDistrictPcode && legacyOverlay === 'travel' && legacyDistrictInfo.pcode) {
    travelDistrictPcode = legacyDistrictInfo.pcode;
  }

  const rawTravelSort = params.get('tsort')?.trim() ?? null;
  const travelSort: TravelPinSort =
    rawTravelSort && isTravelPinSort(rawTravelSort) ? rawTravelSort : 'default';

  // Resolve active selection + panel state
  let selection: MapSelection = null;
  let panelOpen = false;
  let panelSection: MapPanelState['section'] = sectionForLens(lens);
  let selectedDistrictCode: string | null = null;
  let selectedDistrictPcode: string | null = null;
  let selectedFoodPinId: string | null = null;
  let selectedTravelPinId: string | null = null;
  let selectedNewsPinId: string | null = null;
  let selectedAlertId: string | null = null;

  if (developingEventId) {
    panelOpen = false;
    panelSection = 'news';
  } else if (travelPlaceId) {
    selection = { kind: 'travel_place', id: travelPlaceId };
    panelOpen = true;
    panelSection = 'travel';
    selectedTravelPinId = travelPlaceId;
  } else if (placeId) {
    selection = { kind: 'place', id: placeId };
    panelOpen = true;
    panelSection = 'food';
    selectedFoodPinId = placeId;
  } else if (alertId && !alertsHidden) {
    panelOpen = false;
    panelSection = 'alerts';
    selectedAlertId = alertId;
  } else if (storyId) {
    selection = { kind: 'story', id: storyId };
    panelOpen = true;
    panelSection = 'news';
    selectedNewsPinId = storyId;
    const newsDistrict = dInfo.slug
      ? dInfo
      : legacyOverlay === 'news' && legacyDistrictInfo.slug
        ? legacyDistrictInfo
        : null;
    if (newsDistrict) {
      selectedDistrictCode = newsDistrict.slug;
      selectedDistrictPcode = newsDistrict.pcode;
    }
  } else if (dInfo.slug) {
    selection = { kind: 'district', slug: dInfo.slug };
    panelOpen = true;
    panelSection =
      explicitSection ??
      (!alertsHidden && (legacyView === 'priority' || legacyOverlay === 'alerts')
        ? 'alerts'
        : legacyOverlay === 'weather'
          ? 'weather'
          : sectionForLens(lens));
    selectedDistrictCode = dInfo.slug;
    selectedDistrictPcode = dInfo.pcode;
  } else if (
    legacyDistrictInfo.slug &&
    legacyOverlay !== 'food' &&
    legacyOverlay !== 'travel'
  ) {
    selection = { kind: 'district', slug: legacyDistrictInfo.slug };
    panelOpen = true;
    panelSection =
      explicitSection ??
      (!alertsHidden && (legacyOverlay === 'alerts' || legacyView === 'priority')
        ? 'alerts'
        : legacyOverlay === 'news'
          ? 'news'
          : legacyOverlay === 'weather'
            ? 'weather'
            : // Legacy bare `?district=` links opened Alerts. An explicit non-map `lens=`
              // (e.g. `?lens=food&district=dhaka`) must settle on that lens's own tab.
              lens !== 'map' || alertsHidden
              ? sectionForLens(lens)
              : 'alerts');
    selectedDistrictCode = legacyDistrictInfo.slug;
    selectedDistrictPcode = legacyDistrictInfo.pcode;
  } else if (foodDistrictPcode && !fdInfo.pcode && legacyOverlay === 'food') {
    const slug = districtPcodeToSlug(foodDistrictPcode);
    if (slug) {
      selectedDistrictCode = slug;
      selectedDistrictPcode = foodDistrictPcode;
    }
  } else if (travelDistrictPcode && !tdInfo.pcode && legacyOverlay === 'travel') {
    const slug = districtPcodeToSlug(travelDistrictPcode);
    if (slug) {
      selectedDistrictCode = slug;
      selectedDistrictPcode = travelDistrictPcode;
    }
  }

  const camera = parseCameraParams(params.get('ll'), params.get('z'));

  return {
    lens,
    alertsOn,
    weatherOn,
    weatherMetric,
    weatherHour,
    selection,
    panelOpen,
    panelSection,
    selectedDistrictCode,
    selectedDistrictPcode,
    selectedFoodPinId,
    selectedTravelPinId,
    selectedNewsPinId,
    selectedAlertId,
    newsDate,
    newsScrubberMinute,
    developingEventId,
    developingEventDate,
    foodCategories,
    foodHasVideoOnly,
    foodDistrictPcode,
    foodSort,
    travelCategories,
    travelSeasons,
    travelHasVideoOnly,
    travelShowNewsAlerts,
    travelDistrictPcode,
    travelSort,
    camera,
  };
}

/**
 * Serializes Map UI v2 state into query parameters while preserving unrelated params
 * (such as `alertsStatus`) and never writing `theme` or `language`.
 */
export function serializeV2UrlSearch(
  state: SerializableV2UrlState,
  existingSearch: string,
  camera?: { lng: number; lat: number; zoom: number } | null
): string {
  const params = new URLSearchParams(
    existingSearch.startsWith('?') ? existingSearch.slice(1) : existingSearch
  );

  for (const key of MANAGED_URL_KEYS) {
    params.delete(key);
  }

  if (state.lens !== 'map') {
    params.set('lens', state.lens);
  }

  const activeNewsPinId =
    state.selectedNewsPinId ??
    (state.panel.open && state.selection?.kind === 'story' ? state.selection.id : null);

  const isWeatherMode =
    Boolean(state.weatherOn) &&
    state.lens === 'map' &&
    !state.developingEventId &&
    !state.selectedAlertId &&
    !activeNewsPinId &&
    state.selection?.kind !== 'place' &&
    state.selection?.kind !== 'travel_place';

  if (state.developingEventId) {
    params.set('lens', 'news');
    params.set('event', state.developingEventId);
    if (state.developingEventDate && isValidBstDate(state.developingEventDate)) {
      params.set('eday', state.developingEventDate);
    }
  } else if (state.selectedAlertId) {
    params.set('alert', state.selectedAlertId);
  } else if (activeNewsPinId) {
    params.set('lens', state.lens === 'travel' ? 'travel' : 'news');
    params.set('story', activeNewsPinId);
    if (state.selectedDistrictCode) {
      params.set('d', state.selectedDistrictCode);
    }
  } else if (isWeatherMode) {
    params.set('overlay', 'weather');
    params.set('metric', state.weatherMetric ?? 'rain');
    if (state.panel.open && state.selection?.kind === 'district') {
      const pcode = districtSlugToPcode(state.selection.slug);
      if (pcode && state.panel.section === 'weather') {
        params.set('district', pcode);
      } else {
        params.set('d', state.selection.slug);
        if (state.panel.section !== 'weather') {
          params.set('s', state.panel.section);
        }
      }
    }
    if (
      state.weatherHour !== null &&
      state.weatherHour !== undefined &&
      Number.isInteger(state.weatherHour) &&
      state.weatherHour >= 0 &&
      state.weatherHour <= 23
    ) {
      params.set('hour', formatWeatherHourParam(state.weatherHour));
    }
  } else if (state.panel.open && state.selection) {
    if (state.selection.kind === 'district') {
      if (state.alertsOn && state.lens === 'map') {
        params.set('overlay', 'alerts');
      }
      params.set('d', state.selection.slug);
      if (state.panel.section !== sectionForLens(state.lens)) {
        params.set('s', state.panel.section);
      }
    } else if (state.selection.kind === 'place') {
      params.set('lens', 'food');
      params.set('place', state.selection.id);
    } else if (state.selection.kind === 'travel_place') {
      params.set('lens', 'travel');
      params.set('tplace', state.selection.id);
    }
  } else if (state.alertsOn && state.lens === 'map') {
    params.set('overlay', 'alerts');
  }

  if ((state.lens === 'news' || activeNewsPinId) && !state.developingEventId) {
    if (state.newsDate && isValidBstDate(state.newsDate)) {
      params.set('date', state.newsDate);
    }
    if (
      state.newsScrubberMinute !== null &&
      state.newsScrubberMinute !== undefined &&
      Number.isFinite(state.newsScrubberMinute)
    ) {
      params.set('time', formatBstMinute(state.newsScrubberMinute));
    }
  }

  const foodSort = state.foodSort ?? 'default';
  const hasFoodFilters =
    state.foodCategories.length > 0 ||
    state.foodHasVideoOnly ||
    state.foodDistrictPcode !== null ||
    foodSort !== 'default';

  if (state.lens === 'food' || hasFoodFilters) {
    const { g, c } = encodeFoodFiltersForUrl(state.foodCategories);
    if (g.length > 0) params.set('g', g.join(','));
    if (c.length > 0) params.set('c', c.join(','));
    if (state.foodHasVideoOnly) params.set('v', '1');
    if (state.foodDistrictPcode) {
      const fdSlug = districtPcodeToSlug(state.foodDistrictPcode);
      if (fdSlug) params.set('fd', fdSlug);
    }
    if (foodSort !== 'default') params.set('sort', foodSort);
  }

  const travelCategories = state.travelCategories ?? [];
  const travelSeasons = state.travelSeasons ?? [];
  const travelHasVideoOnly = Boolean(state.travelHasVideoOnly);
  const travelShowNewsAlerts = state.travelShowNewsAlerts ?? true;
  const travelDistrictPcode = state.travelDistrictPcode ?? null;
  const travelSort = state.travelSort ?? 'default';

  const hasTravelFilters =
    travelCategories.length > 0 ||
    travelSeasons.length > 0 ||
    travelHasVideoOnly ||
    !travelShowNewsAlerts ||
    travelDistrictPcode !== null ||
    travelSort !== 'default';

  if (state.lens === 'travel' || hasTravelFilters) {
    if (travelCategories.length > 0) params.set('tc', travelCategories.join(','));
    if (travelSeasons.length > 0) params.set('ts', travelSeasons.join(','));
    if (travelHasVideoOnly) params.set('tv', '1');
    if (!travelShowNewsAlerts) params.set('ta', '0');
    if (travelDistrictPcode) {
      const tdSlug = districtPcodeToSlug(travelDistrictPcode);
      if (tdSlug) params.set('td', tdSlug);
    }
    if (travelSort !== 'default') params.set('tsort', travelSort);
  }

  if (
    camera &&
    Number.isFinite(camera.lat) &&
    Number.isFinite(camera.lng) &&
    Number.isFinite(camera.zoom)
  ) {
    params.set('ll', `${camera.lat.toFixed(4)},${camera.lng.toFixed(4)}`);
    params.set('z', camera.zoom.toFixed(2));
  }

  const str = params.toString();
  return str ? `?${str}` : '';
}

/** Canonical shareable URL for a Food place (`/?lens=food&place=...`). */
export function buildV2PlaceShareUrl(options: {
  placeId: string;
  origin: string;
  currentSearch?: string;
}): string {
  const out = new URLSearchParams();
  out.set('lens', 'food');
  out.set('place', options.placeId);
  return `${options.origin}/?${out.toString()}`;
}

/** Contract §3 News Portal -> Map deep link (`/?overlay=news&date=...&time=...&district=...&pin=...`). */
export function buildNewsOverlayDeepLink(options?: {
  pinId?: string | null;
  date?: string | null;
  timeMinute?: number | null;
  districtPcode?: string | null;
  origin?: string;
}): string {
  const out = new URLSearchParams({ overlay: 'news' });
  if (options?.date && isValidBstDate(options.date)) {
    out.set('date', options.date);
  }
  if (
    options?.timeMinute !== null &&
    options?.timeMinute !== undefined &&
    Number.isFinite(options.timeMinute)
  ) {
    out.set('time', formatBstMinute(options.timeMinute));
  }
  if (options?.districtPcode) {
    const info = parseDistrictSlugOrPcode(options.districtPcode);
    if (info.pcode) {
      out.set('district', info.pcode);
    }
  }
  if (options?.pinId) {
    out.set('pin', options.pinId);
  }
  const prefix = options?.origin ? options.origin.replace(/\/+$/, '') : '';
  return `${prefix}/?${out.toString()}`;
}

/** Contract §3 News Portal Alerts -> Map deep link (`/?overlay=alerts` or `/?overlay=alerts&district=...`). */
export function buildAlertsOverlayDeepLink(options?: {
  districtPcode?: string | null;
  origin?: string;
}): string {
  const out = new URLSearchParams({ overlay: 'alerts' });
  if (options?.districtPcode) {
    const info = parseDistrictSlugOrPcode(options.districtPcode);
    if (info.pcode) {
      out.set('district', info.pcode);
    }
  }
  const prefix = options?.origin ? options.origin.replace(/\/+$/, '') : '';
  return `${prefix}/?${out.toString()}`;
}

/** Phase 3 Weather overlay deep link (`/?overlay=weather&metric=rain|temp&district=<ADM2_PCODE>&hour=<HH>`). */
export function buildWeatherOverlayDeepLink(options?: {
  metric?: WeatherUiMetric;
  districtPcode?: string | null;
  hour?: number | null;
  origin?: string;
}): string {
  const out = new URLSearchParams({
    overlay: 'weather',
    metric: options?.metric ?? 'rain',
  });
  if (options?.districtPcode) {
    const info = parseDistrictSlugOrPcode(options.districtPcode);
    if (info.pcode) {
      out.set('district', info.pcode);
    }
  }
  if (
    options?.hour !== null &&
    options?.hour !== undefined &&
    Number.isInteger(options.hour) &&
    options.hour >= 0 &&
    options.hour <= 23
  ) {
    out.set('hour', formatWeatherHourParam(options.hour));
  }
  const prefix = options?.origin ? options.origin.replace(/\/+$/, '') : '';
  return `${prefix}/?${out.toString()}`;
}
