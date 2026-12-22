import { expect, test } from '@playwright/test';
import { addDemo, noSideScroll, today, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';

test('every page of the demo trip opens without errors', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  for (const p of ['', 'today', 'itinerary', 'itinerary/1', 'places', 'shopping', 'packing', 'bookings', 'expenses', 'phrases', 'settings']) {
    await page.goto('./' + T + p);
    await expect(page.locator('main')).toBeVisible();
    await noSideScroll(page);
  }
  await errs.check();
});

test('create a trip, add a stop, tick it off on the day', async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto('./#/new');
  const start = await today(page);
  await page.getByLabel('Trip name').fill('Test weekend');
  await page.getByLabel('First day').fill(start);
  await page.getByLabel('Last day').fill(start);
  await page.getByLabel('Name', { exact: true }).fill('Sam');
  await page.getByRole('button', { name: 'Create trip' }).click();
  await expect(page.getByText('Test weekend').first()).toBeVisible();

  const tripUrl = page.url().replace(/#\/trip\/([^/]+).*/, '#/trip/$1/');
  await page.goto(tripUrl + 'itinerary/1');
  await page.getByRole('button', { name: 'Add one stop' }).click();
  await page.getByLabel('Place').fill('Corner bakery');
  await page.getByRole('button', { name: 'Add stop' }).click();
  await expect(page.locator('li.stop h3', { hasText: 'Corner bakery' })).toBeVisible();

  await page.getByLabel('Done: Corner bakery').check();
  await expect(page.locator('li.stop.done', { hasText: 'Corner bakery' })).toBeVisible();
  await expect(page.locator('.tl-count')).toContainText('1 of');

  await page.reload();
  await expect(page.getByLabel('Done: Corner bakery')).toBeChecked();
  await errs.check();
});

test('add an expense', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'expenses');
  await page.getByRole('button', { name: 'Add expense' }).first().click();
  await page.getByLabel('Amount', { exact: true }).fill('12.50');
  await page.getByLabel('What for').fill('Test lunch');
  await page.getByRole('button', { name: 'Add expense' }).last().click();
  await expect(page.getByText('Test lunch')).toBeVisible();
  await errs.check();
});

test('add a shopping item and tick it', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'shopping');
  await page.getByRole('textbox').first().fill('Test souvenir');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const box = page.getByLabel('Test souvenir: bought');
  await box.check();
  await expect(box).toBeChecked();
  await errs.check();
});

test('export a trip file and import it into an empty phone', async ({ page, browser }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  // Rename it first, so the import below can only pass by bringing this exact file in.
  await page.goto('./' + T + 'settings');
  await page.getByLabel('Trip name').fill('Exported test trip');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Exported test trip').first()).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export trip file' }).click();
  const file = await (await download).path();

  // A second phone, which has only its own copy of the demo.
  const other = await (await browser.newContext()).newPage();
  await other.goto('./');
  await expect(other.getByText('Lisbon and Porto (demo)').first()).toBeVisible();
  const chooser = other.waitForEvent('filechooser');
  await other.getByRole('button', { name: 'Import' }).first().click();
  await (await chooser).setFiles(file);
  await other.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect(other.getByText('Exported test trip').first()).toBeVisible();
  await errs.check();
});

test('works offline after the first visit', async ({ page, context }) => {
  await addDemo(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now served through the offline copy
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Lisbon and Porto (demo)').first()).toBeVisible();
  await page.goto('./' + T + 'itinerary/1');
  await expect(page.locator('li.stop').first()).toBeVisible();
});

test('bookings fold into a compact list and open one at a time', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  const cards = page.locator('article.bk');
  await expect(cards.first()).toBeVisible();
  const total = await cards.count();
  expect(total).toBeGreaterThan(1);

  await page.getByRole('button', { name: 'Compact' }).click();
  await expect(page.locator('article.bk.folded')).toHaveCount(total);
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(0);

  await page.locator('.bk-fold').first().click();
  await expect(page.locator('article.bk.folded')).toHaveCount(total - 1);
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(1);
  await page.getByRole('button', { name: /^Fold / }).click();
  await expect(page.locator('article.bk.folded')).toHaveCount(total);

  // Remembered on this phone.
  await page.reload();
  await expect(page.locator('article.bk.folded')).toHaveCount(total);
  await page.getByRole('button', { name: 'Show details' }).click();
  await expect(page.locator('article.bk.folded')).toHaveCount(0);
  await noSideScroll(page);
  await errs.check();
});

test('a booking with a ticket file shows a paperclip, also in compact view', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  await expect(page.locator('.clip')).toHaveCount(0);

  const first = page.locator('article.bk').first();
  await first.getByRole('button', { name: /^Edit / }).click();
  await page.locator('form.editor input[type=file]').setInputFiles({
    name: 'ticket.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
  });
  await expect(page.locator('form.editor .filelist li')).toHaveCount(1);
  await page.getByRole('button', { name: 'Cancel' }).click();

  await expect(page.getByRole('img', { name: '1 file attached' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Compact' }).click();
  await expect(page.locator('article.bk.folded .clip')).toHaveCount(1);
  await errs.check();
});
