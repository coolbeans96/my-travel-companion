import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

/** Choosing a saved place for a stop that is already in the plan. Demo trip only; no lookups online. */
test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ context }) => {
  await context.route((u) => u.hostname !== 'localhost', (r) => r.abort());
});

const DAY = './#/trip/demo-lisbon-porto/itinerary/1';
const CHIADO = 3;

/** The demo trip as saved on the phone; `tick` first ticks one of day 1's stops off. */
const saved = (page: Page, tick?: number) =>
  page.evaluate(
    (k) =>
      new Promise<any>((resolve, reject) => {
        const open = indexedDB.open('travel-companion');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const store = open.result.transaction('trips', 'readwrite').objectStore('trips');
          const all = store.getAll();
          all.onsuccess = () => {
            if (k !== undefined) { all.result[0].days[0].stops[k].done = true; store.put(all.result[0]); }
            open.result.close(); resolve(all.result[0]);
          };
          all.onerror = () => reject(all.error);
        };
      }),
    tick,
  );
const dayOne = async (page: Page) => (await saved(page)).days[0];

const form = (page: Page) => page.locator('form.qstop');
const place = (page: Page) => form(page).getByLabel('Place', { exact: true });
const matches = (page: Page) => form(page).locator('.qs-matches');
const edit = async (page: Page, name: string) => {
  await page.getByRole('button', { name: `Edit ${name}`, exact: true }).click();
  await expect(form(page)).toBeVisible();
};
const save = async (page: Page) => {
  await form(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form(page)).toHaveCount(0);
};

let errs: ReturnType<typeof watchErrors>;
test.beforeEach(async ({ page }) => {
  errs = watchErrors(page);
  await addDemo(page);
  await page.goto(DAY);
});
test.afterEach(() => errs.check());

test('editing a stop: pick a saved place from the list', async ({ page }) => {
  // The old stop has a link with a map position and is ticked off.
  await edit(page, 'Chiado');
  await form(page).getByLabel(/Google Maps share or link/).fill('https://www.google.com/maps/place/X/@38.5,-9.5,17z');
  await save(page);
  await saved(page, CHIADO);
  await page.reload();
  const before = await dayOne(page);
  expect(before.stops[CHIADO]).toMatchObject({ done: true, geo: { lat: 38.5 } });
  // A ticked stop is folded: open it to reach Edit.
  await page.getByRole('button', { name: 'Show details of Chiado' }).click();

  await edit(page, 'Chiado');
  await form(page).getByRole('button', { name: 'Choose from your list' }).click();
  const list = form(page).locator('.pb-list');
  // By type, with this day's areas first in each.
  await expect(list.locator('h4').first()).toContainText('Sights and activities');
  await expect(list.getByRole('region', { name: 'Food and drink' }).getByRole('button').first()).toContainText(/Manteigaria.*★/);
  await list.getByRole('button', { name: /Time Out Market/ }).click();
  await expect(place(page)).toHaveValue('Time Out Market Lisboa');
  await expect(form(page).getByLabel(/Google Maps share or link/)).toHaveValue('');
  await noSideScroll(page);
  await save(page);

  const after = await dayOne(page);
  expect(after.stops[CHIADO]).toEqual({
    ...before.stops[CHIADO],
    name: 'Time Out Market Lisboa',
    mapQuery: '',
    geo: { lat: 38.7069, lng: expect.any(Number), query: 'Time Out Market Lisboa', manual: true },
  });
  expect(after.legs).toEqual(before.legs);
});

test('editing a stop: type to find a saved place, with no list before typing', async ({ page }) => {
  const before = await dayOne(page);
  await edit(page, 'Chiado');
  await expect(matches(page)).toHaveCount(0);
  await place(page).fill('majestic cafe');
  await matches(page).getByRole('button', { name: /Majestic Café/ }).click();
  await expect(place(page)).toHaveValue('Majestic Café');
  await expect(matches(page)).toHaveCount(0);
  await save(page);
  const after = await dayOne(page);
  expect(after.stops[CHIADO]).toMatchObject({ name: 'Majestic Café', mapQuery: '', geo: { lat: 41.1471, manual: true } });
  expect(after.stops[CHIADO]).toMatchObject({ time: before.stops[CHIADO].time, notes: before.stops[CHIADO].notes });
  expect(after.legs).toEqual(before.legs);
});

