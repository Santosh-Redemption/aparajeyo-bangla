// S10: a dish name and its option hold no link and no phone number (spec v0.9 §5.1 step 5).
import { expect, test } from "vitest";
import { hasContactDetails } from "../../../contract/dish_text";

test.each([
  // The shapes of v0.7 C-04 c1 and c2 (contact.test.ts), also the links that a community post may have.
  "https://facebook.com/cakesbyrima",
  "https://wa.me/8801700000000",
  "Https://Facebook.com/cakesbyrima",
  "http://facebook.com/cakesbyrima",
  "facebook.com/cakesbyrima",
  "www.facebook.com/cakes",
  "https://user@facebook.com/cakes",
  "https:///facebook.com/cakes",
  "ftp://facebook.com/cakes",
  "rima@example.com",
  "https://face\u200Bbook.com/cakes",
  "Kacchi, order at bit.ly/cakes",
  "Call 01700-000000",
  "+880 1700 000000 (evening)",
  "ফোন ০১৭০০০০০০০০",
  "০১৭০০-০০০০০০",
  "０１７００００００００",
  "0170\u200B0000000",
])("c1 refused: %s", (text) => {
  expect(hasContactDetails(text)).toBe(true);
});

test.each([
  "Chicken 65", "7 Up", "Coke 250ml", "1.5L", "Pepsi 500 ml", "Set Menu 2", "১/২ প্লেট", "Burger 2pc",
  "Kacchi (1:1)", "Mr. Twist", "Dal-Bhat w/ egg", "Combo 3: 2 pc + 250 ml", "মোরগ পোলাও ১:৩",
])("c2 accepted: %s", (text) => {
  expect(hasContactDetails(text)).toBe(false);
});
