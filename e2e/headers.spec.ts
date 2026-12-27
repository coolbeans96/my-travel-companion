import { expect, test } from '@playwright/test';
import { addDemo } from './helpers';

const TABS = [
  ['itinerary/overview', 'Plan', ''], ['bookings', 'Bookings', 'Add booking'], ['expenses', 'Expenses', 'Add expense'],
  ['places', 'Places', 'Add place'], ['shopping', 'Shopping', ''], ['packing', 'Packing', ''], ['phrases', 'Phrases', 'Edit'], ['settings', 'Trip settings', ''],
] as const;

for (const width of [320, 412])
  test(`every section has the same header at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await addDemo(page);
    const seen: unknown[] = [];
    for (const [tab, title, button] of TABS) {
      await page.goto('./#/trip/demo-lisbon-porto/' + tab);
      if (tab.startsWith('itinerary')) await page.locator('.days .ov').click();
      const head = page.locator('main .dayhero', { has: page.locator('.hd-row') });
      await expect(head.getByRole('heading', { level: 2 })).toHaveText(title);
      // Plan has its days on this line instead.
      if (title !== 'Plan') await expect(head.locator('.hd-name .meta')).toHaveText(/\w/);
      if (button) await expect(head.locator('.hd-row').getByRole('button', { name: button, exact: true })).toBeVisible();
      const m = await head.evaluate((el) => {
        const p = el.getBoundingClientRect();
        const icon = el.querySelector('.hd-row > .ic svg')!.getBoundingClientRect();
        const h = el.querySelector('h2')!;
        const b = el.querySelector('.hd-row > button')?.getBoundingClientRect();
        return {
          same: [p.left, p.right, icon.left - p.left, icon.width, h.getBoundingClientRect().left - p.left].map(Math.round).join() + getComputedStyle(h).fontSize,
          gap: b ? Math.round(p.right - b.right) : null,
          cut: [...el.querySelectorAll<HTMLElement>('button, h2')].some((x) => x.scrollWidth > x.clientWidth + 1),
          page: document.documentElement.scrollWidth,
        };
      });
      seen.push(m.same);
      if (m.gap !== null) expect(m.gap, `${title}: its button's distance from the edge`).toBe(13);
      expect(m.cut, `${title}: cut off`).toBe(false);
      expect(m.page).toBe(width);
    }
    expect(new Set(seen).size, seen.join(' | ')).toBe(1);
  });

test('the packing header follows whoever’s list is showing', async ({ page }) => {
  await addDemo(page);
  await page.goto('./#/trip/demo-lisbon-porto/packing');
  const head = page.locator('main .dayhero');
  await expect(head).toContainText('1 of 6 packed');
  await head.getByRole('button', { name: 'Ana' }).click();
  await expect(head).toContainText('1 of 3 packed');
  await expect(head.getByRole('button', { name: 'Ana' })).toHaveAttribute('aria-pressed', 'true');
});
