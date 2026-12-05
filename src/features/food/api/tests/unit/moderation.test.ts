// S10: server-side moderation of guest review text (author_name and comment) before any write.
import { expect, test } from "vitest";
import { moderate } from "../../moderation";

const rejected = (text: string) => expect(moderate(text), text).toEqual({ ok: false, reason: "profanity" });
const accepted = (text: string) => expect(moderate(text), text).toEqual({ ok: true });

test.each([
  "Darun kacchi, the mutton was very tender.",
  "বোরহানি অসাধারণ, দাম একটু বেশি।",
  "Khub moja, abar ashbo!",
  "Anonymous",
  "Service was slow but the fuchka was worth it. 4/5",
])("c1 ordinary review text passes: %s", (text) => {
  accepted(text);
});

test.each([
  "This place is shit",
  "fucking awful",
  "the waiter was a bitch",
  "what a cunt",
  "the assorted platter was shit", // a whitelisted word does not cover its neighbours
])(
  "c2 English profanity is rejected: %s",
  (text) => {
    rejected(text);
  },
);

test.each([
  "f.u.c.k this place",
  "f-u-c-k",
  "f*u*c*k",
  "f u c k you",
  "a s s h o l e owner",
  "sh1t food",
  "$hit food",
  "fuuuuuck",
  "b!tch",
  "@sshole",
  "f​uck", // zero-width space
  "ｆｕｃｋ", // fullwidth letters
  "fück", // diacritics
  "f̸u̸c̸k̸", // Zalgo combining marks
  "ch0dna", // leetspeak in Banglish
  "kh​anki", // zero-width space in Banglish
])("c3 obfuscated profanity is rejected: %s", (text) => {
  rejected(text);
});

test.each([
  "খানকি",
  "মালিক একটা খানকির পোলা",
  "চুদির ভাই",
  "মাগী",
  "মাগি",
  "হারামজাদা ওয়েটার",
  "বোকাচোদা",
  "শুয়োরের বাচ্চা",
  "কুত্তার বাচ্চা",
  "মাদারচোদ",
  "বেশ্যা",
  "খা.ন.কি", // dots inside the word
  "খা ন কি", // spaces inside the word
  "খাাাানকি", // repeated vowel sign
  "খান‌কি", // zero-width non-joiner
  "মা গি", // split Bangla
  "খ.া.ন.কি", // dots between letter and vowel sign
  "মা​গি", // zero-width space
  "মাগির বাচ্চা", // suffix
  "তোকে মেরে ফেলব", // threat
  "মালাউন", // communal slur
  "তোকে মেরে ফেলবো", // threat, ো spelling
  "খুন করবো",
  "জবাই করে ফেলব",
  "পিটিয়ে মারব",
  "লাশ ফেলে দেব",
  "ধর্ষণ", // sexual violence
  "ধর্ষক",
])("c4 Bangla-script abuse is rejected: %s", (text) => {
  rejected(text);
});

test.each([
  "khanki",
  "malik ekta khankir pola",
  "magi",
  "chudi",
  "tor maa ke chudi",
  "bokachoda",
  "madarchod",
  "bainchod",
  "haramjada waiter",
  "haramzada",
  "kuttar baccha",
  "shuorer baccha",
  "bessha",
  "kh@nki",
  "k.h.a.n.k.i",
  "khaaaanki",
  "tore mere felbo",
  "khun kore felbo",
  "malaun",
  "kill yourself",
  "I will kill you",
  "kys",
  "KYS",
  "kill your self",
  "gonna kill u",
  "tore mere phelbo", // Banglish spelling variant
  "khun korbo",
  "jobai kore felbo",
  "dhorshon",
  "dhorshok",
])("c5 Banglish abuse and threats are rejected: %s", (text) => {
  rejected(text);
});

test.each([
  // English food words that contain or resemble a blacklisted term
  "Great cocktail menu",
  "assorted sweets",
  "classy decor",
  "spicy and tangy",
  "chicken breast was juicy",
  "basmati rice",
  "cumin and coriander",
  "shiitake mushroom soup",
  "grape juice",
  "bass fish fry",
  "peacock tea house",
  "Maggi noodles",
  "mango chutney",
  "hot dog",
  // Bangladeshi places, dishes and names
  "Cumilla rasmalai",
  "Comilla",
  "shingara and puri",
  "magur fish curry",
  "Chowdhury Biryani House",
  "Balushahi",
  "dhonepata chutney",
  "halal, not haram",
  "beshi jhal",
  // Bangla
  "চোদ্দ টাকা দাম", // fourteen taka
  "কচু দিয়ে ইলিশ",
  "নতুন বালিশ",
  "গুদাম থেকে আনা",
  "বেশি ঝাল",
  "আপনি খান কি না জানি না",
  "মাগুর মাছ",
  "বালুশাই",
  "খাসির রেজালা",
  "ম্যাগি",
  "maggi",
  "kal maggi kheye kuti kuti kore kagoj ketechi",
  "পাঠশালা",
  "দাম বাড়ানো হয়েছে",
  "মাগুরা",
  "কুষ্টিয়া",
  "গুদাম",
  "খাসির কাচ্চি",
  "Global herbal balcony in Scunthorpe",
  "killer burger",
  "great skill in the kitchen",
  // Mild words are allowed
  "Damn good kacchi",
  "parking was crap but the food was great",
])("c6 food words and everyday Bangla pass: %s", (text) => {
  accepted(text);
});

test.each([
  ["https://cheap-deals.example/promo", "link"],
  ["visit www.cheapfood.com", "link"],
  ["order at foodie.com.bd now", "link"],
  ["best deals on bit.ly/xyz", "link"],
  ["mail me: deals@foodie.net", "link"],
  ["call 01712345678", "phone"],
  ["call 01712-345678", "phone"],
  ["+880 1712 345 678", "phone"],
  ["০১৭১২৩৪৫৬৭৮", "phone"], // Bangla digits
  ["whatsapp 8801712345678", "phone"],
])("c7 spam is rejected: %s", (text, reason) => {
  expect(moderate(text)).toEqual({ ok: false, reason });
});

test.each([
  "Tk 1,200 for two people",
  "4.5/5",
  "Price 250-300 tk",
  "১২০০ টাকা",
  "Open 10am-11pm, closed on 25.12.2026",
  "Ate here on 01/12/2026 at 7.30 pm",
  "the food was ok.the service was slow",
])("c8 prices, dates and ratings are not spam: %s", (text) => {
  accepted(text);
});
