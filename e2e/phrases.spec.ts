import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

const T = '#/trip/demo-lisbon-porto/';
const form = (page: Page) => page.locator('form.editor');
const dialog = (page: Page) => page.getByRole('dialog');
const card = (page: Page) => page.locator('dialog.showcard');
const view = (page: Page, name: string) => page.getByRole('group', { name: 'Show', exact: true }).getByRole('button', { name, exact: true });
const group = (page: Page, name: string) => page.getByRole('group', { name: 'Group', exact: true }).getByRole('button', { name, exact: true });
const row = (page: Page, text: string) => page.locator('.ph-row').filter({ hasText: text });
const save = (page: Page) => form(page).getByRole('button', { name: 'Save', exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

/** The trip as stored on the phone, after an optional change to its phrasebook made behind the app's back. */
const stored = (page: Page, change = '') => page.evaluate(async (change) => {
  const { name } = (await indexedDB.databases())[0];
  const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open(name!); r.onsuccess = () => ok(r.result); });
  const s = db.transaction('trips', 'readwrite').objectStore('trips');
  const rows = await new Promise<any[]>((ok) => { const r = s.getAll(); r.onsuccess = () => ok(r.result); });
  const t = rows.find((x) => x.id === 'demo-lisbon-porto');
  if (change) {
    new Function('pb', change)(t.phrasebook);
    await new Promise((ok) => { s.put(t).onsuccess = ok; });
  }
  db.close();
  return t.phrasebook;
}, change);

/** Arrive from Bookings, as on a phone. */
async function open(page: Page, change = '') {
  await page.addInitScript(() => { speechSynthesis.speak = (u) => { document.title = `said ${u.lang} ${u.text}`; }; });
  await addDemo(page);
  if (change) {
    await stored(page, change);
    await page.reload();
  }
  await page.goto('./' + T + 'bookings');
  await expect(heading(page, 'Bookings')).toBeVisible();
  await page.evaluate((h) => { location.hash = h; }, T + 'phrases');
  await expect(heading(page, 'Phrases')).toBeVisible();
}
const edit = async (page: Page) => {
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(heading(page, 'Edit phrases')).toBeVisible();
};

test('a phrase shows big with one tap, and 🔊 says it from the row', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page);
  await expect(page.locator('.ph-hero')).toContainText('Portuguese, ');
  await page.getByRole('button', { name: 'Say “Hello”' }).click();
  await expect(page).toHaveTitle('said pt-PT Olá');
  await expect(card(page)).toHaveCount(0);
  await row(page, 'Por favor').first().click();
  await expect(card(page).locator('.sc-big')).toHaveText('Por favor');
  await card(page).getByRole('button', { name: 'Say it' }).click();
  await expect(page).toHaveTitle('said pt-PT Por favor');
  await card(page).getByRole('button', { name: 'Close' }).click();
  await expect(card(page)).toHaveCount(0);

  await group(page, 'Food').click();
  await expect(heading(page, 'Food')).toBeVisible();
  await expect(heading(page, 'Basics')).toHaveCount(0);
  await view(page, 'Taxi cards').click();
  await page.locator('.ph-row').first().click();
  await expect(card(page).locator('.sc-big')).toBeVisible();
  await noSideScroll(page);
  await errs.check();
});

test('search finds phrases in any group, and taxi cards', async ({ page }) => {
  await open(page);
  const box = page.getByLabel('Search phrases');
  await group(page, 'Basics').click();
  await box.fill('bill');
  await expect(page.locator('.ph-row')).toHaveCount(1);
  await expect(page.locator('.ph-found')).toContainText('1 found');
  await row(page, 'A conta').click();
  await expect(card(page).locator('.sc-big')).toHaveText('A conta, por favor');
  await card(page).getByRole('button', { name: 'Close' }).click();
  await box.fill('ola');
  await expect(row(page, 'Hello')).toBeVisible();
  const taxi = (await stored(page)).taxiCards[0];
  await box.fill(taxi.name);
  await expect(heading(page, 'Taxi cards')).toBeVisible();
  await box.fill('zzz');
  await expect(page.locator('.ph-found')).toContainText('Nothing found for “zzz”.');
  await box.fill('');
  await expect(view(page, 'Phrases')).toBeVisible();
});

