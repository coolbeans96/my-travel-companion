import { expect, test, type Page } from '@playwright/test';
import { addDemo, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';
const form = (page: Page) => page.locator('form.editor');
const bar = (page: Page, tab: string) => page.getByRole('navigation').getByRole('link', { name: tab, exact: true }).last();
const dialog = (page: Page) => page.getByRole('dialog');

const expenses = (page: Page) => page.getByRole('heading', { name: 'Expenses', exact: true });
const bookings = (page: Page) => page.getByRole('heading', { name: 'Bookings', exact: true });
const rows = (page: Page) => page.locator('.ex-row');
const editDay = (page: Page) => page.getByRole('button', { name: 'Edit day' }).first();

/** Arrive at Expenses from Bookings, as on a phone. */
async function toExpenses(page: Page) {
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  await expect(bookings(page)).toBeVisible();
  await bar(page, 'Expenses').click();
  await expect(expenses(page)).toBeVisible();
}

/** Arrive at Day 2 from Bookings. */
async function toDay2(page: Page) {
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  await expect(bookings(page)).toBeVisible();
  await page.evaluate((h) => { location.hash = h; }, T + 'itinerary/2');
  await expect(editDay(page)).toBeVisible();
}

test('Back from editing an expense returns to the list where it was, then to the tab before', async ({ page }) => {
  const errs = watchErrors(page);
  await toExpenses(page);
  const row = rows(page).last();
  await row.click();
  await expect(form(page)).toBeVisible();
  await page.goBack();
  await expect(form(page)).toHaveCount(0);
  await expect(expenses(page)).toBeAttached();
  await expect(row).toBeInViewport();
  await page.goBack();
  await expect(bookings(page)).toBeVisible();
  await errs.check();
});

test('after Save, Cancel or Delete of an expense, Back goes to the tab before', async ({ page }) => {
  for (const button of ['Save', 'Cancel', 'Delete']) {
    await toExpenses(page);
    await rows(page).first().click();
    await form(page).getByRole('button', { name: button, exact: true }).last().click();
    if (button === 'Delete') await dialog(page).getByRole('button', { name: 'Delete expense' }).click();
    await expect(form(page)).toHaveCount(0);
    await expect(expenses(page)).toBeAttached();
    await page.goBack();
    await expect(bookings(page)).toBeVisible();
  }
});

test('Back from an expense with unsaved typing asks first, and can keep it', async ({ page }) => {
  await toExpenses(page);
  const before = await page.locator('.ex-layout').innerText();
  await rows(page).first().click();
  await page.getByLabel('Amount', { exact: true }).fill('77.70');
  await page.goBack();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('77.70');
  await page.goBack();
  await dialog(page).getByRole('button', { name: 'Leave without saving' }).click();
  await expect(form(page)).toHaveCount(0);
  await expect(expenses(page)).toBeAttached();
  expect(await page.locator('.ex-layout').innerText()).toBe(before);
});

test('tapping another tab with an unsaved expense asks first', async ({ page }) => {
  await toExpenses(page);
  await page.getByRole('button', { name: 'Add expense' }).click();
  await page.getByLabel('Amount', { exact: true }).fill('12');
  await bar(page, 'Bookings').click();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('12');
});

test('a new expense: Back adds nothing, and a double tap on Add expense adds one', async ({ page }) => {
  await toExpenses(page);
  const n = await rows(page).count();
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(form(page)).toBeVisible();
  await page.goBack();
  await expect(form(page)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(n);
  await page.getByRole('button', { name: 'Add expense' }).click();
  await page.getByLabel('Amount', { exact: true }).fill('9');
  await form(page).evaluate((f: HTMLFormElement) => { f.requestSubmit(); f.requestSubmit(); });
  await expect(form(page)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(n + 1);
  await page.waitForTimeout(300);
  await expect(rows(page)).toHaveCount(n + 1);
});

test('Add expense from Today goes back to Today', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'today');
  await page.evaluate((h) => { location.hash = h; }, T + 'expenses/new');
  await page.getByLabel('Amount', { exact: true }).fill('5');
  await form(page).getByRole('button', { name: 'Add expense' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(form(page)).toHaveCount(0);
});

test('Back from Edit day returns to that day, then to the tab before', async ({ page }) => {
  const errs = watchErrors(page);
  await toDay2(page);
  await editDay(page).click();
  await expect(page.getByRole('heading', { name: 'Edit Day 2' })).toBeInViewport();
  await page.goBack();
  await expect(form(page)).toHaveCount(0);
  await expect(page).toHaveURL(/itinerary\/2$/);
  await expect(editDay(page)).toBeInViewport();
  await page.goBack();
  await expect(bookings(page)).toBeVisible();
  await errs.check();
});

test('after Save day or Cancel, Back goes to the tab before', async ({ page }) => {
  for (const button of ['Save day', 'Cancel']) {
    await toDay2(page);
    await editDay(page).click();
    await form(page).getByRole('button', { name: button, exact: true }).last().click();
    await expect(form(page)).toHaveCount(0);
    await expect(editDay(page)).toBeInViewport();
    await page.goBack();
    await expect(bookings(page)).toBeVisible();
  }
});

test('Back from Edit day with unsaved typing asks first, and can keep it', async ({ page }) => {
  await toDay2(page);
  await editDay(page).click();
  const notes = page.locator('#st-x-0');
  await notes.fill('Bring a hat');
  await page.goBack();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(notes).toHaveValue('Bring a hat');
  await page.goBack();
  await dialog(page).getByRole('button', { name: 'Leave without saving' }).click();
  await expect(form(page)).toHaveCount(0);
  await expect(page).toHaveURL(/itinerary\/2$/);
  await expect(page.getByText('Bring a hat')).toHaveCount(0);
});

test('a card payment still waiting for its charge opens at that box', async ({ page }) => {
  await toExpenses(page);
  await page.getByRole('button', { name: 'Add expense' }).click();
  await page.getByLabel('Amount', { exact: true }).fill('20');
  await page.getByRole('group', { name: 'Quick currency' }).getByRole('button', { name: 'EUR' }).click();
  await page.getByRole('radio', { name: /Card/ }).click();
  await form(page).getByRole('button', { name: 'Add expense' }).click();
  await page.locator('.ex-row', { hasText: 'charged' }).click();
  const box = page.locator('#ex-charged');
  await expect(box).toBeFocused();
  await page.waitForTimeout(200);
  await expect(box).toBeInViewport();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
});

/** Keep the phone's storage busy for a while, so the next save is slow. */
const slowStorage = (page: Page, ms: number) => page.evaluate(async (wait) => {
  const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('travel-companion'); r.onsuccess = () => ok(r.result); });
  const s = db.transaction('trips', 'readwrite').objectStore('trips');
  const end = Date.now() + wait;
  const spin = () => { const g = s.get('x'); g.onsuccess = () => { if (Date.now() < end) spin(); }; };
  spin();
}, ms);

test('Back during a slow save: the expense is added once, and the list is shown', async ({ page }) => {
  await toExpenses(page);
  const n = await rows(page).count();
  await page.getByRole('button', { name: 'Add expense' }).click();
  await page.getByLabel('Amount', { exact: true }).fill('77');
  await slowStorage(page, 1200);
  await form(page).getByRole('button', { name: 'Add expense' }).click();
  await page.goBack();
  await expect(rows(page)).toHaveCount(n + 1);
  await expect(form(page)).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/expenses$/);
});

