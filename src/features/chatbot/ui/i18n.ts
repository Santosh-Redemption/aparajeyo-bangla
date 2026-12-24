// Bilingual UI strings. The panel follows the host's `lang`; Answer text comes from the server.
import type { ChatLang } from "../contract/schemas";
import type { ChatErrorCode } from "./chatClient";

type StatusState = "planning" | "searching:food" | "searching:news" | "searching:alerts" | "searching:help" | "composing";

export interface ChatStrings {
  title: string;
  close: string;
  /** Clears the conversation. */
  newChat: string;
  privacy: string;
  waking: string;
  unreachable: string;
  /** In a queued assistant bubble while the API wakes. */
  queuedWaking: string;
  /** In that bubble if the API never woke. */
  wakeFailed: string;
  placeholder: string;
  send: string;
  /** Ends the answer being written, or a question still waiting for the API to wake. */
  stop: string;
  retry: string;
  stopped: string;
  sources: string;
  empty: string;
  /** Starter questions, sent as written. The first set is for a selected district. */
  askDistrict: readonly string[];
  askCountry: readonly string[];
  status: Record<StatusState, string>;
  error: (code: ChatErrorCode, retryAfterS?: number) => string;
}

const bnDigits = (n: number) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);

export const localDigits = (n: number, lang: ChatLang) => (lang === "bn" ? bnDigits(n) : String(n));

export const STRINGS: Record<ChatLang, ChatStrings> = {
  en: {
    title: "Ora",
    close: "Close assistant",
    newChat: "New chat",
    privacy: "Please don't share personal information. Questions may be processed by third-party AI providers.",
    waking: "Connecting to Ora. The first question can take up to a minute.",
    unreachable: "The assistant isn't responding right now. You can still try sending.",
    queuedWaking: "Connecting to Ora… your message will send automatically.",
    wakeFailed: "Couldn't connect to Ora. Your question is saved — try again.",
    placeholder: "Ask about food, news or alerts…",
    send: "Send",
    stop: "Stop",
    retry: "Retry",
    stopped: "Stopped.",
    sources: "Sources",
    empty: "Ask about food, news, official alerts, or how the map works.",
    askDistrict: ["Are there any alerts in this district?", "Where can I find good khichuri in this district?", "What's the big news in this district today?"],
    askCountry: ["Are there any alerts today?", "Where can I find good khichuri in Dhaka?", "What's the big news today?"],
    status: {
      planning: "Thinking…",
      "searching:food": "Searching food places…",
      "searching:news": "Searching news…",
      "searching:alerts": "Checking official alerts…",
      "searching:help": "Looking up help…",
      composing: "Writing the answer…",
    },
    error: (code, s) => {
      switch (code) {
        case "rate_limited":
          return s ? `You're asking a bit fast. Please try again in ${s} s.` : "You're asking a bit fast. Please try again shortly.";
        case "busy":
          return "The assistant has reached today's limit. Please try again tomorrow.";
        case "bad_request":
          return "That question couldn't be sent. Please rephrase it (max 1,000 characters).";
        case "upstream_down":
          return "The answer was interrupted.";
        default:
          return "Something went wrong.";
      }
    },
  },
  bn: {
    title: "অরা",
    close: "সহকারী বন্ধ করুন",
    newChat: "নতুন চ্যাট",
    privacy: "অনুগ্রহ করে ব্যক্তিগত তথ্য শেয়ার করবেন না। প্রশ্নগুলো তৃতীয় পক্ষের এআই সেবায় প্রক্রিয়া হতে পারে।",
    waking: "অরার সঙ্গে সংযোগ হচ্ছে। প্রথমবার এক মিনিট পর্যন্ত লাগতে পারে।",
    unreachable: "সহকারী এখন সাড়া দিচ্ছে না। তবুও পাঠিয়ে দেখতে পারেন।",
    queuedWaking: "অরার সঙ্গে সংযোগ হচ্ছে… আপনার বার্তা নিজে থেকেই পাঠানো হবে।",
    wakeFailed: "সংযোগ হয়নি। আপনার প্রশ্ন রাখা আছে, আবার চেষ্টা করুন।",
    placeholder: "খাবার, খবর বা সতর্কতা নিয়ে জিজ্ঞেস করুন…",
    send: "পাঠান",
    stop: "থামান",
    retry: "আবার চেষ্টা করুন",
    stopped: "থামানো হয়েছে।",
    sources: "সূত্র",
    empty: "খাবার, খবর, সরকারি সতর্কতা বা ম্যাপ কীভাবে কাজ করে — জিজ্ঞেস করুন।",
    askDistrict: ["এই জেলায় কি কোনো সতর্কতা আছে?", "এই জেলায় ভালো খিচুড়ি কোথায় পাব?", "এই জেলার আজকের বড় খবর কী?"],
    askCountry: ["আজ কি কোনো সতর্কতা আছে?", "ঢাকায় ভালো খিচুড়ি কোথায় পাব?", "আজকের বড় খবর কী?"],
    status: {
      planning: "ভাবছি…",
      "searching:food": "খাবারের জায়গা খুঁজছি…",
      "searching:news": "খবর খুঁজছি…",
      "searching:alerts": "সরকারি সতর্কতা দেখছি…",
      "searching:help": "সহায়তা খুঁজছি…",
      composing: "উত্তর লিখছি…",
    },
    error: (code, s) => {
      switch (code) {
        case "rate_limited":
          return s
            ? `আপনি একটু দ্রুত প্রশ্ন করছেন। ${bnDigits(s)} সেকেন্ড পরে আবার চেষ্টা করুন।`
            : "আপনি একটু দ্রুত প্রশ্ন করছেন। একটু পরে আবার চেষ্টা করুন।";
        case "busy":
          return "সহকারী আজকের সীমায় পৌঁছে গেছে। অনুগ্রহ করে আগামীকাল আবার চেষ্টা করুন।";
        case "bad_request":
          return "প্রশ্নটি পাঠানো যায়নি। অন্যভাবে লিখে দেখুন (সর্বোচ্চ ১,০০০ অক্ষর)।";
        case "upstream_down":
          return "উত্তরটি মাঝপথে থেমে গেছে।";
        default:
          return "কিছু একটা সমস্যা হয়েছে।";
      }
    },
  },
};
