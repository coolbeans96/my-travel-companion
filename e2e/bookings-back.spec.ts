import { expect, test, type Page } from '@playwright/test';
import { addDemo, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';
const form = (page: Page) => page.locator('form.editor');
const name = (page: Page) => form(page).getByLabel('Name', { exact: true });
const list = (page: Page) => page.getByRole('heading', { name: 'Bookings', exact: true });

/** Arrive at Bookings from another tab, as on a phone. */
async function fromExpenses(page: Page) {
  await addDemo(page);
  await page.goto('./' + T + 'expenses');
  await page.getByRole('navigation').getByRole('link', { name: 'Bookings' }).last().click();
  await expect(list(page)).toBeVisible();
}

test('Back from editing a booking returns to the list, then to the tab before', async ({ page }) => {
  const errs = watchErrors(page);
  await fromExpenses(page);
  const card = page.locator('article.bk', { hasText: 'XY202 home' });
  await card.getByRole('button', { name: /^Edit / }).click();
  await expect(name(page)).toBeInViewport();
  await page.goBack();
  await expect(form(page)).toHaveCount(0);
  await expect(list(page)).toBeVisible();
  // The list is where it was left.
  await expect(card).toBeInViewport();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeVisible();
  await errs.check();
});

test('after Save or Cancel, Back goes to the tab before and does not reopen the form', async ({ page }) => {
  for (const button of ['Save', 'Cancel']) {
    await fromExpenses(page);
    await page.getByRole('button', { name: /^Edit / }).first().click();
    await form(page).getByRole('button', { name: button, exact: true }).click();
    await expect(form(page)).toHaveCount(0);
    await expect(list(page)).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Expenses', exact: true })).toBeVisible();
  }
});

test('Back with unsaved typing asks first, and can keep it', async ({ page }) => {
  await fromExpenses(page);
  await page.getByRole('button', { name: /^Edit / }).first().click();
  await name(page).fill('Boat to Nara');
  await page.goBack();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(name(page)).toHaveValue('Boat to Nara');
  await page.goBack();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave without saving' }).click();
  await expect(form(page)).toHaveCount(0);
  await expect(list(page)).toBeVisible();
  await expect(page.getByText('Boat to Nara')).toHaveCount(0);
});

test('Back from a new booking leaves no empty booking behind', async ({ page }) => {
  await fromExpenses(page);
  const cards = page.locator('article.bk');
  await expect(cards).toHaveCount(8);
  await page.getByRole('button', { name: 'Add booking' }).click();
  await expect(name(page)).toBeInViewport();
  await page.goBack();
  await expect(form(page)).toHaveCount(0);
  await expect(list(page)).toBeVisible();
  await expect(cards).toHaveCount(8);
});

test('a booking opened from the plan still goes back to the plan', async ({ page }) => {
  await addDemo(page);
  await page.goto('./' + T + 'itinerary/1');
  await page.locator('a[href*="/bookings/"]').first().click();
  await expect(name(page)).toBeInViewport();
  await form(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/itinerary\/1$/);
});
