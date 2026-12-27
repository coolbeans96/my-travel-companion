import { expect, test, type Page } from '@playwright/test';
import { addDemo } from './helpers';

const T = '#/trip/demo-lisbon-porto/';

/** Add two bookings, so every filter has something to count. */
async function open(page: Page, font = '') {
  await addDemo(page);
  if (font) await page.addStyleTag({ content: `* { font-family: ${font} !important; }` });
  await page.goto('./' + T + 'bookings');
  for (const status of ['To book', 'To buy on the day']) {
    await page.getByRole('button', { name: 'Add booking' }).click();
    await page.getByLabel('Name', { exact: true }).fill(`Boat to Nara, ${status}`);
    await page.getByLabel('Status', { exact: true }).selectOption(status);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('form.editor')).toHaveCount(0);
  }
}

for (const width of [320, 384])
  for (const font of ['', 'Verdana'])
    test(`Bookings buttons line up in rows at ${width} px${font && ' with wide lettering'}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 760 });
      await open(page, font);
      const m = await page.evaluate(() => {
        const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].map((el) => {
          const r = el.getBoundingClientRect();
          return { top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), cut: el.scrollWidth > el.clientWidth };
        });
        return { panel: all('.dayhero'), title: all('.hd-name, .hd-row > button'), filter: all('.bk-filter button'), view: all('.viewbtns button'), page: document.documentElement.scrollWidth };
      });
      expect(m.page).toBe(width);
      expect(m.filter).toHaveLength(4);
      expect(m.view).toHaveLength(2);
      expect(m.title[1].left).toBeGreaterThanOrEqual(m.title[0].right);
      for (const row of [m.filter, m.view]) {
        expect(new Set(row.map((b) => b.top)).size).toBe(1);
        expect(Math.max(...row.map((b) => b.w)) - Math.min(...row.map((b) => b.w))).toBeLessThanOrEqual(2);
        expect(row.some((b) => b.cut)).toBe(false);
      }
      // Both rows end at the same edge as the header panel.
      expect(Math.abs(m.view[1].right - m.panel[0].right)).toBeLessThanOrEqual(1);
      expect(Math.abs(m.filter[3].right - m.panel[0].right)).toBeLessThanOrEqual(2);
    });

test('the filters pick one kind, and All brings the rest back', async ({ page }) => {
  await open(page);
  const cards = page.locator('article.bk');
  const total = await cards.count();
  await page.getByRole('button', { name: '1 to buy on the day' }).click();
  await expect(cards).toHaveCount(1);
  // The filter is still on after a look at the booking.
  await cards.getByRole('button', { name: /^Edit / }).click();
  await page.goBack();
  await expect(cards).toHaveCount(1);
  await page.getByRole('button', { name: `${total} in all` }).click();
  await expect(cards).toHaveCount(total);
});

test('a booking with no reference, ticket or map link has no empty strip under it', async ({ page }) => {
  await open(page);
  await expect(page.locator('article.bk', { hasText: 'Boat to Nara, To book' }).locator('.bk-stub')).toBeHidden();
  await expect(page.locator('article.bk', { hasText: 'XY202 home' }).locator('.bk-stub')).toBeVisible();
});

test('Save stays in view above the bottom bar while a booking is edited', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /^Edit XY202/ }).click();
  const save = page.getByRole('button', { name: 'Save', exact: true });
  for (const y of [0, 500, 99999]) {
    await page.evaluate((to) => scrollTo(0, to), y);
    await expect(save).toBeInViewport({ ratio: 1 });
    // Nothing is drawn over it.
    expect(await save.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })).toBe(true);
  }
});
