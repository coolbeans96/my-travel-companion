import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';
const form = (page: Page) => page.locator('form.editor');
const dialog = (page: Page) => page.getByRole('dialog');
const row = (page: Page, name: string) => page.locator('.shlist > li').filter({ hasText: name });
const view = (page: Page, name: string) => page.getByRole('group', { name: 'Show', exact: true }).getByRole('button', { name, exact: true });
const save = (page: Page) => form(page).getByRole('button', { name: 'Save', exact: true });

/** Arrive at a tab from Bookings, as on a phone. */
async function open(page: Page, tab: string) {
  // No map lookups over the network.
  await page.route(/nominatim/, (r) => r.fulfill({ json: [] }));
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  await expect(page.getByRole('heading', { name: 'Bookings', exact: true })).toBeVisible();
  await page.evaluate((h) => { location.hash = h; }, T + tab);
  await expect(page.getByRole('heading', { name: tab === 'places' ? 'Places' : 'Shopping', exact: true })).toBeVisible();
}

/** The trip as stored on the phone. */
const stored = (page: Page) => page.evaluate(async () => {
  const { name } = (await indexedDB.databases())[0];
  const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open(name!); r.onsuccess = () => ok(r.result); });
  const rows = await new Promise<any[]>((ok) => { const r = db.transaction('trips').objectStore('trips').getAll(); r.onsuccess = () => ok(r.result); });
  db.close();
  return rows.find((t) => t.id === 'demo-lisbon-porto');
});

async function addPlace(page: Page, name: string, pin: boolean) {
  await page.getByRole('button', { name: 'Add place' }).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Category').selectOption('shop');
  await page.getByLabel('Note', { exact: true }).fill('Closed on Mondays');
  if (pin) await page.getByLabel('Google Maps share or link').fill('https://www.google.com/maps/place/X/@38.711,-9.137,17z');
  await save(page).click();
  await expect(form(page)).toHaveCount(0);
  // Not on the map: put the question off.
  if (!pin) await dialog(page).getByRole('button', { name: 'Later' }).click();
}

test('the header counts, the bag fills, and three ideas show before the rest', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page, 'shopping');
  const head = page.locator('.sh-hero');
  await expect(head).toContainText('2 to buy');
  const fill = () => page.locator('.sh-bag rect').evaluate((e) => (e as HTMLElement).style.transform);
  expect(await fill()).toBe('translateY(12px)');
  await page.getByLabel('Tinned sardines: bought').check();
  await expect(head).toContainText('1 to buy, 1 bought');
  expect(await fill()).toBe('translateY(6px)');

  const ideas = page.getByRole('group', { name: 'Ideas' });
  await expect(ideas.getByRole('button', { name: /^\+/ })).toHaveCount(3);
  await ideas.getByRole('button', { name: '1 more idea' }).click();
  await expect(ideas.getByRole('button', { name: /^\+/ })).toHaveCount(4);
  await ideas.getByRole('button', { name: '+ Cork wallet' }).click();
  await expect(row(page, 'Cork wallet')).toBeVisible();
  await expect(ideas.getByRole('button', { name: /^\+/ })).toHaveCount(3);
  await noSideScroll(page);
  await errs.check();
});

