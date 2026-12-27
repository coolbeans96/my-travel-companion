import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

/** The Plan tab: the summary card, the row of buttons, pasted shares and Back in the stop form. Demo trip only. */
test.use({ serviceWorkers: 'block', viewport: { width: 384, height: 687 }, colorScheme: 'dark' });
const SHARE = 'Pastelaria Modelo\nRua Nova 12, 1200-001 Lisboa\nhttps://maps.app.goo.gl/abc123';
let lookups: string[];
let errs: ReturnType<typeof watchErrors>;
test.beforeEach(async ({ page, context }) => {
  lookups = [];
  await context.route((u) => u.hostname !== 'localhost', (r) => {
    const u = new URL(r.request().url());
    if (!u.hostname.includes('nominatim')) return r.abort();
    const q = u.searchParams.get('q') ?? '';
    lookups.push(q);
    return r.fulfill({ json: q.startsWith('Rua Nova 12') ? [{ lat: '38.7123', lon: '-9.1412', display_name: q }] : [] });
  });
  errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./#/trip/demo-lisbon-porto/bookings');
  await page.goto('./#/trip/demo-lisbon-porto/itinerary/2');
  await expect(page.locator('li.stop').first()).toBeVisible();
});
test.afterEach(() => errs.check());

const days = (page: Page) => page.evaluate(() => new Promise<any>((resolve, reject) => {
  const open = indexedDB.open('travel-companion');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const all = open.result.transaction('trips').objectStore('trips').getAll();
    all.onsuccess = () => { open.result.close(); resolve(all.result[0].days); };
  };
}));
const form = (page: Page) => page.locator('form.qstop');
const link = (page: Page) => form(page).getByLabel('Google Maps share or link');
const place = (page: Page) => form(page).getByLabel('Place', { exact: true });
const lefts = (page: Page, sel: string) => page.locator(sel).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)]; }));

test('the summary card is open on every day you open, and folds', async ({ page }) => {
  const stay = page.locator('.dayhero').getByText(/^Stay:/);
  await expect(stay).toBeVisible();
  await page.getByRole('button', { name: /^Summary of Day 2/ }).click();
  await expect(stay).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^Day 2: / })).toBeVisible();
  expect((await page.locator('.dayhero').boundingBox())!.height).toBeLessThan(125);
  await page.getByRole('button', { name: /^Summary of Day 2/ }).click();
  await expect(stay).toBeVisible();
  await page.getByRole('button', { name: /^Summary of Day 2/ }).click();
  await page.getByRole('button', { name: /^Day 3,/ }).click();
  await expect(page.getByRole('button', { name: /^Summary of Day 3/ })).toBeVisible();
  await page.getByRole('button', { name: /^Day 2,/ }).click();
  await expect(stay).toBeVisible();
});

for (const width of [320, 384]) {
  test(`${width} px: Edit day, map and Compact stay in one even row`, async ({ page }) => {
    await page.setViewportSize({ width, height: 687 });
    const even = async () => {
      const b = await lefts(page, '.daybtns button');
      expect(b).toHaveLength(3);
      expect(new Set(b.map((x) => x[1])).size).toBe(1);
      expect(Math.max(...b.map((x) => x[2])) - Math.min(...b.map((x) => x[2]))).toBeLessThanOrEqual(1);
      const h = await page.locator('.daybtns button').evaluateAll((els) => els.map((e) => e.clientHeight));
      expect(Math.max(...h)).toBeLessThan(50);
    };
    await even();
    await page.getByRole('button', { name: 'Compact' }).click();
    await page.getByRole('button', { name: 'Hide map' }).click();
    await expect(page.getByRole('button', { name: 'Show map' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expand' })).toBeVisible();
    await even();
    await noSideScroll(page);
  });
}

test('the map’s filter list stays on the lower map', async ({ page }) => {
  await page.getByRole('button', { name: 'Filter' }).click();
  const [list, map] = [(await page.locator('.pinopts').boundingBox())!, (await page.locator('.pinmap').boundingBox())!];
  expect(map.height).toBeLessThan(230);
  expect(list.y).toBeGreaterThanOrEqual(map.y);
  expect(list.x).toBeGreaterThanOrEqual(map.x);
});

test('the stop form uses the full width, with even buttons', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit Castelo de São Jorge' }).click();
  expect((await form(page).boundingBox())!.width).toBe(352);
  const b = await lefts(page, '.qstop .formbtns button');
  expect(b).toHaveLength(3);
  expect(new Set(b.map((x) => x[1])).size).toBe(1);
  await noSideScroll(page);
});

test('a pasted share names a new stop, and pins it by its address', async ({ page }) => {
  await page.getByRole('button', { name: '+ Add a stop' }).click();
  await link(page).fill(SHARE);
  await expect(place(page)).toHaveValue('Pastelaria Modelo');
  await form(page).getByRole('button', { name: 'Add stop' }).click();
  await expect(form(page)).toHaveCount(0);
  const stop = async () => (await days(page))[1].stops.find((s: any) => s.name === 'Pastelaria Modelo');
  await expect.poll(async () => (await stop())?.geo?.lat, { timeout: 15000 }).toBe(38.7123);
  expect((await stop()).mapQuery).toBe('https://maps.app.goo.gl/abc123');
  expect(lookups[0]).toContain('Rua Nova 12');
});

test('a pasted share keeps a stop’s own name, in both forms', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit Lunch in Alfama' }).click();
  await link(page).fill(SHARE);
  await expect(place(page)).toHaveValue('Lunch in Alfama');
  await form(page).getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Edit day' }).click();
  const card = page.locator('.ed-stop').nth(2);
  await card.getByLabel('Google Maps share or link').fill(SHARE);
  await expect(card.getByLabel('Place', { exact: true })).toHaveValue('Lunch in Alfama');
  await page.getByRole('button', { name: 'Save day' }).click();
  await expect.poll(async () => (await days(page))[1].stops[2].geo?.lat, { timeout: 15000 }).toBe(38.7123);
  expect((await days(page))[1].stops[2]).toMatchObject({ name: 'Lunch in Alfama', mapQuery: 'https://maps.app.goo.gl/abc123' });
});

test('Edit day: a pasted share names a new stop', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit day' }).click();
  await page.getByRole('button', { name: 'Add stop' }).click();
  const card = page.locator('.ed-stop').last();
  await card.getByLabel('Google Maps share or link').fill(SHARE);
  await expect(card.getByLabel('Place', { exact: true })).toHaveValue('Pastelaria Modelo');
});

