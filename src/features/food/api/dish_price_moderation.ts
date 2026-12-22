// The Judges that decide about the name and the option of a community dish price, after the link and phone check of
// contract/dish_text.ts (spec v0.9 §6.1).
import type { Judge } from "thamen-bhai/ai";
import { normalizeText } from "../contract/contact";
import { createTextModerator, type ItemModeration } from "./community_moderation";

export interface DishText {
  name: string;
  option: string | null;
}

export interface DishPriceModerator {
  moderateDish(dish: DishText): Promise<ItemModeration>;
}

// Written by us, never taken from users: all of it goes into the Judge's system prompt.
const JUDGE_CONTEXT =
  "the name and portion of one menu item at a restaurant or food stall in Bangladesh, in Bangla, English or Banglish";
const JUDGE_POLICY = {
  allow: ["dish and drink names", "portion sizes", "brand names of drinks", "numbers that are part of a dish name"],
  block: ["anything that is not a food or drink item", "advertising", "abuse", "personal names or details"],
};

/** Built once, at startup, with the Judges and the fail-open rule of reviews. */
export function createDishPriceModerator({ judges }: { judges: readonly Judge[] }): DishPriceModerator {
  const moderate = createTextModerator({ judges, context: JUDGE_CONTEXT, policy: JUDGE_POLICY });
  return {
    moderateDish: ({ name, option }) =>
      // The labels keep the fields apart, for the Judge and for the rules.
      moderate(normalizeText(option === null ? `Dish: ${name}` : `Dish: ${name}\nOption: ${option}`)),
  };
}