test('Back during a slow save of a booking: no question is left behind, and the list is shown', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'expenses');
  await bar(page, 'Bookings').click();
  await page.getByRole('button', { name: /^Edit / }).first().click();
  await form(page).getByLabel('Name', { exact: true }).fill('Boat to Nara');
  await slowStorage(page, 1200);
  await form(page).getByRole('button', { name: 'Save', exact: true }).click();
  await page.goBack();
  await expect(page.locator('article.bk', { hasText: 'Boat to Nara' })).toHaveCount(1);
  await expect(form(page)).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/bookings$/);
});

test.describe('with a made-up map lookup', () => {
  // The app's offline worker would fetch past the made-up answer.
  test.use({ serviceWorkers: 'block' });

  test('a late “isn’t on the map” question does not lock the form', async ({ page }) => {
    let answer = () => {};
    const asked = new Promise<void>((ok) => { answer = ok; });
    await page.route(/nominatim/, async (r) => { await asked; await r.fulfill({ json: [] }); });
    await toDay2(page);
    await editDay(page).click();
    await page.getByRole('button', { name: 'Add stop' }).click();
    const names = page.locator('input[id^="st-n-"]');
    const at = await names.evaluateAll((all) => all.findIndex((i) => !(i as HTMLInputElement).value));
    await names.nth(at).fill('Zzqx cafe');
    await form(page).getByRole('button', { name: 'Save day' }).click();
    await expect(form(page)).toHaveCount(0);
    await page.evaluate((h) => { location.hash = h; }, T + 'itinerary/3');
    await expect(page).toHaveURL(/itinerary\/3$/);
    await editDay(page).click();
    await page.locator('#st-x-0').fill('Bring a hat');
    await page.goBack();
    await expect(dialog(page)).toContainText('Leave without saving?');
    answer();
    await dialog(page).getByRole('button', { name: 'Later' }).click();
    // Still here, nothing lost, and leaving works.
    await expect(page.locator('#st-x-0')).toHaveValue('Bring a hat');
    await page.goBack();
    await dialog(page).getByRole('button', { name: 'Leave without saving' }).click();
    await expect(form(page)).toHaveCount(0);
  });
});

