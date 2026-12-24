export type CalibrationId = 'noise' | 'priority' | 'news';

export type CalibrationVisualState = 'untouched' | 'target' | 'too-low' | 'too-high' | 'intermediate';

export interface CalibrationLayerSpec {
  id: CalibrationId;
  titleEn: string;
  titleBn: string;
  descEn: string;
  descBn: string;
  baseline: number;
  target: number;
  min: number;
  max: number;
  targetLow: number;
  targetHigh: number;
  tooLowThreshold: number;
  tooHighThreshold: number;
  labels: {
    untouched: { en: string; bn: string };
    target: { en: string; bn: string };
    tooHigh: { en: string; bn: string };
    tooLow: { en: string; bn: string };
    intermediate: { en: string; bn: string };
  };
}

export const CALIBRATION_LAYERS: CalibrationLayerSpec[] = [
  {
    id: 'noise',
    titleEn: 'Food & Local Spots',
    titleBn: 'খাবার ও স্থানীয় স্থান',
    descEn: 'Places to eat from open maps, food videos, ratings and moderated guest reviews.',
    descBn: 'উন্মুক্ত মানচিত্রের খাবারের জায়গা, বাছাইকৃত ফুড ভিডিও, রেটিং ও পরিমার্জিত রিভিউ।',
    baseline: 1.0,
    target: 0.5,
    min: 0.2,
    max: 2.6,
    targetLow: 0.4,
    targetHigh: 0.6,
    tooLowThreshold: 0.35,
    tooHighThreshold: 1.3,
    labels: {
      untouched: { en: 'All Venues', bn: 'সব স্থান' },
      target: { en: 'Top Rated', bn: 'শীর্ষ বাছাই' },
      tooHigh: { en: 'Unfiltered', bn: 'অপরিশোধিত' },
      tooLow: { en: 'Strict Picks', bn: 'কঠোর বাছাই' },
      intermediate: { en: 'Ranking', bn: 'ক্রমবিন্যাস হচ্ছে' },
    },
  },
  {
    id: 'priority',
    titleEn: 'Weather & Safety Alerts',
    titleBn: 'আবহাওয়া ও নিরাপত্তা সতর্কতা',
    descEn: '48-hour rain and feels-like maps, with official weather and earthquake alerts.',
    descBn: '৪৮ ঘণ্টার বৃষ্টি ও অনুভূত তাপমাত্রার মানচিত্র, সাথে সরকারি আবহাওয়া ও ভূমিকম্প সতর্কতা।',
    baseline: 1.0,
    target: 2.0,
    min: 0.2,
    max: 2.6,
    targetLow: 1.85,
    targetHigh: 2.15,
    tooLowThreshold: 0.9,
    tooHighThreshold: 2.3,
    labels: {
      untouched: { en: 'Standby', bn: 'অপেক্ষমাণ' },
      target: { en: 'Live Watch', bn: 'সক্রিয় নজরদারি' },
      tooHigh: { en: 'Alert Fatigue', bn: 'সতর্কতা ক্লান্তি' },
      tooLow: { en: 'Blind Spot', bn: 'অন্ধকার অঞ্চল' },
      intermediate: { en: 'Calibrating', bn: 'সমন্বয় হচ্ছে' },
    },
  },
  {
    id: 'news',
    titleEn: 'Multi-outlet news & Ora',
    titleBn: 'বহু-গণমাধ্যম সংবাদ ও অরা',
    descEn: 'News from several outlets, a 24-hour time slider, and Ora answers with links.',
    descBn: 'একাধিক গণমাধ্যমের সংবাদ, ২৪ ঘণ্টার সময় স্লাইডার এবং লিংকসহ অরার উত্তর।',
    baseline: 1.0,
    target: 1.4,
    min: 0.2,
    max: 2.6,
    targetLow: 1.25,
    targetHigh: 1.55,
    tooLowThreshold: 0.85,
    tooHighThreshold: 2.1,
    labels: {
      untouched: { en: 'Unclustered', bn: 'বিচ্ছিন্ন' },
      target: { en: 'Cited & Live', bn: 'সূত্রসহ ও সক্রিয়' },
      tooHigh: { en: 'Over-merged', bn: 'অতি-সংযুক্ত' },
      tooLow: { en: 'Fragmented', bn: 'খণ্ডিত' },
      intermediate: { en: 'Corroborating', bn: 'মিলিয়ে দেখা হচ্ছে' },
    },
  },
];

export function evaluateCalibrationState(
  spec: CalibrationLayerSpec,
  value: number,
  untouchedMode: boolean
): CalibrationVisualState {
  if (untouchedMode && Math.abs(value - spec.baseline) < 0.03) {
    return 'untouched';
  }
  if (value >= spec.targetLow && value <= spec.targetHigh) {
    return 'target';
  }
  if (value < spec.tooLowThreshold) {
    return 'too-low';
  }
  if (value > spec.tooHighThreshold) {
    return 'too-high';
  }
  return 'intermediate';
}

export function getStatusLabel(
  spec: CalibrationLayerSpec,
  state: CalibrationVisualState,
  isBangla: boolean
): string {
  const key =
    state === 'untouched'
      ? 'untouched'
      : state === 'target'
      ? 'target'
      : state === 'too-high'
      ? 'tooHigh'
      : state === 'too-low'
      ? 'tooLow'
      : 'intermediate';
  return isBangla ? spec.labels[key].bn : spec.labels[key].en;
}

export function formatCalibrationNumber(value: number, isBangla: boolean): string {
  const str = value.toFixed(1);
  if (!isBangla) return str;
  return str.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[parseInt(d, 10)]);
}