test('Edit day: typed travel details start closed but still show, and buttons line up', async ({ page }) => {
  const before = (await days(page))[1];
  await page.getByRole('button', { name: 'Edit day' }).click();
  await expect(page.getByLabel('How long').first()).toBeHidden();
  await expect(page.locator('.ed-leg').first()).toContainText('Walk');
  await expect(page.locator('.ed-leg').first()).toContainText('10 min');
  const b = await lefts(page, '.ed-stop:first-child .ed-move > *');
  expect(b.slice(0, 4).every((x) => x[1] === b[0][1] && Math.abs(x[2] - b[0][2]) <= 1)).toBe(true);
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Save day' }).click();
  await expect(page.locator('form.editor')).toHaveCount(0);
  expect((await days(page))[1]).toEqual(before);
});

test('Back asks before losing a half-typed stop', async ({ page }) => {
  await page.getByRole('button', { name: '+ Add a stop' }).click();
  await place(page).fill('Corner bakery');
  await page.goBack();
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('Leave without saving?');
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/itinerary\/2$/);
  await expect(place(page)).toHaveValue('Corner bakery');
  await page.goBack();
  await ask.getByRole('button', { name: 'Leave without saving' }).click();
  await expect(page).toHaveURL(/bookings$/);
});

test('Back leaves at once when nothing was typed', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit Lunch in Alfama' }).click();
  await page.goBack();
  await expect(page).toHaveURL(/bookings$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

const SECOND = 'Cafe Bravo\nRua Velha 5, Lisboa\nhttps://maps.app.goo.gl/second';
const AT = 'https://www.google.com/maps/place/X/@38.5,-9.5,17z';
const addPin = async (page: Page, within: ReturnType<Page['locator']>) => {
  await within.getByRole('button', { name: /^(Move the pin|Add the pin yourself)$/ }).click();
  await page.getByLabel('Map position').fill('38.6, -9.2');
  await page.getByRole('dialog').getByRole('button', { name: 'Add pin' }).click();
};
const card = (page: Page, k: number) => page.locator('.ed-stop').nth(k);
const cardLink = (page: Page, k: number) => card(page, k).getByLabel('Google Maps share or link');
const saveDayForm = async (page: Page) => {
  await page.getByRole('button', { name: 'Save day' }).click();
  await expect(page.locator('form.editor')).toHaveCount(0);
};

test('clearing the box before pasting another share still renames the stop', async ({ page }) => {
  await page.getByRole('button', { name: '+ Add a stop' }).click();
  await link(page).fill(SHARE);
  await link(page).fill('');
  await link(page).fill(SECOND);
  await expect(place(page)).toHaveValue('Cafe Bravo');
  await form(page).getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Edit day' }).click();
  await page.getByRole('button', { name: 'Add stop' }).click();
  await cardLink(page, 5).fill(SHARE);
  await cardLink(page, 5).fill('');
  await cardLink(page, 5).fill(SECOND);
  await expect(card(page, 5).getByLabel('Place', { exact: true })).toHaveValue('Cafe Bravo');
});

test('a pin added by hand survives typing in the link box and a first link', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit Lunch in Alfama' }).click();
  await addPin(page, form(page));
  await link(page).fill('x');
  await link(page).fill('');
  await expect(form(page)).toContainText('Pin added by you');
  await link(page).fill(SHARE);
  await expect(form(page)).toContainText('Pin added by you');
  await form(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form(page)).toHaveCount(0);
  expect((await days(page))[1].stops[2]).toMatchObject({ geo: { lat: 38.6, manual: true }, mapQuery: 'https://maps.app.goo.gl/abc123' });
});

test('Edit day: typing the name between two links never leaves the old pin on the new link', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit day' }).click();
  await cardLink(page, 2).fill('https://maps.app.goo.gl/first');
  await addPin(page, card(page, 2));
  await saveDayForm(page);
  expect((await days(page))[1].stops[2].geo).toMatchObject({ lat: 38.6, manual: true });
  await page.getByRole('button', { name: 'Edit day' }).click();
  const name = card(page, 2).getByLabel('Place', { exact: true });
  // Wrong link and back again: its own pin returns.
  await cardLink(page, 2).fill(SECOND);
  await name.fill('Lunch somewhere');
  await cardLink(page, 2).fill('https://maps.app.goo.gl/first');
  await expect(card(page, 2)).toContainText('On the map');
  await cardLink(page, 2).fill('');
  await name.fill('Lunch elsewhere');
  await cardLink(page, 2).fill(SHARE);
  await saveDayForm(page);
  await expect.poll(async () => (await days(page))[1].stops[2].geo?.lat, { timeout: 15000 }).toBe(38.7123);
});