test('a form opened by its own address goes to the list after Save', async ({ context }) => {
  const first = await context.newPage();
  await addDemo(first);
  const page = await context.newPage();
  await page.goto('./' + T + 'expenses/new');
  await page.getByLabel('Amount', { exact: true }).fill('12');
  await bar(page, 'Bookings').click();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await form(page).getByRole('button', { name: 'Add expense' }).click();
  await expect(form(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/expenses$/);
});

test('Back while asking to delete an expense closes the question too', async ({ page }) => {
  await toExpenses(page);
  const n = await rows(page).count();
  await rows(page).first().click();
  await form(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  await page.goBack();
  await expect(form(page)).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(n);
});

test('a half-typed new area counts as unsaved typing', async ({ page }) => {
  await toDay2(page);
  await editDay(page).click();
  await page.locator('summary', { hasText: 'About the day' }).click();
  await page.getByLabel('New area name').fill('Nara');
  await page.goBack();
  await expect(dialog(page)).toContainText('Leave without saving?');
});

test('Save waits for a receipt photo that is still being stored', async ({ page }) => {
  await toExpenses(page);
  const n = await rows(page).count();
  await page.getByRole('button', { name: 'Add expense' }).click();
  await page.getByLabel('Amount', { exact: true }).fill('7');
  const buffer = await page.screenshot();
  await page.evaluate(() => {
    const real = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...a) { setTimeout(() => real.apply(this, a), 1000); };
  });
  await page.setInputFiles('#ex-rc', { name: 'r.png', mimeType: 'image/png', buffer });
  await form(page).getByRole('button', { name: 'Add expense' }).click();
  await expect(form(page).getByRole('alert')).toContainText('photo is still being saved');
  await expect(form(page).getByRole('button', { name: 'Remove receipt' })).toBeVisible();
  await form(page).getByRole('button', { name: 'Add expense' }).click();
  await expect(rows(page)).toHaveCount(n + 1);
  await expect(page.locator('.ex-row .rc')).toHaveCount(1);
});
