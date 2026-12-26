import { expect, test, type Locator, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

/** Booking type, currencies and the expense note: type anything, or tap ▾ for the whole list. */
test.use({ serviceWorkers: 'block', colorScheme: 'dark', viewport: { width: 320, height: 700 } });
let errs: ReturnType<typeof watchErrors>;
test.beforeEach(async ({ page, context }) => {
  await context.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  errs = watchErrors(page);
  await addDemo(page);
});
test.afterEach(() => errs.check());

const T = './#/trip/demo-lisbon-porto/';
const addExpense = async (page: Page) => {
  await page.goto(T + 'expenses');
  await page.getByRole('button', { name: 'Add expense' }).first().click();
};
const settings = (page: Page) => page.goto(T + 'settings').then(() => {});

/** Box name, how to get there, how many choices, one to pick, and something not on the list. */
const boxes: { where: string; label: string; open: (page: Page) => Promise<void>; count: number; pick: string; own: string }[] = [
  {
    where: 'booking', label: 'Type', count: 12, pick: 'Restaurant', own: 'Cable car',
    open: async (page) => {
      await page.goto(T + 'bookings');
      await page.getByRole('button', { name: /^Edit / }).first().click();
    },
  },
  { where: 'expense', label: 'Currency', open: addExpense, count: 23, pick: 'JPY', own: 'ZAR' },
  { where: 'expense', label: 'Note', open: addExpense, count: 3, pick: 'Metro Lisboa', own: 'Corner bakery' },
  { where: 'New trip', label: 'Home currency', open: (page) => page.goto('./#/new').then(() => {}), count: 23, pick: 'JPY', own: 'ZAR' },
  { where: 'Settings', label: 'Home currency', open: settings, count: 23, pick: 'JPY', own: 'ZAR' },
  { where: 'Settings', label: 'Trip currencies', open: settings, count: 23, pick: 'JPY', own: 'ZAR' },
];

const parts = (page: Page, label: string): { box: Locator; arrow: Locator; list: Locator } => ({
  box: page.getByLabel(label, { exact: true }).and(page.locator('input')),
  arrow: page.getByRole('button', { name: `${label}: show the list` }),
  list: page.getByRole('list', { name: `${label}: choices` }),
});

for (const b of boxes) {
  test(`${b.where}, ${b.label}: the arrow opens the whole list, and picking fills the box`, async ({ page }) => {
    await b.open(page);
    const { box, arrow, list } = parts(page, b.label);
    // Android shows a browser's own suggestions only above the keyboard: not used.
    await expect(box).not.toHaveAttribute('list', /./);
    await box.fill(b.own.slice(0, 2));
    await arrow.click();
    await expect(list.getByRole('button')).toHaveCount(b.count);
    await expect(box).not.toBeFocused();
    await expect(page.locator('.pb-list')).toBeInViewport({ ratio: 0.9 });
    await noSideScroll(page);
    await arrow.click();
    await expect(list).toHaveCount(0);
    await arrow.click();
    await list.getByRole('button', { name: b.pick, exact: true }).click();
    await expect(box).toHaveValue(b.pick);
    await expect(list).toHaveCount(0);
    await expect(box).not.toBeFocused();
  });

  test(`${b.where}, ${b.label}: typing finds a choice, and anything else is fine too`, async ({ page }) => {
    await b.open(page);
    const { box, list } = parts(page, b.label);
    await expect(list).toHaveCount(0);
    await box.fill(b.pick.slice(0, 2).toLowerCase());
    await list.getByRole('button', { name: b.pick, exact: true }).click();
    await expect(box).toHaveValue(b.pick);
    await expect(list).toHaveCount(0);
    await box.fill(b.own);
    await expect(box).toHaveValue(b.own);
    await expect(list).toHaveCount(0);
    await noSideScroll(page);
  });
}

test('the list is readable in dark mode', async ({ page }) => {
  await page.goto('./#/new');
  const { arrow, list } = parts(page, 'Home currency');
  await arrow.click();
  const shade = await list.getByRole('button').first().evaluate((el) => {
    const lum = (c: string) => c.match(/[\d.]+/g)!.slice(0, 3).map(Number).reduce((s, n) => s + n, 0) / 3;
    let bg: Element | null = el;
    while (bg && /, 0\)$|transparent/.test(getComputedStyle(bg).backgroundColor)) bg = bg.parentElement;
    return { text: lum(getComputedStyle(el).color), back: lum(getComputedStyle(bg!).backgroundColor) };
  });
  expect(shade.back).toBeLessThan(80);
  expect(shade.text).toBeGreaterThan(170);
});

test('what is saved is the same: a listed type, a type of your own, and a currency of your own', async ({ page }) => {
  await page.goto(T + 'bookings');
  for (const [name, type] of [['Boat to Nara', 'Ferry'], ['Ride to Nara', 'Cable car']]) {
    await page.getByRole('button', { name: 'Add booking' }).click();
    await page.getByLabel('Name', { exact: true }).fill(name);
    const { box, arrow, list } = parts(page, 'Type');
    if (type === 'Ferry') {
      await arrow.click();
      await list.getByRole('button', { name: type, exact: true }).click();
    } else await box.fill(type);
    await page.locator('.editing').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.editing')).toHaveCount(0);
  }
  await settings(page);
  const cur = parts(page, 'Trip currencies');
  await cur.arrow.click();
  await cur.list.getByRole('button', { name: 'JPY', exact: true }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await cur.box.fill('zar');
  await cur.box.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove ZAR' })).toBeVisible();

  const saved = () => page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open(name!); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      if (!db.objectStoreNames.contains('trips')) { db.close(); continue; }
      const all = await new Promise<{ id: string; currencies: string[]; bookings: { title: string; kind: string }[] }[]>((ok) => {
        const r = db.transaction('trips').objectStore('trips').getAll();
        r.onsuccess = () => ok(r.result);
      });
      db.close();
      const t = all.find((x) => x.id === 'demo-lisbon-porto')!;
      return { currencies: t.currencies, kinds: t.bookings.filter((x) => x.title.endsWith('to Nara')).map((x) => x.kind) };
    }
  });
  await expect.poll(saved).toEqual({ currencies: ['BND', 'EUR', 'JPY', 'ZAR'], kinds: ['Ferry', 'Cable car'] });
});

test('Edit day: the new area box still fills its row beside Add area', async ({ page }) => {
  await page.goto(T + 'itinerary/1');
  await page.getByRole('button', { name: 'Edit day' }).first().click();
  const box = page.getByLabel('New area name');
  await box.evaluate((el) => { el.closest('details')!.open = true; });
  const [b, add] = [(await box.boundingBox())!, (await page.getByRole('button', { name: 'Add area' }).boundingBox())!];
  const row = (await box.locator('..').boundingBox())!;
  expect(b.width + add.width).toBeGreaterThan(row.width - 12);
});

test('the expense form stays as wide as the phone, even with wide lettering', async ({ page }) => {
  await page.addStyleTag({ content: '* { letter-spacing: 0.08em !important; }' });
  await addExpense(page);
  await expect(page.locator('#ex-rc')).toBeVisible();
  // A page that is too wide zooms out on a phone, and window.innerWidth grows with it: compare with the phone's own width.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
