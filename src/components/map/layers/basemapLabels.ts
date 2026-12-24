import { DISTRICT_CODES } from '@/lib/geo/districtCodes';
import type { Language, Theme } from '@/types';
import { BANGLADESH_COARSE } from './bangladeshOutline';

/**
 * Language of the basemap's own names (CARTO, Protomaps schema). Its tiles carry `name`, in the
 * local script, and `name:en`; there is no `name:bn` today. So `name` is the Bangla one inside
 * Bangladesh, and the few neighbours we name are listed by hand.
 */

export const insideBangladesh = [
  'within',
  { type: 'Polygon', coordinates: [BANGLADESH_COARSE] },
];

/** Bangla names of the countries, states, cities and sea that show around Bangladesh. */
const NEIGHBOUR_NAMES_BN: Record<string, string> = {
  India: 'ভারত',
  Myanmar: 'মিয়ানমার',
  China: 'চীন',
  Nepal: 'নেপাল',
  Bhutan: 'ভুটান',
  Laos: 'লাওস',
  Thailand: 'থাইল্যান্ড',
  'Bay of Bengal': 'বঙ্গোপসাগর',
  'West Bengal': 'পশ্চিমবঙ্গ',
  Assam: 'আসাম',
  Meghalaya: 'মেঘালয়',
  Tripura: 'ত্রিপুরা',
  Mizoram: 'মিজোরাম',
  Manipur: 'মণিপুর',
  Nagaland: 'নাগাল্যান্ড',
  'Arunachal Pradesh': 'অরুণাচল প্রদেশ',
  Sikkim: 'সিকিম',
  Bihar: 'বিহার',
  Jharkhand: 'ঝাড়খণ্ড',
  Odisha: 'ওড়িশা',
  Kolkata: 'কলকাতা',
  Haldia: 'হলদিয়া',
  Asansol: 'আসানসোল',
  Krishnanagar: 'কৃষ্ণনগর',
  Malda: 'মালদা',
  Siliguri: 'শিলিগুড়ি',
  Patna: 'পাটনা',
  Bhagalpur: 'ভাগলপুর',
  Ranchi: 'রাঁচি',
  Cuttack: 'কটক',
  Bhubaneswar: 'ভুবনেশ্বর',
  Kathmandu: 'কাঠমান্ডু',
  Thimphu: 'থিম্পু',
  Gangtok: 'গ্যাংটক',
  Guwahati: 'গুয়াহাটি',
  Shillong: 'শিলং',
  Itanagar: 'ইটানগর',
  Dibrugarh: 'ডিব্রুগড়',
  Kohima: 'কোহিমা',
  Imphal: 'ইম্ফল',
  Silchar: 'শিলচর',
  Agartala: 'আগরতলা',
  Aizawl: 'আইজল',
  Mandalay: 'মান্দালয়',
  Naypyidaw: 'নেপিডো',
  Sittwe: 'সিত্তে',
  Yangon: 'ইয়াঙ্গুন',
  Lhasa: 'লাসা',
  Jamshedpur: 'জামশেদপুর',
  Dhanbad: 'ধানবাদ',
  Muzaffarpur: 'মুজাফফরপুর',
  Purnia: 'পূর্ণিয়া',
  Biratnagar: 'বিরাটনগর',
  Alipurduar: 'আলিপুরদুয়ার',
  Bardhaman: 'বর্ধমান',
  Medinipur: 'মেদিনীপুর',
  Bhatpara: 'ভাটপাড়া',
  Kanchrapara: 'কাঁচরাপাড়া',
  'Hugli-Chuchura': 'হুগলি-চুঁচুড়া',
  Barasat: 'বারাসাত',
  Habra: 'হাবড়া',
  Bangaon: 'বনগাঁ',
  Basirhat: 'বসিরহাট',
  Ranaghat: 'রানাঘাট',
  Chakdaha: 'চাকদহ',
  Shantipur: 'শান্তিপুর',
  Tehatta: 'তেহট্ট',
  Udaipur: 'উদয়পুর',
  Belonia: 'বিলোনিয়া',
  Ambassa: 'আমবাসা',
  Amarpur: 'অমরপুর',
  Kamalpur: 'কমলপুর',
  Melaghar: 'মেলাঘর',
  Jorhat: 'জোরহাট',
  Monywa: 'মনিওয়া',
  Shwebo: 'শোয়েবো',
};

