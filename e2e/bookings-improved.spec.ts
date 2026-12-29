import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';
const form = (page: Page) => page.locator('form.editor');
const field = (page: Page, label: string) => form(page).getByLabel(label, { exact: true });
const names = (page: Page) => page.locator('article.bk h3 > span:first-child').allTextContents();
const save = async (page: Page) => {
  await form(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form(page)).toHaveCount(0);
};

/** Change the saved demo trip behind the app's back, as an older version would have left it. */
async function seed(page: Page, bookings: Record<string, Record<string, unknown>>, viewer = false) {
  await page.evaluate(({ bookings, viewer }) => new Promise<void>((done, fail) => {
    const open = indexedDB.open('travel-companion');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(['trips', 'meta'], 'readwrite');
      const store = tx.objectStore('trips');
      const get = store.get('demo-lisbon-porto');
      get.onsuccess = () => {
        const t = get.result;
        for (const b of t.bookings) Object.assign(b, bookings[b.id] ?? {});
        store.put(t);
      };
      if (viewer) tx.objectStore('meta').put({ key: 'share:demo-lisbon-porto', value: { shareId: 'test', role: 'viewer', ownerName: 'Ana' } });
      tx.oncomplete = () => { open.result.close(); done(); };
      tx.onerror = () => fail(tx.error);
    };
  }), { bookings, viewer });
  await page.goto('./' + T + 'bookings');
  await page.reload();
  await expect(page.getByRole('button', { name: /^Sorted by/ })).toBeVisible();
}

const saved = (page: Page, id: string) => page.evaluate((id) => new Promise<Record<string, unknown>>((done, fail) => {
  const open = indexedDB.open('travel-companion');
  open.onsuccess = () => {
    const get = open.result.transaction('trips').objectStore('trips').get('demo-lisbon-porto');
    get.onsuccess = () => { open.result.close(); done(get.result.bookings.find((b: { id: string }) => b.id === id)); };
    get.onerror = () => fail(get.error);
  };
}), id);

test('one button sorts by date, type or my order; remembered here, and the shared order stays', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  const sort = page.getByRole('button', { name: /^Sorted by/ });
  await expect(sort).toHaveText('⇅Date');
  const byDate = await names(page);
  await sort.click();
  await expect(sort).toHaveText('⇅Type');
  expect((await names(page)).slice(0, 2)).toEqual(['XY101 to Lisbon (fictional)', 'XY202 home (fictional)']);
  await page.reload();
  await expect(sort).toHaveText('⇅Type');
  // Never rearranged: only the two.
  await sort.click();
  await expect(sort).toHaveText('⇅Date');
  await sort.click();

  // Looking at Rearrange without moving anything changes nothing.
  await page.getByRole('button', { name: 'Rearrange' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(sort).toHaveText('⇅Type');
  await page.getByRole('button', { name: 'Rearrange' }).click();
  await page.getByRole('button', { name: 'Move Travel insurance up' }).click();
  await expect(page.locator('.bk-arrange li').nth(6)).toContainText('Travel insurance');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(sort).toHaveText('⇅My order');
  const mine = await names(page);
  expect(mine).not.toEqual(byDate);
  // The longest wording still fits on the narrowest phone.
  await page.setViewportSize({ width: 320, height: 700 });
  for (const font of ['', 'Verdana']) {
    if (font) await page.addStyleTag({ content: `* { font-family: ${font} !important; }` });
    expect(await sort.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height <= 46)).toBe(true);
  }
  await noSideScroll(page);
  await sort.click();
  await expect.poll(() => names(page)).toEqual(byDate);
  await sort.click();
  await sort.click();
  await expect.poll(() => names(page)).toEqual(mine);
  await errs.check();
});

