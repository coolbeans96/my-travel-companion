import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';
const popup = (page: Page) => page.locator('.leaflet-popup');
const me = (page: Page) => page.locator('.mk-me');
const expand = (page: Page) => page.getByRole('button', { name: 'Expand map' });
const close = (page: Page) => page.getByRole('button', { name: 'Close map', exact: true });
const nearMe = (page: Page) => page.getByRole('button', { name: 'Near me' });
const LISBON = { latitude: 38.7105, longitude: -9.1405 };

async function placesMap(page: Page) {
  await addDemo(page);
  await page.goto('./' + T + 'places');
  await page.getByRole('group', { name: 'Show', exact: true }).getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.locator('.mk-place').first()).toBeVisible();
}

const pin = (page: Page, name: string) => page.locator(`.mk-place[title="${name}"]`);
/** Where a pin is on the screen, rounded: changes when the map moves or zooms. */
const spot = async (page: Page, name: string) => { const b = (await pin(page, name).boundingBox())!; return [Math.round(b.x), Math.round(b.y)]; };
const filter = (page: Page) => page.getByRole('button', { name: /^Filter/ });
const kinds = (page: Page) => page.getByRole('group', { name: 'Show on map' });
/** Zoom in on a pin until it touches no other. */
async function zoomTo(page: Page, name: string, times = 3) {
  for (let i = 0; i < times; i++) {
    const [x, y] = await spot(page, name);
    // Next to the pin, not on it.
    await page.mouse.dblclick(x - 6, y - 6);
    await page.waitForTimeout(600);
  }
}

test('Places: pins on top of each other open a list, and a name in it opens that place', async ({ page }) => {
  const errs = watchErrors(page);
  await placesMap(page);
  await pin(page, 'MAAT museum').dispatchEvent('click');
  const items = popup(page).locator('.pp-item');
  await expect(items.filter({ hasText: 'MAAT museum' })).toHaveCount(1);
  const n = await items.count();
  expect(n).toBeGreaterThan(1);
  await expect(popup(page)).toContainText(`${n} here`);
  await expect(page.locator('.pl-sel')).toHaveCount(0);
  for (const b of await items.all()) expect(Math.round((await b.boundingBox())!.height)).toBeGreaterThanOrEqual(44);

  await items.filter({ hasText: 'MAAT museum' }).click();
  await expect(popup(page).getByRole('link', { name: 'Directions' })).toBeVisible();
  await expect(items).toHaveCount(0);
  await expect(page.locator('.pl-sel')).toContainText('MAAT museum');
  await expect(pin(page, 'MAAT museum').locator('span')).toHaveAttribute('style', /#c8302a/);
  await page.waitForTimeout(400);
  await expect(popup(page)).toHaveCount(1);

  await popup(page).getByRole('button', { name: `All ${n} here` }).click();
  await expect(items).toHaveCount(n);
  const [box, map] = [(await popup(page).boundingBox())!, (await page.locator('.map-view').boundingBox())!];
  expect(box.x).toBeGreaterThanOrEqual(map.x);
  expect(box.y).toBeGreaterThanOrEqual(map.y);
  await errs.check();
});

test('Places: several types at once, and the map stays where it was zoomed to', async ({ page }) => {
  const errs = watchErrors(page);
  await placesMap(page);
  // One control for types at a time: the row belongs to the list.
  await expect(page.getByRole('group', { name: 'Type' })).toHaveCount(0);
  await zoomTo(page, 'MAAT museum');
  // On its own now: its box opens straight away.
  await pin(page, 'MAAT museum').click();
  await expect(popup(page).getByRole('link', { name: 'Directions' })).toBeVisible();
  await page.waitForTimeout(500);
  const at = await spot(page, 'MAAT museum');
  await filter(page).click();
  await kinds(page).getByLabel('Food').uncheck();
  await expect(pin(page, 'Time Out Market Lisboa')).toHaveCount(0);
  await kinds(page).getByLabel('Shops').uncheck();
  await expect(pin(page, 'A Vida Portuguesa')).toHaveCount(0);
  await expect(filter(page)).toHaveAccessibleName('Filter: 2 hidden');
  await expect(popup(page)).toHaveCount(1);
  expect(await spot(page, 'MAAT museum')).toEqual(at);
  await kinds(page).getByLabel('Food').check();
  await expect(pin(page, 'Time Out Market Lisboa')).toHaveCount(1);
  expect(await spot(page, 'MAAT museum')).toEqual(at);
  // Everything off: the map stays, and so does the way back.
  for (const b of await kinds(page).getByRole('checkbox').all()) await b.uncheck();
  await expect(page.locator('.mk-place')).toHaveCount(0);
  await expect(popup(page)).toHaveCount(0);
  await kinds(page).getByLabel('Sights').check();
  await expect(pin(page, 'MAAT museum')).toHaveCount(1);
  expect(await spot(page, 'MAAT museum')).toEqual(at);
  await errs.check();
});

test('Places: a type chosen in the list stays chosen on the map, and back', async ({ page }) => {
  await placesMap(page);
  const map = page.getByRole('group', { name: 'Show', exact: true }).getByRole('button', { name: 'Map', exact: true });
  const food = page.getByRole('group', { name: 'Type' }).getByRole('button', { name: /^Food/ });
  await map.click();
  await food.click();
  await map.click();
  await expect(pin(page, 'Time Out Market Lisboa')).toHaveCount(1);
  await expect(pin(page, 'MAAT museum')).toHaveCount(0);
  await map.click();
  await expect(food).toHaveAttribute('aria-pressed', 'true');
});

test('Plan: another day moves the map to that day', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/1');
  const inView = () => page.evaluate(() => {
    const v = document.querySelector('.map-view')!.getBoundingClientRect();
    const all = [...document.querySelectorAll('.mk-stop')].map((e) => e.getBoundingClientRect());
    return all.length > 0 && all.every((r) => r.left >= v.left - 15 && r.right <= v.right + 15 && r.top >= v.top - 15 && r.bottom <= v.bottom + 15);
  });
  await expect.poll(inView).toBe(true);
  await page.evaluate((h) => { location.hash = h; }, T + 'itinerary/5');
  await expect.poll(inView).toBe(true);
});

