import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

/** One box for a stop's place, in both forms: type in it, or open the whole saved list. */
test.use({ serviceWorkers: 'block' });
let errs: ReturnType<typeof watchErrors>;
test.beforeEach(async ({ page, context }) => {
  await context.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./#/trip/demo-lisbon-porto/itinerary/1');
});
test.afterEach(() => errs.check());

const forms: [string, (page: Page) => Promise<ReturnType<Page['locator']>>][] = [
  ['Edit day', async (page) => {
    await page.getByRole('button', { name: 'Edit day' }).first().click();
    return page.locator('.ed-stop').nth(3);
  }],
  ['editing one stop', async (page) => {
    await page.getByRole('button', { name: 'Edit Chiado', exact: true }).click();
    return page.locator('form.qstop');
  }],
  ['adding a stop', async (page) => {
    await page.getByRole('button', { name: /Add (a )?stop/ }).last().click();
    return page.locator('form.qstop');
  }],
];

for (const [name, open] of forms) {
  test(`${name}: the arrow opens the whole saved list, whatever is in the box`, async ({ page }) => {
    const f = await open(page);
    const box = f.getByRole('textbox', { name: 'Place', exact: true });
    const arrow = f.getByRole('button', { name: 'Choose from your list' });
    // The phone's own suggestion list only shows matches above the keyboard: not used.
    await expect(box).not.toHaveAttribute('list', /./);
    await expect(f.locator('.pb-list')).toHaveCount(0);
    await arrow.click();
    const list = f.locator('.pb-list');
    // Every saved place, by type, this day's areas first.
    await expect(list.locator('h4').first()).toContainText('Sights and activities');
    await expect(list.getByRole('button', { name: /Majestic Café/ })).toHaveCount(1);
    await expect(list.getByRole('button', { name: /★ this day’s areas/ }).first()).toBeVisible();
    await expect(list).toBeInViewport({ ratio: 0.9 });
    // Opening the list doesn't bring up the keyboard over it.
    await expect(box).not.toBeFocused();
    await noSideScroll(page);
    await arrow.click();
    await expect(list).toHaveCount(0);
    await arrow.click();
    await list.getByRole('button', { name: /Majestic Café/ }).click();
    await expect(box).toHaveValue('Majestic Café');
    await expect(list).toHaveCount(0);
  });

  test(`${name}: typing works in the same box, and finds saved places`, async ({ page }) => {
    const f = await open(page);
    const box = f.getByRole('textbox', { name: 'Place', exact: true });
    // One place box, with room for a name.
    await expect(f.getByLabel('From your places')).toHaveCount(0);
    expect((await box.boundingBox())!.width).toBeGreaterThan(230);
    await box.fill('majes');
    await f.locator('.qs-matches').getByRole('button', { name: /Majestic Café/ }).click();
    await expect(box).toHaveValue('Majestic Café');
    await expect(f.locator('.qs-matches')).toHaveCount(0);
    await box.fill('Corner bakery');
    await expect(box).toHaveValue('Corner bakery');
  });
}
