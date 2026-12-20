// Seam S11: the filters are one compact toolbar row: a Filter button with a popover, and a slim sort select, all 44 px touch targets.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { cleanUp, fakeApi, feed, fill, mount, POSTS, press, post, settle, button, buttons, has, lacks } from "./helpers";
import { act } from "react";

afterEach(cleanUp);

const TOKEN = "token-0123456789abcdef";
const LIST = `GET ${POSTS}`;

describe("the filter toolbar", () => {
  for (const [language, open, filter, active, all, mine, reset, sort] of [
    ["bn", /কমিউনিটি/, "ফিল্টার", "ফিল্টার (১)", "সব", "আমার", "রিসেট", "সাজান"],
    ["en", /Community/, "Filter", "Filter (1)", "All", "Mine", "Reset", "Sort by"],
  ] as const) {
    it(`sits in one row with 44 px targets, and the popover filters and resets (${language})`, async () => {
      const api = fakeApi({ [LIST]: feed([post(1)], { district_post_count: 5 }) });
      const { container } = await mount(api, { language, authorToken: TOKEN });
      await press(container, open);

      const trigger = button(container, filter);
      const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${sort}"]`)!;
      assert.equal(trigger.parentElement!.parentElement, select.parentElement, "trigger and sort share one row");
      assert.ok(select.parentElement!.className.split(/\s+/).includes("justify-between"));
      for (const control of [trigger, select]) {
        const classes = control.className.split(/\s+/);
        assert.ok(classes.includes("min-h-[44px]"), `${control.tagName} lacks min-h-[44px]`);
        assert.ok(classes.includes("md:min-h-[36px]"));
      }
      assert.ok(select.className.split(/\s+/).includes("w-auto"));
      assert.equal(container.querySelector('[role="dialog"]'), null, "closed by default");

      await press(container, filter);
      const popover = container.querySelector('[role="dialog"]')!;
      assert.ok(popover, "popover opens");
      const options = [...popover.querySelectorAll("button")].filter((each) => each.hasAttribute("aria-pressed"));
      assert.ok(options.length >= 5, options.map((each) => each.textContent).join("|"));
      for (const option of options) {
        const classes = option.className.split(/\s+/);
        for (const required of ["min-w-[44px]", "min-h-[44px]", "justify-center"]) assert.ok(classes.includes(required), `${option.textContent} lacks ${required}`);
      }
      lacks(popover as Element, reset);

      await press(container, mine);
      assert.equal(api.sent.at(-1)!.query.mine, "true");
      has(container, active);
      await press(container, reset);
      assert.equal(api.sent.at(-1)!.query.mine, undefined);
      assert.ok(button(container, all).getAttribute("aria-pressed") === "true");
      has(container, filter);
    });
  }

  it("closes on Escape and on a click outside", async () => {
    const api = fakeApi({ [LIST]: feed([post(1)], { district_post_count: 5 }) });
    const { container } = await mount(api, { authorToken: TOKEN });
    await press(container, /Community/);
    const isOpen = () => container.querySelector('[role="dialog"]') !== null;

    await press(container, "Filter");
    assert.ok(isOpen());
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    assert.equal(isOpen(), false);
    assert.equal(document.activeElement, button(container, "Filter"));

    await press(container, "Filter");
    await act(async () => { document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })); });
    await settle();
    assert.equal(isOpen(), false);
    assert.ok(buttons(container).includes("Filter"));
    await fill(container, "Sort by", "newest");
    assert.equal(api.sent.at(-1)!.query.sort, "newest");
  });
});