for (const tab of ['itinerary', 'itinerary/1', 'places', 'today']) {
  test(`Expand and Back: ${tab}`, async ({ page }) => {
    const errs = watchErrors(page);
    if (tab === 'places') await placesMap(page);
    else {
      await addDemo(page);
      await page.goto('./' + T + tab);
      if (tab === 'today') await page.getByRole('button', { name: 'Start the demo now' }).click();
    }
    await expect(page.locator('.leaflet-marker-icon').first()).toBeAttached();
    const address = page.url();
    const before = (await page.locator('.leaflet-container').boundingBox())!;
    await expand(page).click();
    const { width, height } = page.viewportSize()!;
    await expect.poll(async () => (await page.locator('.leaflet-container').boundingBox())!.height).toBe(height);
    expect((await page.locator('.leaflet-container').boundingBox())!.width).toBe(width);
    // Nothing of the page, such as the bottom bar, lies over it.
    const covered = await page.evaluate(() => [[5, 5], [innerWidth / 2, innerHeight / 2], [innerWidth / 2, innerHeight - 5], [5, innerHeight - 5]]
      .filter(([x, y]) => !document.elementFromPoint(x, y)?.closest('.tripmap')).length);
    expect(covered).toBe(0);
    await expect(close(page)).toBeFocused();
    await noSideScroll(page);
    await page.goBack();
    await expect(close(page)).toHaveCount(0);
    expect(page.url()).toBe(address);
    await expect.poll(async () => (await page.locator('.leaflet-container').boundingBox())!.height).toBe(before.height);
    // Close, tapped twice, goes back only once.
    await expand(page).click();
    await close(page).evaluate((b: HTMLElement) => { b.click(); b.click(); });
    await expect(expand(page)).toBeVisible();
    await page.waitForTimeout(300);
    expect(page.url()).toBe(address);
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('');
    await errs.check();
  });
}

test('the expanded day map keeps its filter', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/1');
  await expand(page).click();
  await page.getByRole('button', { name: /^Filter/ }).click();
  await page.getByRole('group', { name: 'Show on map' }).getByLabel('Stops').uncheck();
  await expect(page.locator('.mk-stop')).toHaveCount(0);
  await expect(close(page)).toBeVisible();
});

test('Near me: the dot shows, follows, and nothing is asked before the tap', async ({ page, context }) => {
  const errs = watchErrors(page);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(LISBON);
  await placesMap(page);
  await expect(me(page)).toHaveCount(0);
  await nearMe(page).click();
  await expect(me(page)).toBeVisible();
  const map = (await page.locator('.map-view').boundingBox())!;
  const inside = async () => {
    const b = (await me(page).boundingBox())!;
    return b.x > map.x && b.x < map.x + map.width && b.y > map.y && b.y < map.y + map.height;
  };
  await expect.poll(inside).toBe(true);
  await page.waitForTimeout(500);
  const was = (await me(page).boundingBox())!.x;
  await context.setGeolocation({ ...LISBON, longitude: LISBON.longitude + 0.001 });
  await expect.poll(async () => (await me(page).boundingBox())!.x).toBeGreaterThan(was);
  // Where you are is not kept anywhere.
  const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }) + location.href + JSON.stringify(history.state));
  expect(kept).not.toContain('38.71');
  await errs.check();
});

