// Finds phone numbers and links in guest text and replaces them with placeholders. Pure, and used by the API
// and the UI, so that the confirmation checkbox and the server always agree (contract v0.7 §2.7, ADR-F12).

import type { CommunityErrorCode, CommunityPostType } from "../types";

/** Soft hyphen, zero-width characters (ZWNJ/ZWJ included), bidi marks, word joiners, BOM. */
const INVISIBLE = /[­​-‏‪-‮⁠-⁤﻿]/g;

/** Compatibility forms (fullwidth, ligatures) become plain letters; invisible characters go. */
export function normalizeText(text: string): string {
  return text.normalize("NFKC").replace(INVISIBLE, "");
}

/** Bangla digits as Latin ones. */
export const asciiDigits = (text: string) => text.replace(/[০-৯]/gu, (d) => String(d.charCodeAt(0) - 0x09e6));

/** Digits with the separators people put inside phone numbers. */
const DIGIT_RUN = /\+?\d(?:[\s\-.()]*\d)+/g;
const BD_MOBILE = /(?:88)?01[3-9]\d{8}/;
/** Longer than any price, date or time a guest would write in one run. */
const MAX_PLAIN_DIGITS = 11;

function isPhoneNumber(run: string): boolean {
  const digits = run.replace(/\D/g, "");
  return BD_MOBILE.test(digits) || digits.length > MAX_PLAIN_DIGITS;
}

/** Takes normalized text. Bangla digits count as digits. */
export function hasPhoneNumber(text: string): boolean {
  return (asciiDigits(text).match(DIGIT_RUN) ?? []).some(isPhoneNumber);
}

/** Top-level domains that make "name.tld" a link. */
const LINK_TLDS = [
  "com", "net", "org", "info", "biz", "xyz", "io", "co", "me", "bd", "ly", "gl", "link", "site", "online",
  "shop", "store", "app", "top", "click", "in", "us", "uk", "tk", "gg", "to",
];
/** A domain without a scheme, such as "name.com". */
export const BARE_DOMAIN = new RegExp(
  String.raw`[\p{L}\p{N}-]\.(?:${LINK_TLDS.join("|")})(?![\p{L}\p{N}])`,
  "iu",
);

/** Compared with the whole text between "https://" and the path, so that a port or user info never matches. */
const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "facebook.com", "www.facebook.com", "m.facebook.com", "instagram.com", "www.instagram.com", "fb.me", "m.me", "wa.me",
]);

/** A link with any scheme, or with "www." instead of one. A second web address inside it starts another link. */
const LINK = /(?:[a-z][a-z0-9+.-]*:\/\/|www\.)(?:(?!https?:\/\/)\S)+/giu;
/** Punctuation of the sentence around a link. Not "_", which may end an Instagram name. */
const TRAILING_PUNCTUATION = /[.,;:!?'")\]}>”’»।]+$/u;

function firstPathSegment(link: string): string {
  // The parser reads "\" as "/" and resolves "..", as a browser does.
  const segment = new URL(link).pathname.split("/").find((part) => part !== "") ?? "";
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function isAllowedLink(link: string): boolean {
  const host = /^https:\/\/([^/?#\\]+)/i.exec(link)?.[1]?.toLowerCase();
  // Facebook's /l.php redirects to any address.
  return host !== undefined && ALLOWED_HOSTS.has(host) && firstPathSegment(link).toLowerCase() !== "l.php";
}

export interface ContactReading {
  phone: boolean;
  /** "refused": at least one link is not https:// on an allowed host. */
  link: "none" | "allowed" | "refused";
  /** The normalized text with [phone] and [link] instead of them. Complete unless `link` is "refused". */
  redacted: string;
}

export function readContact(text: string): ContactReading {
  let link: ContactReading["link"] = "none";
  // Links go first: a Facebook profile link holds a number as long as a phone number.
  const withoutLinks = asciiDigits(normalizeText(text)).replace(LINK, (match) => {
    const address = match.replace(TRAILING_PUNCTUATION, "");
    if (!isAllowedLink(address)) link = "refused";
    else if (link === "none") link = "allowed";
    return `[link]${match.slice(address.length)}`;
  });
  if (BARE_DOMAIN.test(withoutLinks)) link = "refused";

  let phone = false;
  const redacted = withoutLinks.replace(DIGIT_RUN, (run) => {
    if (!isPhoneNumber(run)) return run;
    phone = true;
    return "[phone]";
  });
  return { phone, link, redacted };
}

export type ItemKind = CommunityPostType | "reply";

/** The texts of one item. Null: the author left that field empty, or the kind does not have it. */
export interface ItemTexts {
  title: string | null;
  body: string | null;
  authorName: string | null;
}

const PHONE_ALLOWED_IN_BODY: Readonly<Record<ItemKind, boolean>> = {
  question: false, request: true, discussion: false, reply: true,
};

export type ContactCheck = { problem: CommunityErrorCode } | { problem: null; hasContactDetails: boolean };

/**
 * The rules about links and phone numbers. They need no database and run before the rate limit, so that a
 * mistake the author can correct costs no attempt. `acknowledged`: the author confirmed that everyone can
 * see the contact details.
 */
export function checkContact(kind: ItemKind, texts: ItemTexts, acknowledged: boolean): ContactCheck {
  const [title, body, name] = [texts.title, texts.body, texts.authorName].map((text) => readContact(text ?? ""));
  if (title!.link !== "none" || name!.link !== "none" || body!.link === "refused") {
    return { problem: "COMMUNITY_LINK_NOT_ALLOWED" };
  }
  if (title!.phone || name!.phone || (body!.phone && !PHONE_ALLOWED_IN_BODY[kind])) {
    return { problem: "COMMUNITY_PHONE_NOT_ALLOWED" };
  }
  const hasContactDetails = body!.phone || body!.link === "allowed";
  if (hasContactDetails && !acknowledged) return { problem: "CONTACT_ACK_REQUIRED" };
  return { problem: null, hasContactDetails };
}

/** A piece of guest text. `href` is set when the piece is a link to an allowed host, and only then. */
export interface TextPiece {
  text: string;
  href?: string;
}

/** Splits guest text into plain pieces and allowed links, with every character kept. */
export function splitAllowedLinks(text: string): TextPiece[] {
  const pieces: TextPiece[] = [];
  let end = 0;
  for (const match of text.matchAll(LINK)) {
    const address = match[0].replace(TRAILING_PUNCTUATION, "");
    if (!isAllowedLink(address)) continue;
    if (match.index > end) pieces.push({ text: text.slice(end, match.index) });
    pieces.push({ text: address, href: new URL(address).href });
    end = match.index + address.length;
  }
  if (end < text.length) pieces.push({ text: text.slice(end) });
  return pieces;
}
