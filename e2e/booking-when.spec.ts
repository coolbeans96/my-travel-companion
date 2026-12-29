import { expect, test, type Page } from '@playwright/test';
import { addDemo, today, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';
const form = (page: Page) => page.locator('form.editor');
const field = (page: Page, label: string) => form(page).getByLabel(label, { exact: true });
const line = (page: Page) => page.locator('.line-shown');
const save = async (page: Page) => {
  await form(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form(page)).toHaveCount(0);
};
const edit = (page: Page, title: string) => page.getByRole('button', { name: `Edit ${title}`, exact: true }).click();

/** The demo trip starts tomorrow: its Day n, as the form takes it and as the line shows it. */
async function days(page: Page) {
  const t = await today(page);
  return (n: number) => {
    const d = new Date(Date.parse(t + 'T00:00Z') + n * 864e5);
    const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
    return { iso: d.toISOString().slice(0, 10), text: `${part({ weekday: 'short' })} ${d.getUTCDate()} ${part({ month: 'short' })}` };
  };
}

async function add(page: Page, name: string, type: string) {
  await page.goto('./' + T + 'bookings');
  await page.getByRole('button', { name: 'Add booking' }).click();
  await field(page, 'Name').fill(name);
  await field(page, 'Type').fill(type);
}

test('an overnight flight: a date at each end, both days ticked, and the right place on each day', async ({ page }) => {
  const errs = watchErrors(page);
  await addDemo(page);
  const day = await days(page);
  await add(page, 'Night flight', 'Flight');
  await field(page, 'Departs: date').fill(day(2).iso);
  // The arrival follows until it is changed.
  await expect(field(page, 'Arrives: date')).toHaveValue(day(2).iso);
  await field(page, 'Departs: time').fill('23:55');
  await field(page, 'Departs from').fill('Nara');
  await field(page, 'Arrives: date').fill(day(3).iso);
  await field(page, 'Arrives: time').fill('06:40');
  await field(page, 'Arrives at').fill('Tokyo');
  const text = `${day(2).text} 23:55 → ${day(3).text} 06:40 · Nara → Tokyo`;
  await expect(line(page)).toContainText(`Flight · ${text}`);
  await expect(page.getByText('Shows on Day 2 and Day 3.')).toBeVisible();
  await save(page);
  await expect(page.locator('article.bk', { hasText: 'Night flight' })).toContainText(text);

  // Opened again, every box is as it was, and Back has nothing to ask.
  await edit(page, 'Night flight');
  await expect(field(page, 'Departs: date')).toHaveValue(day(2).iso);
  await expect(field(page, 'Arrives: date')).toHaveValue(day(3).iso);
  await expect(field(page, 'Arrives: time')).toHaveValue('06:40');
  await expect(field(page, 'Departs from')).toHaveValue('Nara');
  await page.goBack();
  await expect(form(page)).toHaveCount(0);

  // Last on the evening it leaves; before the morning's later stops on the day it lands.
  const place = async (n: number) => {
    await page.goto('./' + T + 'itinerary/' + n);
    await expect(page.getByRole('heading', { name: new RegExp(`^Day ${n}:`) })).toBeVisible();
    return page.locator('ol.tl').evaluate((ol) => {
      const items = [...ol.querySelectorAll(':scope > li.stop, :scope > li.tix-at')];
      const i = items.findIndex((el) => el.textContent!.includes('Night flight'));
      return { i, last: items.length - 1 };
    });
  };
  const eve = await place(2);
  expect(eve.i).toBe(eve.last);
  expect((await place(3)).i).toBe(0);
  await expect(page.locator('.tixcard', { hasText: 'Night flight' })).toContainText('Arrives Tokyo, the next day');
  await errs.check();
});

test('a hotel: check-in and check-out, nights counted, and a wrong order is refused', async ({ page }) => {
  await addDemo(page);
  const day = await days(page);
  await add(page, 'Hotel Nara', 'Hotel');
  await field(page, 'Check-in: date').fill(day(1).iso);
  await expect(field(page, 'Check-out: date')).toHaveValue(day(2).iso);
  await field(page, 'Check-in: time').fill('15:00');
  await field(page, 'Check-out: time').fill('11:00');
  await field(page, 'Check-out: date').fill(day(1).iso);
  await form(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Check-out must be after check-in.')).toBeInViewport();
  await field(page, 'Check-out: date').fill(day(4).iso);
  await expect(line(page)).toContainText(`Hotel · ${day(1).text} 15:00 → ${day(4).text} 11:00 · 3 nights`);
  await expect(page.getByText('Shows on Day 1 to Day 4.')).toBeVisible();
  await save(page);
});

test('a dinner has one date and time; an end date can be added and taken away', async ({ page }) => {
  await addDemo(page);
  const day = await days(page);
  await add(page, 'Dinner in Nara', 'Restaurant');
  await field(page, 'Date').fill(day(2).iso);
  await field(page, 'Time').fill('20:30');
  await field(page, 'Place (optional)').fill('Alfama');
  await expect(line(page)).toContainText(`Restaurant · ${day(2).text} · 20:30 · Alfama`);
  await page.getByRole('button', { name: 'Add an end date' }).click();
  await field(page, 'Last day').fill(day(4).iso);
  await expect(page.getByText('Shows on Day 2 to Day 4.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText('Shows on Day 2.')).toBeVisible();
  await save(page);
});

test('car hire is worded pick-up and return; insurance needs no date', async ({ page }) => {
  await addDemo(page);
  const day = await days(page);
  await add(page, 'Small car', 'Car hire');
  await field(page, 'Pick-up: date').fill(day(1).iso);
  await field(page, 'Return: date').fill(day(4).iso);
  await expect(page.getByText('Shows on Day 1 and Day 4.')).toBeVisible();
  await expect(line(page)).not.toContainText('night');
  await save(page);
  await add(page, 'Boat cover', 'Insurance');
  await expect(page.getByText('No date: it counts for the whole trip.')).toBeVisible();
  await save(page);
});

test('changing the type and back loses nothing', async ({ page }) => {
  await addDemo(page);
  const day = await days(page);
  await add(page, 'Stay', 'Hotel');
  await field(page, 'Check-in: date').fill(day(1).iso);
  await field(page, 'Check-out: date').fill(day(3).iso);
  // On the way to "Hostel" the type is a word the app doesn't know.
  await field(page, 'Type').fill('Ho');
  await expect(field(page, 'Date')).toHaveValue(day(1).iso);
  await field(page, 'Type').fill('Hostel');
  await expect(field(page, 'Check-out: date')).toHaveValue(day(3).iso);
});

test('a line typed before stays as it is until a date is changed, and can be put back', async ({ page }) => {
  await addDemo(page);
  const day = await days(page);
  await page.goto('./' + T + 'bookings');
  const title = 'Example Hotel Baixa (fictional)';
  await edit(page, title);
  const own = field(page, 'Date line');
  const before = await own.inputValue();
  expect(before).toContain('3 nights · Lisbon');
  await field(page, 'Key details').fill('Late breakfast');
  await save(page);
  await expect(page.locator('article.bk', { hasText: title })).toContainText(before);

  await edit(page, title);
  await field(page, 'Check-out: date').fill(day(3).iso);
  await expect(line(page)).toContainText('2 nights');
  await page.getByRole('button', { name: 'Put it back' }).click();
  await expect(own).toHaveValue(before);
  // Chosen by hand now: another change leaves it alone.
  await own.fill('My own words');
  await field(page, 'Check-out: date').fill(day(4).iso);
  await expect(own).toHaveValue('My own words');
  await save(page);
  await expect(page.locator('article.bk', { hasText: title })).toContainText('My own words');
});

test('every demo booking opens and saves without its line or days changing', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  const tops = () => page.locator('article.bk .bk-top').allTextContents();
  await expect(page.locator('article.bk')).toHaveCount(8);
  const before = await tops();
  for (let i = 0; i < 8; i++) {
    await page.getByRole('button', { name: /^Edit / }).nth(i).click();
    await save(page);
  }
  // Same order too: it goes by the ticked days.
  expect(await tops()).toEqual(before);
});

for (const width of [320, 384])
  test(`the date and time boxes fit at ${width} px, with room for the whole date`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await addDemo(page);
    const day = await days(page);
    for (const [type, first] of [['Flight', 'Departs: date'], ['Hotel', 'Check-in: date'], ['Tour', 'Date']]) {
      await add(page, 'X', type);
      await field(page, first).fill(day(2).iso);
      await field(page, first.replace('date', 'time').replace('Date', 'Time')).fill('23:55');
      const m = await form(page).evaluate((f) => ({
        page: document.documentElement.scrollWidth,
        cut: [...f.querySelectorAll('.when-row > *:not(.sr-only), .tp-shown')].filter((el) => el.scrollWidth > el.clientWidth + 1).length,
      }));
      expect(m).toEqual({ page: width, cut: 0 });
      await form(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(form(page)).toHaveCount(0);
    }
  });

test('leaving with unsaved typing asks, wherever you came from or go to', async ({ page }) => {
  await addDemo(page);
  // Opened from the plan, then Back.
  await page.goto('./' + T + 'itinerary/1');
  await page.locator('a[href*="/bookings/"]').first().click();
  await field(page, 'Key details').fill('Ask me');
  await page.goBack();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(field(page, 'Key details')).toHaveValue('Ask me');
  await page.goBack();
  await dialog.getByRole('button', { name: 'Leave without saving' }).click();
  await expect(page).toHaveURL(/itinerary\/1$/);
  await expect(form(page)).toHaveCount(0);

  // A new booking, then another tab: staying keeps the form, leaving takes the new booking away.
  await add(page, 'Half done', 'Tour');
  const expenses = page.getByRole('navigation').getByRole('link', { name: 'Expenses' }).last();
  await expenses.click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(field(page, 'Name')).toHaveValue('Half done');
  await expect(page).toHaveURL(/bookings\/b/);
  await expenses.click();
  await dialog.getByRole('button', { name: 'Leave without saving' }).click();
  await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeVisible();
  await page.goto('./' + T + 'bookings');
  await expect(page.locator('article.bk')).toHaveCount(8);
});

test('a time typed next to your own wording is not dropped, and the wording can be put back', async ({ page }) => {
  await addDemo(page);
  await add(page, 'Hotel Nara', 'Hotel');
  await page.getByRole('button', { name: 'Write my own' }).click();
  await field(page, 'Date line').fill('Early May, to be confirmed');
  await save(page);
  await edit(page, 'Hotel Nara');
  await field(page, 'Check-in: time').fill('15:00');
  await expect(line(page)).toContainText('15:00');
  await expect(form(page)).toContainText('Your wording was “Early May, to be confirmed”.');
  await page.getByRole('button', { name: 'Put it back' }).click();
  await expect(field(page, 'Date line')).toHaveValue('Early May, to be confirmed');
  await expect(page.getByText('Only this line is saved, not the dates and times above.')).toBeVisible();
});

test('an empty date line stays empty when only the notes change', async ({ page }) => {
  await addDemo(page);
  await add(page, 'Pass', 'Ticket');
  await page.getByRole('button', { name: 'Change the days it shows on' }).click();
  for (const n of [2, 4]) await page.locator('.editing .chip', { hasText: `Day ${n}` }).click();
  await save(page);
  const top = page.locator('article.bk', { hasText: 'Pass' }).locator('.bk-top');
  await expect(top).toHaveText(/Ticket$/);
  await edit(page, 'Pass');
  await field(page, 'Key details').fill('At the desk');
  await save(page);
  await expect(top).toHaveText(/Ticket$/);
});

test('a double tap on Add booking adds one', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'bookings');
  await page.getByRole('button', { name: 'Add booking' }).evaluate((b: HTMLElement) => { b.click(); b.click(); });
  await expect(field(page, 'Name')).toBeVisible();
  await page.goBack();
  await expect(page.locator('article.bk')).toHaveCount(8);
});

test('a new booking that was saved is never taken away by Back', async ({ page }) => {
  await addDemo(page);
  await add(page, 'Keep me', 'Tour');
  await save(page);
  for (const typed of [false, true]) {
    await edit(page, 'Keep me');
    if (typed) await field(page, 'Key details').fill('x');
    await page.goBack();
    if (typed) await page.getByRole('dialog').getByRole('button', { name: 'Leave without saving' }).click();
    await expect(form(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    await expect(page.locator('article.bk', { hasText: 'Keep me' })).toHaveCount(1);
  }
});