test('Near me: far from the trip, the map stays and says so', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 0, longitude: 0 });
  await placesMap(page);
  const pin = page.locator('.mk-place[title="MAAT museum"]');
  const was = await pin.boundingBox();
  await nearMe(page).click();
  await expect(page.getByText(/km from the nearest pin/)).toBeVisible();
  expect(await pin.boundingBox()).toEqual(was);
});

test('Near me: refused, it says what to do and can be tapped again', async ({ page, context }) => {
  const errs = watchErrors(page);
  await context.clearPermissions();
  await placesMap(page);
  await page.evaluate(() => {
    navigator.geolocation.watchPosition = (_ok, no) => { setTimeout(() => no?.({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError), 20); return 7; };
  });
  await nearMe(page).click();
  await expect(page.getByText(/Location is off for this app/)).toBeVisible();
  await expect(nearMe(page)).toBeEnabled();
  await expect(me(page)).toHaveCount(0);
  await errs.check();
});

test('the buttons on the maps are easy to tap and do not overlap, also on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/1');
  await expect(nearMe(page)).toBeVisible();
  const boxes = await page.locator('.map-view .roundbtn').evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().toJSON()));
  expect(boxes).toHaveLength(3);
  const view = (await page.locator('.map-view').boundingBox())!;
  for (const b of boxes) {
    expect(b.width).toBe(44);
    expect(b.top).toBeGreaterThanOrEqual(view.y);
    expect(b.bottom).toBeLessThanOrEqual(view.y + view.height);
    for (const o of boxes) if (o !== b) expect(b.right <= o.left || o.right <= b.left || b.bottom <= o.top || o.bottom <= b.top).toBe(true);
  }
});

test('Plan: the list of stacked pins fits on the low map of a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/1');
  await expect(page.locator('.leaflet-marker-icon.mk').first()).toBeAttached();
  for (const m of await page.locator('.leaflet-marker-icon.mk').all()) {
    await m.dispatchEvent('click');
    if (await page.locator('.pp-item').count()) break;
  }
  await expect(page.locator('.pp-item').first()).toBeVisible();
  await page.waitForTimeout(500);
  const [box, map] = [(await page.locator('.leaflet-popup-content-wrapper').boundingBox())!, (await page.locator('.map-view').boundingBox())!];
  expect(box.y).toBeGreaterThanOrEqual(map.y);
  expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height);
  expect(box.x).toBeGreaterThanOrEqual(map.x);
  expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width);
  await noSideScroll(page);
});

test('Places: searching moves the map to what was found', async ({ page }) => {
  const errs = watchErrors(page);
  await placesMap(page);
  const search = page.getByLabel('Search places');
  /** How far the pin is from the middle of the map. */
  const off = async (name: string) => {
    const [b, m] = [(await pin(page, name).boundingBox())!, (await page.locator('.map-view').boundingBox())!];
    return Math.round(Math.hypot(b.x + b.width / 2 - m.x - m.width / 2, b.y + b.height / 2 - m.y - m.height / 2));
  };
  await search.fill('maat');
  await expect(page.locator('.mk-place')).toHaveCount(1);
  await expect.poll(() => off('MAAT museum')).toBeLessThan(5);
  await expect(page.locator('.leaflet-tile-pane img[src*="org/15/"]').first()).toBeAttached();
  // Another search, from where the person has zoomed to.
  await zoomTo(page, 'MAAT museum', 1);
  await search.fill('vida portuguesa');
  await expect.poll(() => off('A Vida Portuguesa')).toBeLessThan(5);
  // Cleared: everything again.
  await search.fill('');
  await expect(page.locator('.mk-place')).toHaveCount(8);
  await expect.poll(() => page.evaluate(() => {
    const v = document.querySelector('.map-view')!.getBoundingClientRect();
    return [...document.querySelectorAll('.mk-place')].every((e) => { const r = e.getBoundingClientRect(); return r.right > v.left && r.left < v.right && r.bottom > v.top && r.top < v.bottom; });
  })).toBe(true);
  // Found, but its type is switched off: say so, with a way to show it.
  await filter(page).click();
  await kinds(page).getByLabel('Sights').uncheck();
  await search.fill('maat');
  await expect(page.getByText('Hidden by the filter.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all types' }).click();
  await expect.poll(() => off('MAAT museum')).toBeLessThan(5);
  await errs.check();
});