test('Edit day: a stop with only a link is not dropped', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit day' }).click();
  await page.getByRole('button', { name: 'Add stop' }).click();
  await cardLink(page, 5).fill('https://maps.app.goo.gl/abc123');
  await page.getByRole('button', { name: 'Save day' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Every stop needs a place name' })).toBeVisible();
});

test('two shares added one after the other are both looked up; renaming keeps the pin', async ({ page }) => {
  for (const share of [SECOND, SHARE]) {
    await page.getByRole('button', { name: '+ Add a stop' }).click();
    await link(page).fill(share);
    await form(page).getByRole('button', { name: 'Add stop' }).click();
    await expect(form(page)).toHaveCount(0);
  }
  const stop = async (n: string) => (await days(page))[1].stops.find((s: any) => s.name === n);
  await expect.poll(async () => (await stop('Pastelaria Modelo'))?.geo?.lat, { timeout: 20000 }).toBe(38.7123);
  await page.getByRole('dialog').getByRole('button', { name: 'Later' }).click();
  const asked = lookups.length;
  await page.getByRole('button', { name: 'Edit Pastelaria Modelo' }).click();
  await place(page).fill('Breakfast');
  await form(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form(page)).toHaveCount(0);
  expect((await stop('Breakfast')).geo).toMatchObject({ lat: 38.7123, query: 'Breakfast' });
  await page.waitForTimeout(1500);
  expect(lookups.slice(asked).filter((q) => /Breakfast/.test(q))).toEqual([]);
});

test('taking off a link that held the position says so', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit Lunch in Alfama' }).click();
  await link(page).fill(AT);
  await form(page).getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Lunch in Alfama' }).click();
  await link(page).fill('');
  await expect(form(page)).not.toContainText('On the map');
});

for (const width of [320, 384]) {
  test(`${width} px: a time range can be read in both forms`, async ({ page }) => {
    await page.setViewportSize({ width, height: 687 });
    await page.evaluate(() => new Promise<void>((done) => {
      const open = indexedDB.open('travel-companion');
      open.onsuccess = () => {
        const store = open.result.transaction('trips', 'readwrite').objectStore('trips');
        const all = store.getAll();
        all.onsuccess = () => { all.result[0].days[1].stops[2].time = '17:00–18:30'; store.put(all.result[0]).onsuccess = () => { open.result.close(); done(); }; };
      };
    }));
    await page.reload();
    const fits = (sel: string) => page.locator(sel).evaluate((e) => e.scrollWidth <= e.clientWidth);
    await page.getByRole('button', { name: 'Edit Lunch in Alfama' }).click();
    expect(await fits('.qstop .tp-shown')).toBe(true);
    await page.getByRole('button', { name: 'Edit day' }).click();
    await expect(card(page, 2)).toBeVisible();
    expect(await card(page, 2).locator('.tp-shown').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await noSideScroll(page);
  });
}
