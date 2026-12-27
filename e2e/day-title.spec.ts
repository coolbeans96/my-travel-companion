import { expect, test } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

/** The title sits in a panel of its own, not on the bare page. */
for (const colorScheme of ['dark', 'light'] as const) {
  test.describe(colorScheme, () => {
    test.use({ serviceWorkers: 'block', colorScheme, viewport: { width: 320, height: 700 } });
    test('day pages, the overview and Today have their title in a panel', async ({ page, context }) => {
      const errs = watchErrors(page);
      await context.route((u) => u.hostname !== 'localhost', (r) => r.abort());
      await addDemo(page);
      const T = './#/trip/demo-lisbon-porto/';
      for (const [url, title] of [['itinerary/2', /^Day 2: \S/], ['itinerary/0', 'Plan']] as const) {
        await page.goto(T + url);
        if (title === 'Plan') await page.getByRole('button', { name: /^Trip overview/ }).click();
        const panel = page.locator('.dayhero', { has: page.getByRole('heading', { level: 2, name: title }) });
        await expect(panel).toBeVisible();
        const [own, body] = await panel.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(document.body).backgroundColor]);
        expect(own).not.toBe(body);
        // A day's card is clear of the day buttons above it.
        if (title !== 'Plan') {
          const gap = await panel.evaluate((el) => el.getBoundingClientRect().top - document.querySelector('.days button')!.getBoundingClientRect().bottom);
          expect(gap).toBeGreaterThanOrEqual(8);
        }
        await noSideScroll(page);
      }
      await errs.check();
    });
  });
}
