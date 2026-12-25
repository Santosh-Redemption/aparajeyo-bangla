import { test, expect, type Page } from '@playwright/test';

async function openHome(page: Page, lang: 'bn' | 'en') {
  await page.addInitScript((l) => window.localStorage.setItem('ab.lang', l), lang);
  await page.goto('/home');
  await expect(page.locator('h1')).toBeVisible();
}

for (const lang of ['bn', 'en'] as const) {
  test(`/home hydrates cleanly and shows its intro text (${lang})`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await openHome(page, lang);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('header')).toContainText(lang === 'bn' ? 'লাইভ মানচিত্র খুলুন' : 'Open Live Map');

    // The intro opens out of its mask once in view
    const intro = page.locator('#hero, section').first().locator('div[style*="clip-path"]').first();
    await expect
      .poll(() =>
        intro.evaluate((el) => {
          const s = getComputedStyle(el);
          // Chromium prints a zero as 0px or 0%
          const clip = s.clipPath.replaceAll('0px', '0%');
          return { opacity: s.opacity, text: el.textContent!.trim().length > 20, clip };
        })
      )
      .toEqual({ opacity: '1', text: true, clip: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)' });
    // React error 418 is a hydration mismatch
    expect(errors).toEqual([]);
  });

  for (const width of [320, 360, 390]) {
    test(`the /home bar fits at ${width}px (${lang})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await openHome(page, lang);
      const cta = page.locator('header a[href="/"]');
      await expect(cta).toBeInViewport({ ratio: 1 });
      const boxes = await page.locator('header a, header button').evaluateAll((els) =>
        els
          .map((el) => el.getBoundingClientRect())
          .map((r) => ({ left: r.left, right: r.right }))
          .sort((a, b) => a.left - b.left)
      );
      expect(boxes.length).toBe(4);
      expect(boxes[0].left).toBeGreaterThanOrEqual(0);
      expect(boxes[3].right).toBeLessThanOrEqual(width);
      for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i].left, `control ${i} overlaps`).toBeGreaterThanOrEqual(boxes[i - 1].right - 0.5);
      }
    });
  }
}

test('Bangla headlines keep whole words and are never slanted; English is unchanged', async ({ page }) => {
  const read = () =>
    page.locator('h1').evaluate((h1) => ({
      style: getComputedStyle(h1.querySelector('.editorial-italic')!).fontStyle,
      longest: Math.max(
        ...Array.from(h1.querySelectorAll('.editorial-italic > span'), (el) => el.textContent!.length)
      ),
    }));
  await openHome(page, 'bn');
  await expect.poll(read).toEqual({ style: 'normal', longest: expect.any(Number) });
  expect((await read()).longest).toBeGreaterThan(3);
  await page.evaluate(() => localStorage.setItem('ab.lang', 'en'));
  await page.locator('header button').first().click();
  await expect.poll(read).toEqual({ style: 'italic', longest: 1 });
});

test('/home controls respond over 44px on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHome(page, 'bn');
  const footerLinks = page
    .getByRole('navigation', { name: /Footer navigation|ফুটার নেভিগেশন/ })
    .getByRole('link');
  await expect(footerLinks).toHaveCount(7);
  for (const control of [footerLinks, page.locator('#divisions button')]) {
    const sizes = await control.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect()).map((r) => [r.width, r.height])
    );
    for (const [w, h] of sizes) {
      expect(w).toBeGreaterThanOrEqual(44);
      expect(h).toBeGreaterThanOrEqual(44);
    }
  }
  // The accordion toggles stay 28px circles with a 44px hit area
  const reach = await page.locator('#pipeline button').evaluateAll((els) =>
    els.map((el) => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      return [[-21, 0], [21, 0], [0, -21], [0, 21]].every(([dx, dy]) =>
        el.contains(document.elementFromPoint(x + dx, y + dy))
      );
    })
  );
  expect(reach).toEqual([true, true, true]);
});