test('editing a stop: the matches fit above a phone keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 400 });
  await edit(page, 'Chiado');
  await place(page).fill('ma');
  await expect(matches(page).getByRole('button').first()).toBeInViewport({ ratio: 1 });
  await expect(place(page)).toBeInViewport({ ratio: 1 });
  await noSideScroll(page);
});

test('editing a stop: a name that isn’t saved keeps the link and pin, as before', async ({ page }) => {
  const before = await dayOne(page);
  await edit(page, 'Chiado');
  await place(page).fill('Corner bakery');
  await expect(matches(page)).toHaveCount(0);
  await save(page);
  expect(await dayOne(page)).toEqual({ ...before, stops: before.stops.map((s: any, i: number) => (i === CHIADO ? { ...s, name: 'Corner bakery' } : s)) });
});

test('editing a stop: saving without changes changes nothing', async ({ page }) => {
  // Pinned from a link in Edit day: saving again used to rewrite its pin.
  await page.getByRole('button', { name: 'Edit day' }).first().click();
  await page.locator('.ed-stop').nth(CHIADO).getByLabel(/Google Maps share or link/).fill('https://www.google.com/maps/place/Some+Square/@38.5,-9.5,17z');
  await page.getByRole('button', { name: 'Save day' }).click();
  await expect(page.locator('form.editor')).toHaveCount(0);
  const before = await saved(page);
  await edit(page, 'Chiado');
  await save(page);
  expect(await saved(page)).toEqual(before);
});

test('editing a stop: after a pick, its own place can be put back', async ({ page }) => {
  const before = await dayOne(page);
  await edit(page, 'Chiado');
  await form(page).getByRole('button', { name: 'Choose from your list' }).click();
  await form(page).locator('.pb-list').getByRole('button', { name: /Time Out Market/ }).click();
  await form(page).getByRole('button', { name: 'Put “Chiado” back' }).click();
  await expect(place(page)).toHaveValue('Chiado');
  await save(page);
  expect(await dayOne(page)).toEqual(before);
});

test('Edit day: changing a stop to a saved place replaces the old link and pin', async ({ page }) => {
  await edit(page, 'Chiado');
  await form(page).getByLabel(/Google Maps share or link/).fill('https://www.google.com/maps/place/X/@38.5,-9.5,17z');
  await save(page);
  const before = await dayOne(page);
  await page.getByRole('button', { name: 'Edit day' }).first().click();
  await page.locator('.ed-stop').nth(CHIADO).getByLabel('Place').fill('Time Out Market Lisboa');
  await page.getByRole('button', { name: 'Save day' }).click();
  await expect(page.locator('form.editor')).toHaveCount(0);
  const after = await dayOne(page);
  expect(after.stops[CHIADO]).toEqual({
    ...before.stops[CHIADO],
    name: 'Time Out Market Lisboa',
    mapQuery: '',
    geo: { lat: 38.7069, lng: expect.any(Number), query: 'Time Out Market Lisboa', manual: true },
  });
  expect(after.legs).toEqual(before.legs);
});

test('Edit day: typing past a saved place’s name, or back to the old one, keeps the stop’s own link', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit day' }).first().click();
  const card = page.locator('.ed-stop').nth(CHIADO);
  const name = card.getByLabel('Place');
  const link = card.getByLabel(/Google Maps share or link/);
  await name.fill('');
  await name.pressSequentially('MAAT museum');
  await expect(link).toHaveValue('');
  await name.pressSequentially(' shop');
  await expect(name).toHaveValue('MAAT museum shop');
  await expect(link).toHaveValue('Chiado, Lisbon');
  await name.fill('MAAT museum');
  await name.fill('Chiado');
  await expect(link).toHaveValue('Chiado, Lisbon');
});
