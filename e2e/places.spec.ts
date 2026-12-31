import { expect, test, type Page } from '@playwright/test';
import { addDemo, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';
const rows = (page: Page) => page.locator('.pl-row:visible');
const names = (page: Page) => page.locator('.pl-row:visible .pl-main > a:first-child').allTextContents();
const type = (page: Page, name: string) => page.getByRole('group', { name: 'Type' }).getByRole('button', { name: new RegExp(`^${name}`) });
const show = (page: Page, name: string) => page.getByRole('group', { name: 'Show', exact: true }).getByRole('button', { name, exact: true });

/** The map is on to start with; most tests here are about the list on its own. */
async function open(page: Page, map = false) {
  await page.route(/nominatim/, (r) => r.fulfill({ json: [] }));
  await addDemo(page);
  await page.goto('./' + T + 'places');
  await expect(rows(page).first()).toBeVisible();
  const on = (await show(page, 'Map').getAttribute('aria-pressed')) === 'true';
  if (on !== map) await show(page, 'Map').click();
}

/** Make today a day of the trip. */
async function startDemo(page: Page) {
  await page.goto('./' + T + 'today');
  await page.getByRole('button', { name: 'Start the demo now' }).click();
  await expect(page.getByRole('heading', { name: /^Day 1: / })).toBeVisible();
  await page.goto('./' + T + 'places');
  await expect(show(page, 'Near today')).toBeVisible();
}

const storedPlace = (page: Page, name: string) => page.evaluate(async (n) => {
  const db = await new Promise<IDBDatabase>(async (ok) => { const r = indexedDB.open((await indexedDB.databases())[0].name!); r.onsuccess = () => ok(r.result); });
  const all = await new Promise<any[]>((ok) => { const r = db.transaction('trips').objectStore('trips').getAll(); r.onsuccess = () => ok(r.result); });
  db.close();
  return all.find((t) => t.id === 'demo-lisbon-porto').places.find((p: any) => p.name === n);
}, name);

test('places show without scrolling, and every row of buttons lines up', async ({ page }) => {
  const errs = watchErrors(page);
  for (const [width, height, least] of [[384, 670, 2], [320, 568, 0]]) {
    await page.setViewportSize({ width, height });
    await open(page);
    if (width === 384) await startDemo(page);
    const nav = (await page.locator('.bottombar').boundingBox())!;
    let seen = 0;
    for (const b of await rows(page).all()) {
      const box = (await b.boundingBox())!;
      if (box.y + box.height <= nav.y) seen++;
    }
    expect(seen).toBeGreaterThanOrEqual(least);
    const edges = await page.evaluate(() => ['.pl-hero', '.pl-kinds', '.pl-show', '.pl-list'].map((s) => {
      const r = document.querySelector(s)!.getBoundingClientRect();
      return [Math.round(r.left), Math.round(r.right)];
    }));
    for (const e of edges) expect(e).toEqual(edges[0]);
    for (const group of ['.pl-kinds', '.pl-show']) {
      const sizes = await page.locator(`${group} > button`).evaluateAll((bs) => bs.map((b) => {
        const r = b.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), cut: b.scrollWidth > b.clientWidth };
      }));
      for (const s of sizes) {
        expect(Math.abs(s.w - sizes[0].w)).toBeLessThanOrEqual(1);
        expect([s.h, s.top]).toEqual([sizes[0].h, sizes[0].top]);
        expect(s.h).toBeGreaterThanOrEqual(44);
        expect(s.cut).toBe(false);
      }
    }
    // Search and Import share one row.
    const tools = await page.locator('.hd-tools > *').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; }));
    expect(tools).toHaveLength(2);
    expect(tools[0]).toEqual(tools[1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await expect(page.getByRole('group', { name: 'Type' }).getByRole('button')).toHaveCount(5);
  await errs.check();
});

test('type buttons filter, and a second tap shows everything again', async ({ page }) => {
  await open(page);
  const all = await rows(page).count();
  await type(page, 'Food').click();
  await expect(rows(page)).toHaveCount(4);
  await type(page, 'Food').click();
  await expect(rows(page)).toHaveCount(all);
  await page.getByLabel('Search places').fill('belem');
  expect(await names(page)).toEqual(['MAAT museum']);
  await type(page, 'Shops').click();
  await page.getByRole('button', { name: 'Show all places' }).click();
  await expect(rows(page)).toHaveCount(all);
  await page.getByLabel('Visited MAAT museum').check();
  await expect(page.locator('.pl-hero')).toContainText('8 saved, 1 visited');
  await show(page, 'Not visited').click();
  await expect(rows(page)).toHaveCount(all - 1);
});