/** District names as the tiles may spell them, including the older romanisations. */
const DISTRICT_NAMES_EN = [
  ...DISTRICT_CODES.map((d) => d.nameEn),
  'Chittagong',
  'Comilla',
  'Barisal',
  'Jessore',
  'Bogra',
];
const DISTRICT_NAMES_BN = DISTRICT_CODES.map((d) => d.nameBn);

/** Our district names (`civic-labels`, from zoom 7.4) take over from the basemap's here. */
const DISTRICT_LABEL_ZOOM = 7;

const nameEn = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ''];

const notADistrictName = [
  'case',
  insideBangladesh,
  [
    'any',
    ['<', ['zoom'], DISTRICT_LABEL_ZOOM],
    [
      '!',
      [
        'any',
        ['in', nameEn, ['literal', DISTRICT_NAMES_EN]],
        ['in', ['coalesce', ['get', 'name'], ''], ['literal', DISTRICT_NAMES_BN]],
      ],
    ],
  ],
  true,
];

const tagged = [['get', 'name:bn'], ['get', 'name_bn']];
// Some places across the frontier carry only a Latin `name`
const neighbour = [
  'match',
  ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name'], ''],
  ...Object.entries(NEIGHBOUR_NAMES_BN).flat(),
];
const local = ['coalesce', ['get', 'name'], ['get', 'name_en'], ['get', 'name:en'], ''];
const latin = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name'], ''];

/** Places: the local script inside Bangladesh, Latin rather than a third script outside it. */
const PLACE_NAME_BN = [
  'coalesce',
  ...tagged,
  [...neighbour, ['case', insideBangladesh, local, latin]],
];
/** Roads and water, which sit inside the country or beside it. */
const OTHER_NAME_BN = ['coalesce', ...tagged, [...neighbour, local]];

export interface BasemapLabelLayer {
  id: string;
  type: string;
  'source-layer'?: string;
  filter?: unknown;
  layout?: Record<string, unknown>;
}

export interface BasemapLabelVariant {
  textField: unknown;
  filter: unknown;
}

type Variants = Record<Language, BasemapLabelVariant>;

/** What each basemap label of a theme looks like in both languages, filled as styles are built. */
const registry: Record<Theme, Map<string, Variants>> = { light: new Map(), dark: new Map() };

export function getBasemapLabelVariants(theme: Theme): ReadonlyMap<string, Variants> {
  return registry[theme];
}

/** A name, not a road number or a house number. */
function writesAName(field: unknown): boolean {
  return /"name(:en|_en)?"|\{name/.test(JSON.stringify(field ?? null));
}

function banglaFilter(layer: BasemapLabelLayer): unknown {
  if (layer['source-layer'] !== 'places') return layer.filter;
  const extra = /country/.test(layer.id)
    ? ['!', insideBangladesh]
    : /city|capital|town/.test(layer.id)
      ? notADistrictName
      : null;
  if (!extra) return layer.filter;
  return layer.filter === undefined ? extra : ['all', layer.filter, extra];
}

/** Returns a basemap label layer in `language`, and remembers both forms for a later switch. */
export function localizeBasemapLabel<T extends BasemapLabelLayer>(
  layer: T,
  theme: Theme,
  language: Language
): T {
  const source = layer['source-layer'];
  const textField = layer.layout?.['text-field'];
  if (layer.type !== 'symbol' || !source || !writesAName(textField)) return layer;

  const variants: Variants = {
    en: { textField, filter: layer.filter },
    bn: {
      textField: source === 'places' ? PLACE_NAME_BN : OTHER_NAME_BN,
      filter: banglaFilter(layer),
    },
  };
  registry[theme].set(layer.id, variants);

  const { textField: field, filter } = variants[language];
  return {
    ...layer,
    ...(filter === undefined ? {} : { filter }),
    layout: { ...layer.layout, 'text-field': field },
  };
}
