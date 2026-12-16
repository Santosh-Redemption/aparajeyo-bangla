// The community's copy. Bangla needs a native review before launch (spec §6).
import type { CommunityPostSort, CommunityPostType } from "../types";

export type Language = "en" | "bn";

const en = {
  switcher: "Places or community",
  places: "Places",
  community: (count: string) => `Community (${count})`,
  guest: "Guest",
  types: { question: "Question", request: "Request", discussion: "Reviews & Tips" } satisfies Record<CommunityPostType, string>,
  filters: "Filter posts",
  all: "All",
  open: "Open",
  mine: "Mine",
  sortBy: "Sort by",
  sorts: { activity: "Latest activity", newest: "Newest", top: "Most upvoted" } satisfies Record<CommunityPostSort, string>,
  loading: "Loading…",
  storageBlocked: "Your browser blocks storage, so you can read here but not post.",
  readOnly: "New posts are paused. You can still read, and delete your own posts.",
  writePost: "Write a post",
  newPost: "New post",
  back: "Back",
  postType: "Type of post",
  title: "Title",
  details: "Details (optional)",
  empty: (district: string) => `No posts in ${district} yet. Be the first to ask or share.`,
  prompts: {
    question: (district: string) => `What should I eat in ${district}?`,
    request: (district: string) => `Looking for a home baker in ${district}`,
    discussion: (district: string) => `My favourite food spot in ${district}`,
  } satisfies Record<CommunityPostType, (district: string) => string>,
  noMatch: "No posts match these filters.",
  noneOfMine: "You have no posts here.",
  showMore: "Show more",
  tryAgain: "Try again",
  postsFailed: "Could not load the posts.",
  states: { pending: "Awaiting review", removed: "Removed by a moderator", deleted: "Deleted by author" },
  resolved: "Resolved",
  newReplies: "New replies",
  thread: "Post",
  threadFailed: "Could not load this post.",
  votes: (count: string) => `${count} upvotes`,
  replies: (count: string) => `${count} replies`,
};

export type Strings = typeof en;

const bn: Strings = {
  switcher: "জায়গা অথবা কমিউনিটি",
  places: "জায়গা",
  community: (count) => `কমিউনিটি (${count})`,
  guest: "অতিথি",
  types: { question: "প্রশ্ন", request: "অনুরোধ", discussion: "রিভিউ ও টিপস" },
  filters: "পোস্ট বাছাই করুন",
  all: "সব",
  open: "খোলা",
  mine: "আমার",
  sortBy: "সাজান",
  sorts: { activity: "সাম্প্রতিক কার্যকলাপ", newest: "নতুন", top: "সবচেয়ে বেশি আপভোট" },
  loading: "লোড হচ্ছে…",
  storageBlocked: "আপনার ব্রাউজার স্টোরেজ বন্ধ রেখেছে, তাই এখানে পড়তে পারবেন কিন্তু পোস্ট করতে পারবেন না।",
  readOnly: "নতুন পোস্ট এখন বন্ধ আছে। আপনি পড়তে এবং নিজের পোস্ট মুছতে পারবেন।",
  writePost: "পোস্ট লিখুন",
  newPost: "নতুন পোস্ট",
  back: "ফিরে যান",
  postType: "পোস্টের ধরন",
  title: "শিরোনাম",
  details: "বিস্তারিত (ঐচ্ছিক)",
  empty: (district) => `${district}-এ এখনো কোনো পোস্ট নেই। প্রথম প্রশ্ন বা পরামর্শটি আপনিই দিন।`,
  prompts: {
    question: (district) => `${district}-এ কী খাওয়া উচিত?`,
    request: (district) => `${district}-এ কেক বানান এমন কাউকে খুঁজছি`,
    discussion: (district) => `${district}-এ আমার প্রিয় খাবারের জায়গা`,
  },
  noMatch: "এই বাছাইয়ে কোনো পোস্ট নেই।",
  noneOfMine: "এখানে আপনার কোনো পোস্ট নেই।",
  showMore: "আরও দেখুন",
  tryAgain: "আবার চেষ্টা করুন",
  postsFailed: "পোস্টগুলো লোড করা যায়নি।",
  states: { pending: "পর্যালোচনার অপেক্ষায়", removed: "মডারেটর সরিয়ে দিয়েছেন", deleted: "লেখক মুছে ফেলেছেন" },
  resolved: "সমাধান হয়েছে",
  newReplies: "নতুন উত্তর",
  thread: "পোস্ট",
  threadFailed: "পোস্টটি লোড করা যায়নি।",
  votes: (count) => `${count}টি আপভোট`,
  replies: (count) => `${count}টি উত্তর`,
};

export const STRINGS: Readonly<Record<Language, Strings>> = { en, bn };

const locale = (language: Language) => (language === "bn" ? "bn-BD" : "en-GB");

export const formatCount = (count: number, language: Language) => new Intl.NumberFormat(locale(language)).format(count);

/** The time in Bangladesh, wherever the reader is. */
export const formatTime = (iso: string, language: Language) =>
  new Intl.DateTimeFormat(locale(language), {
    timeZone: "Asia/Dhaka", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true,
  }).format(new Date(iso));
