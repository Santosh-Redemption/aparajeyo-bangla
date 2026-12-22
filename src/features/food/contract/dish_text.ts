// The link and phone check of a community dish price's name and option. Pure, and used by the API and the UI, so that
// the form and the server always agree (spec v0.9 §5.1 step 5).
import { readContact } from "./contact";

/**
 * Whether a dish name or an option holds a link or a phone number: neither belongs on a menu, not even the links that
 * a community post may have. Numbers of a dish, such as "Chicken 65" or "1.5L", are no phone numbers.
 */
export function hasContactDetails(text: string): boolean {
  const { phone, link } = readContact(text);
  return phone || link !== "none";
}
