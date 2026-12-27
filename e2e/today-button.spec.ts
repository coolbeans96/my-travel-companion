import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll } from './helpers';

/** Move the clock to the demo trip's second day. */
async function onDay2(page: Page) {
  const day2 = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('travel-companion'); r.onsuccess = () => ok(r.result); });
    const trip = await new Promise<{ days: { date: string }[] }>((ok) => { const r = db.transaction('trips').objectStore('trips').get('demo-lisbon-porto'); r.onsuccess = () => ok(r.result); });
    db.close();
    return trip.days[1].date;
  });
  await page.clock.setFixedTime(new Date(day2 + 'T12:00:00'));
}

test('in the row of days, today’s button says Today and the others their date', async ({ page }) => {
  await addDemo(page);
  await onDay2(page);
  await page.goto('./#/trip/demo-lisbon-porto/itinerary/3');
  await page.reload();
  const row = page.getByRole('toolbar', { name: 'Choose overview or a day' });
  const today = row.getByRole('button', { name: /, today$/ });
  await expect(today).toHaveCount(1);
  await expect(today).toContainText('Day 2');
  await expect(today.locator('small')).toHaveText('Today');
  await expect(row.getByText('Today', { exact: true })).toHaveCount(1);
  await expect(row.locator('[aria-pressed="true"] small')).toHaveText(/\d/);
  await noSideScroll(page);
});

test('tapping “Day 2 today” at the top opens the Today tab, and Back returns', async ({ page }) => {
  await addDemo(page);
  await onDay2(page);
  await page.goto('./#/trip/demo-lisbon-porto/bookings');
  await page.reload();
  const pill = page.getByRole('banner').getByRole('link', { name: 'Day 2 today' });
  // Easy to hit: at least 40 px tall, also just above and below the white part.
  const box = (await pill.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + 20);
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('navigation').locator('a[aria-current="page"]:visible')).toContainText('Today');
  // Still dark blue on white, and the same size as before.
  await expect(pill).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(pill).not.toHaveCSS('color', 'rgb(255, 255, 255)');
  expect(box.height).toBeLessThan(40);
  await noSideScroll(page);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Bookings', exact: true })).toBeVisible();
});

test('“Day 2 today” with unsaved typing asks before leaving', async ({ page }) => {
  await addDemo(page);
  await onDay2(page);
  await page.goto('./#/trip/demo-lisbon-porto/expenses');
  await page.reload();
  await page.getByRole('button', { name: 'Add expense' }).click();
  await page.getByLabel('Amount', { exact: true }).fill('12');
  await page.getByRole('link', { name: 'Day 2 today' }).click();
  await expect(page.getByRole('dialog')).toContainText('Leave without saving?');
});

test('before the trip, the countdown at the top is not a link', async ({ page }) => {
  await addDemo(page);
  await page.goto('./#/trip/demo-lisbon-porto/bookings');
  await expect(page.locator('.tripbar .pill')).toContainText('to go');
  await expect(page.locator('.tripbar a.pill')).toHaveCount(0);
});