test('the edit view and its forms close with Back, which asks before losing typing', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page);
  await edit(page);
  await expect(page.getByLabel('Language')).toHaveValue('pt-PT');
  await row(page, 'Desculpe').click();
  await expect(heading(page, 'Edit phrase')).toBeVisible();
  await page.goBack();
  await expect(heading(page, 'Edit phrases')).toBeVisible();

  await row(page, 'Desculpe').click();
  await page.getByLabel('In Portuguese').fill('Com licença');
  await page.goBack();
  await expect(dialog(page)).toContainText('Leave without saving?');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('In Portuguese')).toHaveValue('Com licença');
  await save(page).dblclick();
  await expect(row(page, 'Com licença')).toHaveCount(1);
  await expect(heading(page, 'Edit phrases')).toBeVisible();

  // Done and Back both end up in the list, and then where we came from.
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(heading(page, 'Phrases')).toBeVisible();
  await page.goBack();
  await expect(heading(page, 'Bookings')).toBeVisible();
  await errs.check();
});

test('deleting asks first: a phrase, a taxi card and a group', async ({ page }) => {
  await open(page);
  const was = await stored(page);
  await edit(page);
  const del = form(page).getByRole('button', { name: 'Delete', exact: true });
  await row(page, 'Desculpe').click();
  await del.click();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(form(page)).toBeVisible();
  await del.click();
  await dialog(page).getByRole('button', { name: 'Delete phrase' }).click();
  await expect(form(page)).toHaveCount(0);
  await expect(row(page, 'Desculpe')).toHaveCount(0);

  await page.getByRole('button', { name: 'Delete Food' }).click();
  await expect(dialog(page)).toContainText('Its 3 phrases will be deleted too.');
  await dialog(page).getByRole('button', { name: 'Delete group' }).click();
  await expect(heading(page, 'Food')).toHaveCount(0);

  await view(page, 'Taxi cards').click();
  await page.locator('.ph-row').first().click();
  await del.click();
  await dialog(page).getByRole('button', { name: 'Delete card' }).click();
  await expect(page.locator('.ph-row')).toHaveCount(was.taxiCards.length - 1);
  const now = await stored(page);
  expect(now.groups[0].phrases).toHaveLength(was.groups[0].phrases.length - 1);
  expect(now.groups).toHaveLength(was.groups.length - 1);
  expect(now.taxiCards).toEqual(was.taxiCards.slice(1));
});

test('a form keeps its own phrase and typing while someone else changes the list', async ({ page, context }) => {
  await open(page);
  await edit(page);
  await row(page, 'Desculpe').click();
  await page.getByLabel('In Portuguese').fill('Com licença');
  // Someone else deletes Hello, the first phrase.
  const other = await context.newPage();
  await other.goto('./' + T + 'phrases/edit');
  await row(other, 'Olá').click();
  await form(other).getByRole('button', { name: 'Delete', exact: true }).click();
  await dialog(other).getByRole('button', { name: 'Delete phrase' }).click();
  await expect(row(other, 'Olá')).toHaveCount(0);

  await expect(page.getByLabel('In Portuguese')).toHaveValue('Com licença');
  await save(page).click();
  await expect(form(page)).toHaveCount(0);
  const basics = (await stored(page)).groups[0].phrases;
  expect(basics.map((p: any) => p.local)).toEqual(['Obrigado / Obrigada', 'Por favor', 'Com licença', 'Fala inglês?']);
});

test('the emergency card is edited from the card, and keeps a number added elsewhere', async ({ page, context }) => {
  await open(page);
  await expect(page.getByRole('button', { name: 'Emergency card' })).toHaveCount(1);
  const start = async (p: Page) => {
    await p.getByRole('button', { name: 'Emergency card' }).click();
    await card(p).getByRole('button', { name: 'Edit card' }).click();
    await expect(heading(p, 'Emergency card')).toBeVisible();
  };
  await start(page);
  const other = await context.newPage();
  await other.goto('./' + T + 'phrases');
  await start(other);
  await other.getByRole('button', { name: 'Add a number' }).click();
  await other.getByLabel('What it’s for').last().fill('Hotline');
  await save(other).click();
  await expect(form(other)).toContainText('Add the number for Hotline');
  await other.getByLabel('Number', { exact: true }).last().fill('300');
  await save(other).click();
  await expect(form(other)).toHaveCount(0);

  await page.getByLabel('Notes for whoever helps you').fill('Allergic to nuts');
  await save(page).click();
  await expect(form(page)).toHaveCount(0);
  const pb = await stored(page);
  expect(pb.emergencyNotes).toBe('Allergic to nuts');
  expect(pb.emergency.at(-1)).toEqual({ label: 'Hotline', number: '300' });
});

