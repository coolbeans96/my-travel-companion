import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';

/** The demo trip starts the day after it is first opened: move the clock on to its fourth day. */
async function dayFour(page: Page) {
  await addDemo(page);
  await page.clock.setFixedTime(new Date(Date.now() + 4 * 86400000));
}

test('inside a trip the header is one slim bar that stays put', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  // The cover stays on the trip list.
  await page.goto('./#/');
  await expect(page.locator('a.open.has-cover').first()).toBeVisible();
  await page.goto('./' + T + 'itinerary/2');
  const bar = page.locator('.tripbar');
  await expect(bar.getByRole('heading', { level: 1, name: 'Lisbon and Porto (demo)' })).toBeVisible();
  await expect(bar.getByText(/ to \d+ \w+ \d{4}/)).toBeVisible();
  const before = (await bar.boundingBox())!;
  expect(before.height).toBeLessThanOrEqual(60);
  await page.evaluate(() => window.scrollTo(0, 900));
  await page.waitForTimeout(300);
  const after = (await bar.boundingBox())!;
  expect(after.y).toBe(0);
  expect(after.height).toBe(before.height);
  await page.setViewportSize({ width: 320, height: 640 });
  await noSideScroll(page);
  await bar.getByRole('link', { name: 'Back to trips' }).click();
  await expect(page.locator('a.open.has-cover').first()).toBeVisible();
  await errs.check();
});

test('while editing a day, the stop’s name sits below the bar, not under it', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/1');
  await page.getByRole('button', { name: 'Edit day' }).first().click();
  const card = page.locator('.ed-stop').nth(2);
  await card.getByLabel('Notes').evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 160));
  await page.waitForTimeout(300);
  const seen = await card.locator('.ed-title').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.left + 20, r.top + 3) === el;
  });
  expect(seen).toBe(true);
});

test('during the trip, finished bookings fold into Earlier', async ({ page }) => {
  const errs = watchErrors(page);
  await dayFour(page);
  await page.goto('./' + T + 'bookings');
  await page.reload();
  const past = page.locator('.bk', { hasText: 'XY101 to Lisbon' });
  const group = page.locator('details.fold', { hasText: 'Earlier' });
  await expect(group.locator('.fold-extra')).toHaveText('1 finished');
  await expect(past).toBeHidden();
  // Still going today, later on, for the whole trip, or past but never booked: all stay in view.
  for (const t of ['Example Hotel Baixa', 'XY202 home', 'Travel insurance', 'Fado dinner in Alfama']) {
    await expect(page.locator('.bk', { hasText: t })).toBeVisible();
  }
  await group.locator('summary').click();
  await expect(past).toBeVisible();
  await noSideScroll(page);
  await past.getByRole('button', { name: /^Edit / }).click();
  await expect(page.locator('form.editor').getByLabel('Name', { exact: true })).toBeInViewport();
  // A link straight to a finished booking opens it.
  await page.goto('./' + T + 'bookings/b-out');
  await expect(page.locator('form.editor').getByLabel('Name', { exact: true })).toHaveValue(/XY101/);
  // Rearranging still lists every booking.
  await page.goto('./' + T + 'bookings');
  await page.getByRole('button', { name: 'Rearrange' }).click();
  await expect(page.locator('.bk-arrange li')).toHaveCount(8);
  await errs.check();
});

test('before the trip there is no Earlier group', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  await expect(page.locator('.bk')).toHaveCount(8);
  await expect(page.locator('details.fold', { hasText: 'Earlier' })).toHaveCount(0);
});

test('expenses come before the cash exchange rates on a phone, and beside them on a wide screen', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'expenses');
  const list = page.locator('.ex-list');
  const rates = page.locator('form.rates');
  await expect(rates).toBeVisible();
  const [l, r] = [(await list.boundingBox())!, (await rates.boundingBox())!];
  expect(l.y + l.height).toBeLessThanOrEqual(r.y);
  await noSideScroll(page);
  await page.setViewportSize({ width: 1100, height: 900 });
  const [wl, wr] = [(await list.boundingBox())!, (await rates.boundingBox())!];
  expect(wr.x).toBeGreaterThan(wl.x + wl.width - 1);
  const side = (await page.locator('.ex-side').boundingBox())!;
  expect(wr.y - (side.y + side.height)).toBeLessThan(30);
});

test('a sent link has a general picture, and phones don’t save it for offline use', async ({ page, request }) => {
  await page.goto('./');
  const og = (p: string) => page.locator(`meta[property="og:${p}"]`).getAttribute('content');
  expect(await og('title')).toBe('My Travel Companion');
  const img = (await og('image'))!;
  expect(img).toBe('https://coolbeans96.github.io/my-travel-companion/link-preview.png');
  // An og:url could make a chat app swap an invite link for the plain address.
  await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);
  const res = await request.get('./link-preview.png');
  expect(res.headers()['content-type']).toBe('image/png');
  const png = await res.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(png.length).toBeLessThan(300_000);
  expect(readFileSync('dist/sw.js', 'utf8')).not.toContain('link-preview');
});