test('areas follow the days, and A to Z is one list that is remembered', async ({ page }) => {
  await open(page);
  const days = await page.locator('.pl-area').evaluateAll((as) => as.map((a) => Number(a.querySelector('.pl-days a')?.textContent?.match(/\d+/)?.[0] ?? 99)));
  expect(days).toEqual([...days].sort((a, b) => a - b));
  await page.getByLabel('Sort:').selectOption('name');
  const list = await names(page);
  expect(list).toEqual([...list].sort((a, b) => a.localeCompare(b)));
  await expect(page.locator('.pl-row', { hasText: 'MAAT museum' })).toContainText('Sight · Belém');
  await expect(page.getByRole('button', { name: 'Compact' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Sort:')).toHaveValue('name');
  expect(await names(page)).toEqual(list);
});

test('the Google Maps help shows only after tapping Import', async ({ page }) => {
  await open(page);
  await expect(page.getByText('Google Takeout')).toHaveCount(0);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const box = page.getByRole('dialog');
  await expect(box.getByText('Google Takeout')).toBeHidden();
  await box.getByText('How do I get that file?').click();
  await expect(box.getByText('Google Takeout')).toBeVisible();
  const choosing = page.waitForEvent('filechooser');
  await box.getByRole('button', { name: 'Choose file' }).click();
  await (await choosing).setFiles({ name: 'Want to go.csv', mimeType: 'text/csv', buffer: Buffer.from('Title,Note,URL\nCorner café,Cash only,\n') });
  await expect(page.getByRole('status')).toContainText('Added 1 place');
  await expect(page.locator('.pl-row', { hasText: 'Corner café' })).toContainText('Cash only');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await box.getByRole('button', { name: 'Cancel' }).click();
  await expect(box).toHaveCount(0);
});

test('the map is on to start with, and the list is below it', async ({ page }) => {
  const errs = watchErrors(page);
  await page.setViewportSize({ width: 384, height: 670 });
  // Switched off in an older version: starts with the map all the same.
  await page.addInitScript(() => localStorage.setItem('tc.plmap2', 'off'));
  await addDemo(page);
  await page.goto('./' + T + 'places');
  await expect(show(page, 'Map')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.mk-place')).toHaveCount(8);
  await expect(rows(page)).toHaveCount(8);
  const map = (await page.locator('.map-view').boundingBox())!;
  const first = (await page.locator('.pl-area').first().boundingBox())!;
  expect(map.height).toBe(360);
  expect(first.y).toBeGreaterThanOrEqual(map.y + map.height);
  // Sorting, folding and searching work the same as without the map.
  await page.getByRole('button', { name: 'Compact' }).click();
  await expect(rows(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand', exact: true }).click();
  await page.getByLabel('Sort:').selectOption('name');
  const list = await names(page);
  expect(list).toHaveLength(8);
  expect(list).toEqual([...list].sort((a, b) => a.localeCompare(b)));
  await page.getByLabel('Search places').fill('maat');
  expect(await names(page)).toEqual(['MAAT museum']);
  await page.getByLabel('Search places').fill('');
  // Switched off here, it stays off.
  await show(page, 'Map').click();
  await expect(page.locator('.tripmap')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(8);
  await page.reload();
  await expect(rows(page)).toHaveCount(8);
  await expect(page.locator('.tripmap')).toHaveCount(0);
  await errs.check();
});

test('the filter on the map also filters the list below it', async ({ page }) => {
  await open(page, true);
  // Folded areas with a match open while filtering, as with the row of types.
  await page.getByRole('button', { name: 'Compact' }).click();
  await page.getByRole('button', { name: 'Filter' }).click();
  const on = page.getByRole('group', { name: 'Show on map' });
  await on.getByLabel('Sights').uncheck();
  await expect(rows(page).first()).toBeVisible();
  expect(await names(page)).not.toContain('MAAT museum');
  expect(await names(page)).toContain('Time Out Market Lisboa');
  for (const b of await on.getByRole('checkbox').all()) await b.uncheck();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByText('Hidden by the filter.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all types' }).click();
  await expect(page.locator('.mk-place')).toHaveCount(8);
});

test('with the map on, the type buttons and the filter on the map work as one', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page, true);
  const on = page.getByRole('group', { name: 'Show on map' });
  const pressed = page.getByRole('group', { name: 'Type' }).locator('[aria-pressed="true"]');
  await type(page, 'Food').click();
  await expect(rows(page)).toHaveCount(4);
  await expect(page.locator('.mk-place')).toHaveCount(4);
  await expect(pressed).toHaveCount(1);
  // The filter shows the same choice, and can add a second type.
  await page.getByRole('button', { name: /^Filter/ }).click();
  await expect(on.getByLabel('Food')).toBeChecked();
  await expect(on.getByLabel('Sights')).not.toBeChecked();
  await on.getByLabel('Sights').check();
  await expect(pressed).toHaveCount(2);
  await expect(type(page, 'Sights')).toHaveAttribute('aria-pressed', 'true');
  const two = await rows(page).count();
  expect(two).toBeGreaterThan(4);
  await expect(page.locator('.mk-place')).toHaveCount(two);
  // Both stay chosen without the map.
  await show(page, 'Map').click();
  await expect(rows(page)).toHaveCount(two);
  await expect(pressed).toHaveCount(2);
  // A button goes to its type alone; a second tap shows everything.
  await type(page, 'Sights').click();
  await expect(pressed).toHaveCount(1);
  expect(await names(page)).toContain('MAAT museum');
  expect(await names(page)).not.toContain('Time Out Market Lisboa');
  await type(page, 'Sights').click();
  await expect(rows(page)).toHaveCount(8);
  await expect(pressed).toHaveCount(0);
  await errs.check();
});

test('tapping a pin shows the place below the map', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page, true);
  const sel = page.locator('.pl-sel .pl-row');
  await expect(sel).toHaveCount(0);
  const pin = page.locator('.mk-place[title="MAAT museum"]');
  await pin.dispatchEvent('click');
  // It touches others at this zoom, so there is a list first.
  await page.locator('.pp-item', { hasText: 'MAAT museum' }).click();
  await expect(sel).toHaveCount(1);
  await expect(sel).toContainText('MAAT museum');
  await expect(sel.getByRole('link', { name: 'Directions' })).toHaveAttribute('href', /google/);
  await sel.getByLabel('Visited MAAT museum').check();
  await expect(sel.getByLabel('Visited MAAT museum')).toBeChecked();
  // The same place in the list follows.
  await expect(page.locator('.pl-area').getByLabel('Visited MAAT museum')).toBeChecked();
  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('group', { name: 'Show on map' }).getByLabel('Sights').uncheck();
  await expect(sel).toHaveCount(0);
  await type(page, 'Food').click();
  await expect(rows(page)).toHaveCount(4);
  await errs.check();
});

test('Others: chosen in the form, saved so older versions keep it, and shown by day', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page);
  await expect(type(page, 'Others')).toBeDisabled();
  await page.getByRole('button', { name: 'Edit MAAT museum' }).click();
  await page.getByLabel('Category').selectOption({ label: '📌 Others' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.pl-row', { hasText: 'MAAT museum' })).toContainText('Other');
  expect(await storedPlace(page, 'MAAT museum')).toMatchObject({ category: 'sight', tags: 'type:other' });
  await type(page, 'Others').click();
  expect(await names(page)).toEqual(['MAAT museum']);
  await type(page, 'Sights').click();
  expect(await names(page)).not.toContain('MAAT museum');

  await page.goto('./' + T + 'itinerary/3');
  await expect(page.getByRole('heading', { name: 'Others (1)' })).toBeAttached();

  await page.goto('./' + T + 'places');
  await page.getByRole('button', { name: 'Edit MAAT museum' }).click();
  await expect(page.getByLabel('Category')).toHaveValue('other');
  await page.getByLabel('Category').selectOption('shop');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(type(page, 'Others')).toBeDisabled();
  expect(await storedPlace(page, 'MAAT museum')).toMatchObject({ category: 'shop', tags: '' });
  await errs.check();
});

test('during the trip, Near today shows only the areas of the day', async ({ page }) => {
  await open(page);
  await startDemo(page);
  await show(page, 'Near today').click();
  const heads = page.locator('.pl-area .pl-days a.now');
  expect(await heads.count()).toBe(await page.locator('.pl-area').count());
  await expect(heads.first()).toHaveText('Today, Day 1');
});

test('with the map on, places with no pin can be found and pinned', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Add place' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Hidden bar');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Later' }).click();
  await show(page, 'Map').click();
  const off = page.locator('.pl-off .pl-row:visible');
  await expect(off).toHaveCount(0);
  await page.getByText('1 not on the map').click();
  await expect(off).toContainText('Hidden bar');
  await page.getByText('1 not on the map').click();
  // With no pins at all the list still has it, once.
  await page.getByLabel('Search places').fill('hidden');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('Hidden bar');
  await expect(rows(page).getByRole('button', { name: /pin/i })).toBeVisible();
});

test('Back takes the Import pop-up away, and nothing is imported', async ({ page }) => {
  await open(page);
  await page.evaluate((h) => { location.hash = h; }, T + 'shopping');
  await page.evaluate((h) => { location.hash = h; }, T + 'places');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Shopping', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