test('a new phrasebook: language, common phrases, then filling one in', async ({ page }) => {
  const errs = watchErrors(page);
  await open(page, "pb.groups = []; pb.taxiCards = []; pb.language = pb.languageName = '';");
  await page.getByLabel('Language').selectOption('ja');
  await expect(page.getByLabel('Language')).toHaveCount(0);
  await page.getByRole('button', { name: 'Common phrases' }).click();
  await expect(page.locator('.ph-todo')).toContainText('30 still to fill in');
  await row(page, 'Thank you').click();
  await expect(form(page).getByRole('link', { name: 'Open Google Translate' })).toHaveAttribute('href', /tl=ja&text=Thank%20you/);
  await page.getByLabel('In Japanese').fill('ありがとうございます');
  await save(page).click();
  await expect(page.locator('.ph-hero')).toContainText('Japanese, 1 ready to use');
  await expect(page.locator('.ph-todo')).toContainText('29 still to fill in');
  await row(page, 'ありがとう').click();
  await expect(card(page).locator('.sc-big')).toHaveAttribute('lang', 'ja');
  await errs.check();
});

test('Arabic, Thai and Japanese fit the screen, read the right way and have room for their marks', async ({ page }) => {
  await open(page);
  for (const [lang, words, dir, tall] of [
    ['ar', 'من فضلك خذني إلى هذا العنوان', 'rtl', 1.5],
    ['th', 'กรุณาพาฉันไปที่อยู่นี้ด้วย', 'ltr', 1.5],
    ['ja', 'この住所までお願いします', 'ltr', 1.15],
  ] as const) {
    await stored(page, `pb.language = '${lang}'; pb.groups = [{ name: 'Basics', phrases: [{ en: 'Please take me to this address', local: '${words}', roman: '' }] }];`);
    await page.reload();
    await noSideScroll(page);
    await row(page, words).click();
    const big = card(page).locator('.sc-big');
    await expect(big).toHaveText(words);
    const m = await big.evaluate((e) => {
      const s = getComputedStyle(e);
      return { dir: s.direction, tall: parseFloat(s.lineHeight) / parseFloat(s.fontSize), wide: e.scrollWidth > e.clientWidth + 1 };
    });
    expect(m.dir).toBe(dir);
    expect(m.tall).toBeCloseTo(tall, 1);
    expect(m.wide).toBe(false);
  }
});

test('everything to tap is big enough, in the list and in the edit view', async ({ page }) => {
  await open(page);
  const small = () => page.locator('main section button, main section input, main section select').evaluateAll((els) =>
    els.filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 40 || r.width < 40); }).map((e) => e.textContent));
  expect(await small()).toEqual([]);
  await edit(page);
  expect(await small()).toEqual([]);
  await noSideScroll(page);
});

test('a first group of your own opens ready to fill, and a search can always be cleared', async ({ page }) => {
  await open(page, 'pb.groups = []; pb.taxiCards = [];');
  await page.getByRole('button', { name: 'New group' }).click();
  await dialog(page).getByRole('textbox').fill('Trains');
  await dialog(page).getByRole('textbox').press('Enter');
  await expect(heading(page, 'Trains')).toBeVisible();
  await page.getByRole('button', { name: 'Add a phrase to Trains' }).click();
  await page.getByLabel('In English').fill('One ticket');
  await save(page).click();
  await expect(row(page, 'One ticket')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByLabel('Search phrases').fill('ticket');
  await edit(page);
  await row(page, 'One ticket').click();
  await form(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Delete phrase' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByLabel('Search phrases').fill('');
  await expect(view(page, 'Phrases')).toBeVisible();
});