test('booked without a reference: see them, go back, dismiss, undo', async ({ page }) => {
  await addDemo(page);
  await seed(page, { 'b-out': { ref: '' }, 'b-home': { ref: '' } });
  const cards = page.locator('article.bk');
  await expect(page.getByText('No reference saved yet.')).toHaveCount(2);
  await page.getByRole('button', { name: '2 booked without a reference' }).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(cards).toHaveCount(8);

  const hide = page.getByRole('button', { name: /^Hide this/ });
  await hide.click();
  await expect(page.getByText('No reference saved yet.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: '2 booked without a reference' })).toBeVisible();
  await hide.click();
  await page.reload();
  await expect(cards).toHaveCount(8);
  await expect(page.getByText(/without a reference/)).toHaveCount(0);

  // A different one brings the message back, for that one only.
  await seed(page, { 'b-hotel-opo': { ref: '' } });
  await page.getByRole('button', { name: '1 booked without a reference' }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('Example Guesthouse Ribeira');
  // Once it has a reference the whole list is back.
  await cards.getByRole('button', { name: /^Edit / }).click();
  await field(page, 'Booking reference or PIN').fill('ABC1');
  await save(page);
  await expect(cards).toHaveCount(8);
});

test('one without a reference that is already over is shown, not folded into Earlier', async ({ page }) => {
  await addDemo(page);
  await page.clock.setFixedTime(new Date(Date.now() + 4 * 86400000));
  await seed(page, { 'b-out': { ref: '' } });
  await page.getByRole('button', { name: '1 booked without a reference' }).click();
  await expect(page.locator('article.bk', { hasText: 'XY101 to Lisbon' })).toBeVisible();
});

test('the seat box follows the type, and changing the type and back loses nothing', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  await page.getByRole('button', { name: 'Add booking' }).click();
  const seat = form(page).locator('input[id$="-seat"]');
  await expect(seat).toHaveCount(0);
  await field(page, 'Name').fill('Night flight');
  await field(page, 'Type').fill('Restaurant');
  await expect(seat).toHaveCount(0);
  await field(page, 'Type').fill('Flight');
  await field(page, 'Terminal, gate and seat').fill('T1, B12, 14A');
  await field(page, 'Type').fill('Restaurant');
  await expect(field(page, 'Seat, room or terminal')).toHaveValue('T1, B12, 14A');
  // Emptied to type again: the box stays.
  await seat.fill('');
  await expect(seat).toBeVisible();
  await seat.fill('T1, B12, 14A');
  await field(page, 'Type').fill('Flight');
  await expect(field(page, 'Terminal, gate and seat')).toHaveValue('T1, B12, 14A');
  // The map link comes before the notes, and both boxes are always there.
  const labels = await form(page).locator('label').allTextContents();
  expect(labels.indexOf('Google Maps search or link')).toBe(labels.indexOf('Key details') - 1);
  expect(labels.indexOf('Notes')).toBe(labels.indexOf('Key details') + 1);
  await field(page, 'Notes').fill('Bags 20 kg each.');
  await save(page);
  const card = page.locator('article.bk', { hasText: 'Night flight' });
  await expect(card.getByText('T1, B12, 14A', { exact: true })).toBeVisible();
  await expect(card).not.toContainText('Terminal, gate');
  await expect(card.locator('.more', { hasText: 'Bags 20 kg each.' })).toBeVisible();
});

test('an old booking with text in every box shows and keeps all of it', async ({ page }) => {
  await addDemo(page);
  const old = { details: 'Table by the window.', seat: 'Terrace', notes: 'Cash only.' };
  await seed(page, { 'b-fado': old });
  const card = page.locator('article.bk', { hasText: 'Fado dinner' });
  for (const s of ['Table by the window.', 'Terrace', 'Cash only.']) await expect(card).toContainText(s);
  await card.getByRole('button', { name: /^Edit / }).click();
  await expect(field(page, 'Key details')).toHaveValue(old.details);
  await expect(field(page, 'Notes')).toHaveValue(old.notes);
  await expect(field(page, 'Seat, room or terminal')).toHaveValue(old.seat);
  await field(page, 'Name').fill('Fado dinner, later');
  await save(page);
  expect(await saved(page, 'b-fado')).toMatchObject(old);

  // Emptying one leaves the other as it was.
  await card.getByRole('button', { name: /^Edit / }).click();
  await field(page, 'Notes').fill('');
  await save(page);
  await card.getByRole('button', { name: /^Edit / }).click();
  await expect(field(page, 'Key details')).toHaveValue(old.details);
  await expect(field(page, 'Notes')).toHaveValue('');
});

test('a time typed in Key details warns when it would show as the departure', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  await page.getByRole('button', { name: 'Add booking' }).click();
  await field(page, 'Name').fill('Train to Nara');
  await field(page, 'Type').fill('Train');
  await field(page, 'Key details').fill('Be at the station by 07:30');
  const warn = form(page).getByText(/07:30 will show as the departure time/);
  await expect(warn).toBeVisible();
  await field(page, 'Departs: time').fill('08:09');
  await expect(warn).toHaveCount(0);
});

test('someone who can only view can sort, filter and dismiss on their own phone', async ({ page }) => {
  await page.route(/googleapis\.com|firebase/, (r) => r.abort());
  await addDemo(page);
  const old = { ref: '', details: 'Bring passports.', seat: '14A', notes: 'Window side.' };
  await seed(page, { 'b-out': old }, true);
  const card = page.locator('article.bk', { hasText: 'XY101 to Lisbon' });
  for (const s of ['Bring passports.', '14A', 'Window side.']) await expect(card).toContainText(s);
  await page.getByRole('button', { name: /^Sorted by/ }).click();
  await page.getByRole('button', { name: '1 booked without a reference' }).click();
  await expect(page.locator('article.bk')).toHaveCount(1);
  await page.getByRole('button', { name: 'Show all' }).click();
  await page.getByRole('button', { name: /^Hide this/ }).click();
  await expect(card).not.toContainText('No reference saved yet.');
  expect(await saved(page, 'b-out')).toMatchObject(old);
});
