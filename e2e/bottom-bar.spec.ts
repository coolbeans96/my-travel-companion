import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

const T = './#/trip/demo-lisbon-porto/';
const bar = (page: Page) => page.locator('.bottombar');
const ALL = ['Today', 'Plan', 'Bookings', 'Expenses', 'Places', 'Shopping', 'Packing', 'Phrases', 'Settings'];
const item = (page: Page, name: string) => bar(page).locator('a').filter({ hasText: name });

/** Of each tab in the bar: its icon's colour, contrast with the bar, and whether it has a shape behind it. */
const looks = (page: Page) => bar(page).evaluate((nav) => {
  const px = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgb = (c: string) => { px.clearRect(0, 0, 1, 1); px.fillStyle = c; px.fillRect(0, 0, 1, 1); return [...px.getImageData(0, 0, 1, 1).data]; };
  const lum = (c: string) => { const [r, g, b] = rgb(c).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const back = lum(getComputedStyle(nav).backgroundColor);
  return [...nav.querySelectorAll('.ic')].map((e) => {
    const s = getComputedStyle(e);
    const l = lum(s.color);
    return { name: e.parentElement!.textContent!.trim(), svg: !!e.querySelector('svg'), color: s.color, contrast: (Math.max(l, back) + 0.05) / (Math.min(l, back) + 0.05), shape: rgb(s.backgroundColor)[3] > 0 };
  });
});

for (const colorScheme of ['dark', 'light'] as const)
  test(`every tab has its own coloured icon, and a shape marks where you are (${colorScheme})`, async ({ page }) => {
    const errs = watchErrors(page);
    await page.emulateMedia({ colorScheme });
    await addDemo(page);
    for (const [tab, name] of [['today', 'Today'], ['itinerary/2', 'Plan'], ['bookings', 'Bookings'], ['packing', 'Packing'], ['settings', 'Settings']]) {
      await page.goto(T + tab);
      await expect(item(page, name)).toHaveAttribute('aria-current', 'page');
      const all = await looks(page);
      expect(all.map((x) => x.name)).toEqual(ALL);
      expect(all.filter((x) => x.shape).map((x) => x.name)).toEqual([name]);
      expect(all.every((x) => x.svg)).toBe(true);
      expect(new Set(all.map((x) => x.color)).size).toBe(9);
      for (const x of all) expect(x.contrast, x.name).toBeGreaterThan(3);
    }
    await errs.check();
  });

/** How much of each tab can be seen, 0 to 1, clear of the arrows; and how far the bar has slid. */
const seen = (page: Page) => bar(page).evaluate((nav) => {
  const row = nav.querySelector('.bb-row')!;
  const edge = (c: string, side: 'left' | 'right', none: number) => nav.querySelector(c)?.getBoundingClientRect()[side] ?? none;
  const from = edge('.bb-go.left', 'right', 0), to = edge('.bb-go.right', 'left', innerWidth);
  return {
    at: row.scrollLeft,
    part: Object.fromEntries([...row.children].map((e) => {
      // The icon's shape, which is what must not be covered.
      const r = e.querySelector('.ic')!.getBoundingClientRect();
      return [e.textContent!.trim(), Math.max(0, Math.min(r.right, to) - Math.max(r.left, from)) / r.width];
    })),
  };
});
const arrow = (page: Page, side: 'left' | 'right') => bar(page).locator('.bb-go.' + side);

test('an arrow shows where there is more, and tapping it slides the bar', async ({ page }) => {
  await addDemo(page);
  await page.goto(T + 'bookings');
  const s = await seen(page);
  for (const n of ALL.slice(0, 5)) expect(s.part[n], n).toBeGreaterThan(0.95);
  await expect(arrow(page, 'right')).toBeVisible();
  await expect(arrow(page, 'left')).toHaveCount(0);
  const box = (await arrow(page, 'right').boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(40);
  expect(box.height).toBeGreaterThanOrEqual(60);
  await arrow(page, 'right').tap();
  // The other end: the last tabs, and only the way back.
  await expect(arrow(page, 'right')).toHaveCount(0);
  await expect(arrow(page, 'left')).toBeVisible();
  const end = await seen(page);
  for (const n of ALL.slice(5)) expect(end.part[n], n).toBeGreaterThan(0.95);
  await expect(page).toHaveURL(/\/bookings$/);
  await arrow(page, 'left').tap();
  await expect(arrow(page, 'left')).toHaveCount(0);
  await expect.poll(async () => (await seen(page)).at).toBeLessThan(5);
  await noSideScroll(page);
});

test('on a tablet everything fits, so there are no arrows', async ({ page }) => {
  await page.setViewportSize({ width: 758, height: 900 });
  await addDemo(page);
  await page.goto(T + 'bookings');
  await expect(item(page, 'Settings')).toBeVisible();
  await expect(bar(page).locator('.bb-go')).toHaveCount(0);
});

test('swiping the bar moves only the bar, then one tap opens a section', async ({ page }) => {
  await addDemo(page);
  await page.goto(T + 'bookings');
  const b = (await bar(page).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const y = Math.round(b.y + 30);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 330, y }] });
  for (let x = 320; x >= 80; x -= 12) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => (await seen(page)).part.Packing).toBeGreaterThan(0.95);
  await expect(page).toHaveURL(/\/bookings$/);
  expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
  // Let it stop gliding first.
  await page.waitForTimeout(600);
  const at = (await seen(page)).at;
  await item(page, 'Packing').tap();
  await expect(page).toHaveURL(/\/packing$/);
  await expect(item(page, 'Packing')).toHaveAttribute('aria-current', 'page');
  // Already in view: the bar stays put under your thumb.
  await page.waitForTimeout(400);
  expect(Math.abs((await seen(page)).at - at)).toBeLessThan(40);
});

test('the tab you are on is always in view, however you got there', async ({ page }) => {
  await addDemo(page);
  for (const [tab, name] of [['places', 'Places'], ['shopping', 'Shopping'], ['packing', 'Packing'], ['phrases', 'Phrases'], ['expenses', 'Expenses'], ['itinerary/1', 'Plan']]) {
    await page.goto(T + tab);
    await expect.poll(async () => (await seen(page)).part[name], name).toBeGreaterThan(0.95);
  }
  await page.goto(T + 'settings');
  await expect.poll(async () => (await seen(page)).part.Settings).toBeGreaterThan(0.95);
  await page.reload();
  await expect.poll(async () => (await seen(page)).part.Settings).toBeGreaterThan(0.95);
  await page.evaluate((h) => { location.hash = h; }, T.slice(2) + 'today');
  await expect.poll(async () => (await seen(page)).part.Today).toBeGreaterThan(0.95);
  await page.goBack();
  await expect.poll(async () => (await seen(page)).part.Settings).toBeGreaterThan(0.95);
});

test('the Save bar of a form sits right on top of the bottom bar', async ({ page }) => {
  await addDemo(page);
  await page.goto(T + 'expenses/new');
  const save = (await page.locator('.sticky-save').boundingBox())!;
  const b = (await bar(page).boundingBox())!;
  expect(Math.abs(save.y + save.height - b.y)).toBeLessThanOrEqual(1);
});

test('fits a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await addDemo(page);
  await page.goto(T + 'bookings');
  await expect(item(page, 'Bookings')).toBeVisible();
  await noSideScroll(page);
  const cut = await bar(page).locator('a').evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  expect(cut).toEqual([]);
});
