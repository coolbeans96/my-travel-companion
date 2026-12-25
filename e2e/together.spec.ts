import { expect, test, type Page } from '@playwright/test';
import { addDemo } from './helpers';

/** Two people changing one trip, and backups. The live sharing service is never contacted. */
test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ context }) => {
  await context.route((u) => u.hostname !== 'localhost', (r) => r.abort());
});

const T = './#/trip/demo-lisbon-porto/';

/** Change the saved data directly, as sharing would. */
const change = (page: Page, table: 'trips' | 'meta', js: string) =>
  page.evaluate(
    ([name, code]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('travel-companion');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(name, 'readwrite');
          const store = tx.objectStore(name);
          const all = store.getAll();
          all.onsuccess = () => new Function('rows', 'store', code)(all.result, store);
          tx.oncomplete = () => { open.result.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [table, js] as const,
  );

const shareIt = (page: Page) => change(page, 'meta', `store.put({ key: 'share:demo-lisbon-porto', value: { shareId: 'test', role: 'owner', ownerName: 'Ana' } })`);

test('saving a day keeps the stop someone else added meanwhile', async ({ page, context }) => {
  await addDemo(page);
  const other = await context.newPage();
  await page.goto(T + 'itinerary/1');
  await other.goto(T + 'itinerary/1');
  await page.getByRole('button', { name: 'Edit day' }).first().click();
  await page.getByLabel('Plan in one line').evaluate((el) => { (el.closest('details') as HTMLDetailsElement).open = true; });
  await page.getByLabel('Plan in one line').fill('My plan');

  await other.getByRole('button', { name: '+ Add a stop' }).click();
  await other.getByLabel('Place', { exact: true }).fill('Their bakery');
  await other.getByRole('button', { name: 'Add stop' }).click();
  await expect(other.locator('li.stop h3', { hasText: 'Their bakery' })).toBeVisible();

  await page.getByRole('button', { name: 'Save day' }).click();
  await expect(page.locator('li.stop h3', { hasText: 'Their bakery' })).toBeVisible();
  await expect(other.locator('li.stop h3', { hasText: 'Their bakery' })).toBeVisible();
});

test('saving settings keeps the trip name someone else changed meanwhile', async ({ page, context }) => {
  await addDemo(page);
  const other = await context.newPage();
  await page.goto(T + 'settings');
  await other.goto(T + 'settings');
  await page.getByLabel('Subtitle').fill('My subtitle');
  await other.getByLabel('Trip name').fill('Their name');
  await other.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Their name').first()).toBeVisible();

  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByLabel('Trip name')).toHaveValue('Their name');
  await expect(page.getByLabel('Subtitle')).toHaveValue('My subtitle');
});

test('a backup of a shared trip brings back what was deleted', async ({ page }) => {
  await addDemo(page);
  await shareIt(page);
  await page.goto(T + 'settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export trip file' }).click();
  const file = (await (await download).path())!;
  await change(page, 'trips', `const t = rows[0]; t.bookings = []; t.expenses = []; store.put(t);`);

  await page.goto('./#/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /^Import/ }).first().click();
  await (await chooser).setFiles(file);
  await expect(page.getByText('This is a backup of a shared trip')).toBeVisible();
  await page.getByRole('button', { name: 'Restore for everyone' }).click();
  await expect(async () => {
    await page.goto(T + 'expenses');
    await expect(page.getByRole('button', { name: /^Edit / }).first()).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 8000 });
});

test('a shared trip is reminded about backups too', async ({ page }) => {
  await addDemo(page);
  await change(page, 'trips', `const t = rows[0]; t.id = 'mine'; t.name = 'Shared trip'; t.createdAt = Date.now() - 9 * 864e5; t.updatedAt = Date.now(); store.put(t);`);
  await change(page, 'meta', `store.put({ key: 'share:mine', value: { shareId: 'test', role: 'owner', ownerName: 'Ana' } })`);
  await page.goto('./#/trip/mine/itinerary');
  await expect(page.getByText('Back up this trip.')).toBeVisible();
  await expect(page.getByText(/goes for everyone/)).toBeVisible();
});

test('a failed save says so', async ({ page }) => {
  await addDemo(page);
  await page.goto(T + 'shopping');
  const box = page.locator('main input[type=checkbox]:visible').first();
  await expect(box).toBeVisible();
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };
  });
  await box.click();
  await expect(page.locator('.toast')).toContainText('Not saved.');
});

test('double-tapping Save settings adds a new traveller once', async ({ page }) => {
  await addDemo(page);
  await page.goto(T + 'settings');
  await page.getByRole('button', { name: 'Add traveller' }).click();
  await page.locator('[id^="tv-name-"]').last().fill('Extra');
  await page.getByRole('button', { name: 'Save settings' }).dblclick();
  await expect(page.locator('.toast')).toContainText('Trip settings saved');
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.locator('[id^="tv-name-"]')).toHaveCount(3);
});

test('losing the connection to the phone’s storage says so', async ({ page }) => {
  // Before the app loads: the database library keeps its own copy of this function.
  await page.addInitScript(() => {
    const real = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<typeof real>) {
      if ((window as { lost?: boolean }).lost && args[1] === 'readwrite') throw new DOMException('Connection lost', 'UnknownError');
      return real.apply(this, args);
    };
  });
  await addDemo(page);
  await page.goto(T + 'shopping');
  const box = page.locator('main input[type=checkbox]:visible').first();
  await expect(box).toBeVisible();
  await page.evaluate(() => { (window as { lost?: boolean }).lost = true; });
  await box.click();
  await expect(page.locator('.toast')).toContainText('Not saved.');
});
