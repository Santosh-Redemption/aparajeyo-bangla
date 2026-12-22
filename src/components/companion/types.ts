export type CompanionState =
  | 'idle'
  | 'loading'
  | 'writing'
  | 'notify'
  | 'critical'
  | 'processing'
  | 'minimized'
  | 'guide'
  | 'celebrate';

export const COMPANION_STATES: readonly CompanionState[] = [
  'idle',
  'loading',
  'writing',
  'notify',
  'critical',
  'processing',
  'minimized',
  'guide',
  'celebrate',
] as const;

export const COMPANION_NAME = {
  en: 'Ora',
  bn: 'অরা',
} as const;

export interface CompanionStateMeta {
  readonly label_en: string;
  readonly label_bn: string;
  readonly status_en: string;
  readonly status_bn: string;
}

export const COMPANION_STATE_META: Readonly<Record<CompanionState, CompanionStateMeta>> = {
  idle: {
    label_en: 'Ask Ora',
    label_bn: 'অরাকে জিজ্ঞাসা করুন',
    status_en: 'Ora is ready',
    status_bn: 'অরা প্রস্তুত',
  },
  loading: {
    label_en: 'Ora is waking up…',
    label_bn: 'অরা প্রস্তুত হচ্ছে…',
    status_en: 'Loading',
    status_bn: 'লোড হচ্ছে',
  },
  writing: {
    label_en: 'Listening…',
    label_bn: 'শুনছে…',
    status_en: 'Writing',
    status_bn: 'লিখছে',
  },
  notify: {
    label_en: 'New update from Ora',
    label_bn: 'অরার নতুন আপডেট',
    status_en: 'Update',
    status_bn: 'আপডেট',
  },
  critical: {
    label_en: 'Important alert',
    label_bn: 'জরুরি সতর্কতা',
    status_en: 'Alert',
    status_bn: 'সতর্কতা',
  },
  processing: {
    label_en: 'Ora is thinking…',
    label_bn: 'অরা ভাবছে…',
    status_en: 'Thinking',
    status_bn: 'ভাবছে',
  },
  minimized: {
    label_en: 'Restore Ora',
    label_bn: 'অরাকে ফিরিয়ে আনুন',
    status_en: 'Minimized',
    status_bn: 'ছোট করা',
  },
  guide: {
    label_en: 'Explore with Ora',
    label_bn: 'অরার সাথে ঘুরে দেখুন',
    status_en: 'Guiding',
    status_bn: 'গাইড করছে',
  },
  celebrate: {
    label_en: 'Milestone unlocked!',
    label_bn: 'নতুন অর্জন!',
    status_en: 'Celebrating',
    status_bn: 'অভিনন্দন',
  },
};
