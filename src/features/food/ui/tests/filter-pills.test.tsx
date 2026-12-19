// Seam S11: every filter pill is a 44 px touch target, even the short ones ("সব", "প্রশ্ন").
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanUp, fakeApi, feed, mount, POSTS, press, post } from "./helpers";

afterEach(cleanUp);

describe("the filter pills", () => {
  for (const [language, label, open, groupName] of [["bn", "সব", /কমিউনিটি/, "পোস্ট বাছাই করুন"], ["en", "All", /Community/, "Filter posts"]] as const) {
    it(`carry min-w-[44px] and min-h-[44px], centered (${language})`, async () => {
      const api = fakeApi({ [`GET ${POSTS}`]: feed([post(1)], { district_post_count: 5 }) });
      const { container } = await mount(api, { language, authorToken: "token-0123456789abcdef" });
      await press(container, open);
      const group = container.querySelector(`[role="group"][aria-label="${groupName}"]`);
      assert.ok(group, "filter group is shown");
      const pills = [...group.querySelectorAll("button")];
      assert.ok(pills.length >= 4 && pills.some((each) => each.textContent?.startsWith(label)), pills.map((each) => each.textContent).join("|"));
      for (const pill of pills) {
        const classes = pill.className.split(/\s+/);
        for (const required of ["min-w-[44px]", "min-h-[44px]", "justify-center"]) {
          assert.ok(classes.includes(required), `${pill.textContent} lacks ${required}`);
        }
      }
    });
  }
});