test('Add opens the whole form with what was typed, and saves nothing until Save', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page, 'shopping');
  const count = async () => (await stored(page)).shopping.items.length;
  const was = await count();
  const box = page.getByLabel('Something to buy');
  const typeAndAdd = async (name: string) => { await box.fill(name); await box.press('Enter'); };

  // Back asks, as the name was typed; Cancel doesn't. Neither adds anything.
  await typeAndAdd('Blue mug');
  await expect(page.getByLabel('Item', { exact: true })).toHaveValue('Blue mug');
  await expect(form(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await page.goBack();
  await dialog(page).getByRole('button', { name: 'Leave without saving' }).click();
  await expect(form(page)).toHaveCount(0);
  await expect(box).toHaveValue('');
  await typeAndAdd('Blue mug');
  await form(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(form(page)).toHaveCount(0);
  expect(await count()).toBe(was);

  // For the person whose list is showing, with a shop and a note.
  await page.getByRole('group', { name: 'Whose list' }).getByRole('button', { name: 'Ana' }).click();
  await typeAndAdd('Blue mug');
  await expect(form(page).getByRole('button', { name: 'Ana' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Shop', { exact: true }).fill('Gift shop');
  await page.getByLabel('Note', { exact: true }).fill('Two of them');
  await save(page).dblclick();
  await expect(form(page)).toHaveCount(0);
  await expect(row(page, 'Blue mug')).toHaveCount(1);
  for (const x of ['for Ana', 'Gift shop', 'Two of them']) await expect(row(page, 'Blue mug')).toContainText(x);
  expect(await count()).toBe(was + 1);

  // An empty box opens an empty form, which needs a name.
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByLabel('Item', { exact: true })).toHaveValue('');
  await save(page).click();
  await expect(form(page)).toContainText('Give the item a name.');
  await page.goBack();
  await expect(form(page)).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Bookings', exact: true })).toBeVisible();
  await errs.check();
});

test('a saved shop is picked, shared by two items, and never changed', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page, 'places');
  await addPlace(page, 'Corner shop', true);
  const before = (await stored(page)).places.find((p: any) => p.name === 'Corner shop');
  await page.evaluate((h) => { location.hash = h; }, T + 'shopping');
  // One from the list, one by typing.
  await page.getByRole('button', { name: 'Edit Tinned sardines' }).click();
  await page.getByRole('button', { name: 'Choose from your list' }).click();
  await page.locator('.pb-list').getByRole('button', { name: /Corner shop/ }).click();
  await expect(page.locator('.sh-picked')).toContainText('Corner shop');
  await save(page).click();
  await expect(row(page, 'Tinned sardines')).toContainText('Corner shop, Lisbon');
  await page.getByRole('button', { name: 'Edit Bottle of tawny port' }).click();
  await page.getByLabel('Shop', { exact: true }).fill('corner');
  await page.getByLabel('Saved matches').getByRole('button', { name: /Corner shop/ }).click();
  await save(page).click();
  await expect(form(page)).toHaveCount(0);

  const t = await stored(page);
  expect(t.places.filter((p: any) => p.name === 'Corner shop')).toEqual([before]);

  await view(page, 'Shop').click();
  const group = page.locator('.sh-group').filter({ has: page.getByRole('heading', { name: /Corner shop/ }) });
  await expect(group.locator('li')).toHaveCount(2);

  await view(page, 'Map').click();
  await expect(page.locator('.mk')).toHaveText('2');
  await expect(page.locator('.sh-sel li')).toHaveCount(2);
  await page.locator('.sh-sel').getByLabel('Tinned sardines: bought').click();
  await expect(page.locator('.mk')).toHaveText('1');

  // The item goes, the shop stays.
  await page.getByRole('button', { name: 'Edit Bottle of tawny port' }).click();
  await form(page).getByRole('button', { name: 'Delete' }).click();
  await dialog(page).getByRole('button', { name: 'Delete item' }).click();
  await expect(form(page)).toHaveCount(0);
  expect((await stored(page)).places.filter((p: any) => p.name === 'Corner shop')).toEqual([before]);
  await errs.check();
});

test('tapping another pin shows that shop', async ({ page }) => {
  await open(page, 'shopping');
  for (const [item, name, at] of [['Tinned sardines', 'East shop', '38.711,-9.130'], ['Bottle of tawny port', 'West shop', '38.711,-9.150']]) {
    await page.getByRole('button', { name: `Edit ${item}` }).click();
    await page.getByRole('button', { name: 'Paste a Google Maps link instead' }).click();
    await page.getByLabel('Google Maps share or link').fill(`https://www.google.com/maps/place/${name.replace(' ', '+')}/@${at},17z`);
    await expect(page.getByLabel('Shop name')).toHaveValue(name);
    await save(page).click();
    await expect(form(page)).toHaveCount(0);
  }
  await view(page, 'Map').click();
  await expect(page.locator('.mk')).toHaveCount(2);
  for (const name of ['East shop', 'West shop']) {
    await page.locator(`.mk[title^="${name}"]`).click();
    await expect(page.locator('.sh-sel h3')).toContainText(name);
  }
  // Its box shows on the map too, also when the map fills the screen.
  await expect(page.locator('.leaflet-popup')).toHaveCount(1);
  await page.getByRole('button', { name: 'Expand map' }).click();
  await expect(page.locator('.leaflet-popup')).toHaveCount(1);
  expect((await page.locator('.tripmap').boundingBox())!.y).toBe(0);
  await expect.poll(async () => (await page.locator('.leaflet-container').boundingBox())!.height).toBeGreaterThan(page.viewportSize()!.height - 90);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Expand map' })).toBeVisible();
  await expect(view(page, 'Map')).toHaveAttribute('aria-pressed', 'true');
});

test('a short share link: name filled in, warning, and a pin added by hand', async ({ page }) => {
  await open(page, 'shopping');
  await page.getByRole('button', { name: 'Edit Tinned sardines' }).click();
  await page.getByRole('button', { name: 'Paste a Google Maps link instead' }).click();
  await page.getByLabel('Google Maps share or link').fill('Tile shop\nhttps://maps.app.goo.gl/AbCdEf');
  await expect(page.getByLabel('Shop name')).toHaveValue('Tile shop');
  await page.getByRole('button', { name: 'Add the pin yourself' }).click();
  await page.getByLabel('Map position').fill('38.7139, -9.1394');
  await dialog(page).getByRole('button', { name: 'Add pin' }).click();
  await expect(form(page)).toContainText('Pin added by you');
  await save(page).click();
  await expect(form(page)).toHaveCount(0);
  expect((await stored(page)).places.find((p: any) => p.name === 'Tile shop')).toMatchObject({ lat: 38.7139, lng: -9.1394, url: 'https://maps.app.goo.gl/AbCdEf' });
  await expect(dialog(page)).toHaveCount(0);
});

for (const tab of ['shopping', 'places']) {
  test(`${tab}: another link pasted after adding a pin uses the new link’s position`, async ({ page }) => {
    await open(page, tab);
    await page.getByRole('button', { name: tab === 'shopping' ? 'Edit Tinned sardines' : 'Add place' }).click();
    if (tab === 'shopping') await page.getByRole('button', { name: 'Paste a Google Maps link instead' }).click();
    const link = page.getByLabel('Google Maps share or link');
    await link.fill('Tile shop\nhttps://maps.app.goo.gl/AbCdEf');
    await page.getByRole('button', { name: 'Add the pin yourself' }).click();
    await page.getByLabel('Map position').fill('38.7, -9.1');
    await dialog(page).getByRole('button', { name: 'Add pin' }).click();
    await expect(form(page)).toContainText('Pin added by you');
    await link.fill('https://www.google.com/maps/place/Porto+shop/@41.15,-8.61,17z');
    await save(page).click();
    await expect(form(page)).toHaveCount(0);
    expect((await stored(page)).places.find((p: any) => p.name === 'Porto shop')).toMatchObject({ lat: 41.15, lng: -8.61 });
  });
}

test('taking the link off a shop keeps its name', async ({ page }) => {
  await open(page, 'shopping');
  await page.getByRole('button', { name: 'Edit Tinned sardines' }).click();
  await page.getByRole('button', { name: 'Paste a Google Maps link instead' }).click();
  await page.getByLabel('Google Maps share or link').fill('https://www.google.com/maps/place/Tile+shop/@38.711,-9.13,17z');
  await save(page).click();
  await page.getByRole('button', { name: 'Edit Tinned sardines' }).click();
  await page.getByRole('button', { name: 'Edit the link of Tile shop' }).click();
  await page.getByLabel('Google Maps share or link').fill('');
  await save(page).click();
  await expect(row(page, 'Tinned sardines')).toContainText('Tile shop');
  expect((await stored(page)).places.some((p: any) => p.name === 'Tile shop')).toBe(false);
});

test('a shop typed and not picked is kept as a name', async ({ page }) => {
  await open(page, 'shopping');
  await page.getByRole('button', { name: 'Edit Tinned sardines' }).click();
  await page.getByLabel('Shop', { exact: true }).fill('Any supermarket');
  await save(page).click();
  await expect(row(page, 'Tinned sardines')).toContainText('Any supermarket');
});

for (const [tab, openForm, box] of [
  ['shopping', 'Edit Tinned sardines', 'Item'],
  ['places', 'Add place', 'Name'],
] as const) {
  test(`${tab}: Back closes the form, and asks first when something was typed`, async ({ page }) => {
    const errs = watchErrors(page);
    await open(page, tab);
    const go = () => page.getByRole('button', { name: openForm }).click();
    await go();
    await expect(form(page)).toBeVisible();
    await page.goBack();
    await expect(form(page)).toHaveCount(0);

    await go();
    await page.getByLabel(box, { exact: true }).fill('Half typed');
    await page.goBack();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByLabel(box, { exact: true })).toHaveValue('Half typed');
    await page.goBack();
    await dialog(page).getByRole('button', { name: 'Leave without saving' }).click();
    await expect(form(page)).toHaveCount(0);
    await expect(page.getByText('Half typed')).toHaveCount(0);

    await go();
    await form(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(form(page)).toHaveCount(0);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Bookings', exact: true })).toBeVisible();
    await errs.check();
  });

  test(`${tab}: Save is in view without scrolling, also on a small phone`, async ({ page }) => {
    for (const size of [{ width: 384, height: 700 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(size);
      await open(page, tab);
      await page.getByRole('button', { name: openForm }).click();
      if (tab === 'shopping') await page.getByRole('button', { name: 'Paste a Google Maps link instead' }).click();
      const b = (await save(page).boundingBox())!;
      const nav = (await page.locator('.bottombar').boundingBox())!;
      expect(b.y + b.height).toBeLessThanOrEqual(nav.y);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
      await form(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(form(page)).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
    }
  });
}

test('editing a place keeps its filters, and Delete removes it', async ({ page }) => {
  await open(page, 'places');
  await addPlace(page, 'Corner shop', true);
  await page.getByLabel('Search places').fill('corner');
  await page.getByRole('button', { name: 'Edit Corner shop' }).click();
  await page.getByLabel('Note', { exact: true }).fill('Open daily');
  await save(page).click();
  await expect(page.getByLabel('Search places')).toHaveValue('corner');
  await expect(page.locator('.pl-row')).toContainText('Open daily');
  await page.getByRole('button', { name: 'Edit Corner shop' }).click();
  await form(page).getByRole('button', { name: 'Delete' }).click();
  await dialog(page).getByRole('button', { name: 'Delete place' }).click();
  await expect(page.locator('.pl-row')).toHaveCount(0);
});
