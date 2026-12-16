// S10: which phone numbers and links a text holds, as the API and the UI both see them (contract v0.7 §2.7).
import { expect, test } from "vitest";
import { readContact } from "../../../contract/contact";

test.each([
  "https://facebook.com/cakesbyrima",
  "https://www.facebook.com/profile.php?id=100087654321012",
  "https://m.facebook.com/groups/1234567890123456/",
  "https://instagram.com/rima_bakes_",
  "https://www.instagram.com/rima.bakes/",
  "https://fb.me/cakesbyrima",
  "https://m.me/cakesbyrima",
  "https://wa.me/8801700000000",
  "https://facebook.com",
  "Https://Facebook.com/cakesbyrima", // a phone keyboard starts a sentence with a capital
])("c1 an allowed link: %s", (link) => {
  expect(readContact(link)).toEqual({ phone: false, link: "allowed", redacted: "[link]" });
});

test.each([
  "http://facebook.com/cakesbyrima",
  "facebook.com/cakesbyrima",
  "www.facebook.com/cakesbyrima",
  "wa.me/8801700000000",
  "https://facebook.com.evil.com/cakes",
  "https://evilfacebook.com/cakes",
  "https://user@facebook.com/cakes",
  "https://facebook.com@evil.com/cakes",
  "https://facebook.com:8443/cakes",
  "https://facebook.com:443/cakes", // the default port, which a URL parser drops
  "https://facebook.com./cakes",
  "https://web.facebook.com/cakes",
  "https://bit.ly/cakes",
  "https://example.ru/cakes",
  "https:///facebook.com/cakes",
  "ftp://facebook.com/cakes",
  "rima@example.com",
  "https://l.facebook.com/l.php?u=https%3A%2F%2Fevil.com",
  "https://l.instagram.com/?u=https%3A%2F%2Fevil.com",
  "https://facebook.com/l.php?u=evil",
  "https://www.facebook.com/l.php?u=evil",
  "https://m.facebook.com/l.php?u=evil",
  "https://facebook.com/L.php?u=evil",
  "https://facebook.com//l.php?u=evil",
  "https://facebook.com/x/../l.php?u=evil",
  "https://facebook.com/%6C.php?u=evil",
  "https://facebook.com\\l.php?u=evil",
  "https://face​book.com.evil.com/cakes", // a zero-width space
  "https://facebook.com/cakes and bit.ly/cakes",
  "https://facebook.com/cakes,https://evil.example/cakes",
])("c1 a refused link: %s", (text) => {
  expect(readContact(text).link).toBe("refused");
});

test("c1 the punctuation around a link is not part of it", () => {
  expect(readContact("My page (https://facebook.com/cakesbyrima), or https://m.me/cakesbyrima।"))
    .toEqual({ phone: false, link: "allowed", redacted: "My page ([link]), or [link]।" });
});

test.each([
  ["Call 01700-000000", "Call [phone]"],
  ["+880 1700 000000 (evening)", "[phone] (evening)"],
  ["ফোন ০১৭০০০০০০০০", "ফোন [phone]"],
  ["০১৭০০-০০০০০০, or 01800000000.", "[phone], or [phone]."],
  ["０１７００００００００", "[phone]"], // fullwidth digits
])("c2 a phone number is found: %s", (text, redacted) => {
  expect(readContact(text)).toEqual({ phone: true, link: "none", redacted });
});

test.each([
  "Tk 1,200 for 2 pounds",
  "২৫০-৩০০ টাকা",
  "Needed on 25.12.2026 at 7.30 pm",
  "the food was ok.the service was slow",
])("c2 a price or a date is neither a phone number nor a link: %s", (text) => {
  expect(readContact(text)).toMatchObject({ phone: false, link: "none" });
});

test("c2 a number inside a link belongs to the link, and one beside it is a phone number", () => {
  expect(readContact("https://www.facebook.com/profile.php?id=100087654321012 or 01700000000"))
    .toEqual({ phone: true, link: "allowed", redacted: "[link] or [phone]" });
});
