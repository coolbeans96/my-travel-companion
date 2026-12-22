import { expect, type Page } from '@playwright/test';

/** Fails the test on any script error or crash screen. Call before page.goto. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|tile|openstreetmap|cartocdn|open-meteo/i.test(m.text())) errors.push(m.text());
  });
  return {
    async check() {
      await expect(page.getByText(/Something went wrong/i)).toHaveCount(0);
      expect(errors, 'errors in the page').toEqual([]);
    },
  };
}

/** Today as YYYY-MM-DD in the browser's own time zone. */
export const today = (page: Page) => page.evaluate(() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
});

/** A new phone opens with the demo trip already there. */
export async function addDemo(page: Page) {
  await page.goto('./');
  await expect(page.getByText('Lisbon and Porto (demo)').first()).toBeVisible();
}

/** Nothing sticks out sideways (the classic phone layout bug). */
export async function noSideScroll(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(wide, 'page scrolls sideways').toBe(false);
}
