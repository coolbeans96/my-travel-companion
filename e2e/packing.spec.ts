import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

const T = 'demo-lisbon-porto';
const table = (page: Page) => page.getByRole('table', { name: 'Packing list' });
const items = (page: Page) => page.locator('.pt td.item span').allInnerTexts();
const cats = (page: Page) => page.locator('.pt [data-cat]').evaluateAll((l) => l.map((b) => (b.closest('tr') as HTMLElement).dataset.c));
const box = (page: Page) => page.getByLabel(/^Add or find an item/);
const who = (page: Page, name: string) => page.getByRole('group', { name: 'Whose list' }).getByRole('button', { name });

/** Change the trip on this phone from outside the screen, as when a change arrives from another phone. */
const outside = (page: Page, code: string) => page.evaluate(([id, body]) => new Promise<void>((done, fail) => {
  const open = indexedDB.open('travel-companion');
  open.onerror = () => fail(open.error);
  open.onsuccess = () => {
    const tx = open.result.transaction('trips', 'readwrite');
    const s = tx.objectStore('trips');
    const get = s.get(id);
    get.onsuccess = () => { const t = get.result; new Function('t', body)(t); s.put(t); };
    tx.oncomplete = () => { open.result.close(); done(); };
    tx.onerror = () => fail(tx.error);
  };
}), [T, code]);
const stored = (page: Page) => page.evaluate((id) => new Promise<any>((done) => {
  const open = indexedDB.open('travel-companion');
  open.onsuccess = () => {
    const get = open.result.transaction('trips').objectStore('trips').get(id);
    get.onsuccess = () => { open.result.close(); done(get.result.packing); };
  };
}), T);

async function openPacking(page: Page, code = '') {
  await addDemo(page);
  if (code) await outside(page, code);
  await page.goto('./#/trip/' + T + '/packing');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Packing', level: 2 })).toBeVisible();
}

/** Real touches: hold a name, slide it by dy, let go. */
async function holdAndSlide(page: Page, name: string, dy: number, { hold = 450, during = async () => {} } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const target = page.locator('.pt').getByRole('button', { name }).first();
  await target.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const r = (await target.boundingBox())!;
  const x = r.x + 16;
  const y = r.y + 16;
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x, y: at }] });
  await send('touchStart', y);
  await page.waitForTimeout(hold);
  for (let i = 1; i <= 10; i++) {
    await send('touchMove', y + (dy * i) / 10);
    await page.waitForTimeout(16);
    if (i === 5) await during();
  }
  await send('touchEnd');
}

const CLOTHES = `const it=(id,name,category,need=['ana','ben'],o={})=>({id,name,category,travellerIds:need,shared:false,packedBy:[],...o});
  t.packing.items=[it('p','Passport','Documents and money',undefined,{packedBy:['ana','ben']}),it('a','Socks','Clothing'),it('b','Jacket','Clothing'),it('h','Hat','Clothing',['ben']),
  it('c','Charger','Electronics'),it('s','Adapter','Electronics',undefined,{shared:true,packedBy:['ben']}),it('o','Tent','Other')];`;

/** Words split over two lines because their column is too narrow. */
const splitWords = (page: Page) => page.locator('.pt td.item span, .pt [data-cat]').evaluateAll((l) => l.flatMap((el) => {
  const out: string[] = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode())
    for (const m of n.textContent!.matchAll(/[A-Za-z]+/g)) {
      const r = document.createRange();
      r.setStart(n, m.index);
      r.setEnd(n, m.index + m[0].length);
      if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) out.push(m[0]);
    }
  return out;
}));

for (const width of [320, 360, 412])
  test(`the packing table fits and works at ${width} px`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: 800 });
    await openPacking(page, CLOTHES + `t.packing.items.find(k=>k.id==='b').name='Comfortable walking shoes';`);
    await noSideScroll(page);
    expect(await splitWords(page)).toEqual([]);
    // Level with the panel above on both sides, and the headings level with each other.
    const edges = await page.evaluate(() => ['.dayhero', '.pt', '.pk-luggage'].map((s) => document.querySelector(s)!.getBoundingClientRect()).map((r) => [r.left, r.right].map(Math.round).join()));
    expect(new Set(edges).size, edges.join(' | ')).toBe(1);
    const tops = await page.locator('.pt thead tr').first().locator('th').evaluateAll((l) => l.map((th) => {
      const r = document.createRange();
      r.selectNodeContents(th.querySelector('button') ?? th);
      return Math.round(r.getBoundingClientRect().top);
    }));
    expect(Math.max(...tops) - Math.min(...tops), tops.join()).toBeLessThanOrEqual(1);
    const colours = await page.locator('.pt td.cat').evaluateAll((l) => l.map((e) => getComputedStyle(e).backgroundColor));
    expect(new Set(colours).size).toBe(colours.length);
    // No word is broken in two in the narrow category column.
    const cut = await page.locator('.pt td.cat, .pt td.item').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    expect(cut).toBe(0);
    await expect(page.locator('.dayhero')).toContainText('3 of 12 packed');
    await table(page).getByLabel('Socks: packed by Ana').click();
    await expect(table(page).getByLabel('Socks: packed by Ana')).toBeChecked();
    await expect(page.locator('.dayhero')).toContainText('4 of 12 packed');
    // Ben has the adapter: only he can untick it.
    await expect(table(page).getByLabel('Adapter: packed by Ana')).toHaveCount(0);
    await who(page, 'Ana').click();
    await expect(page.locator('.dayhero')).toContainText('3 of 6 packed');
    expect(await items(page)).toEqual(['Passport', 'Socks', 'Comfortable walking shoes', 'Charger', 'Adapter', 'Tent']);
    await expect(table(page)).toContainText('Shared, Ben has it');
    await expect(table(page).getByLabel('Adapter: packed by Ana')).toBeDisabled();
    await noSideScroll(page);
    // The headings stay in view while the list scrolls.
    await page.setViewportSize({ width, height: 420 });
    await page.locator('.pt td.item').last().evaluate((e) => e.scrollIntoView({ block: 'end' }));
    const gap = await page.evaluate(() => document.querySelector('.pt thead')!.getBoundingClientRect().top - document.querySelector('.tripbar')!.getBoundingClientRect().bottom);
    expect(Math.abs(gap)).toBeLessThan(2);
    // Whose list is showing is remembered on this phone.
    await page.reload();
    await expect(who(page, 'Ana')).toHaveAttribute('aria-pressed', 'true');
    await errors.check();
  });

test('who needs an item is changed in the table, and can be undone', async ({ page }) => {
  await openPacking(page, CLOTHES);
  await table(page).getByLabel('Passport: needed by Ben').click({ force: true });
  await expect(table(page).getByLabel('Passport: packed by Ben')).toHaveCount(0);
  await expect(page.locator('.toast')).toContainText('Ben no longer needs Passport. Their tick is cleared');
  // The last person can't be taken off, and the circle goes back on.
  await table(page).getByLabel('Passport: needed by Ana').click({ force: true });
  await expect(page.locator('.toast')).toContainText('Someone has to need it');
  await expect(table(page).getByLabel('Passport: needed by Ana')).toBeChecked();
  await page.locator('.toast').waitFor({ state: 'detached' });
  await table(page).getByLabel('Adapter: needed by Ben').click({ force: true });
  await expect(page.locator('.pt td.item small')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.pt td.item small')).toHaveText('Shared');
  expect((await stored(page)).items.find((k: any) => k.id === 's')).toMatchObject({ travellerIds: ['ana', 'ben'], shared: true, packedBy: ['ben'] });
});

test('adding: repeats are pointed out, several go to their own categories, and Undo takes them off', async ({ page }) => {
  const errors = watchErrors(page);
  await openPacking(page, CLOTHES);
  await box(page).fill('sock');
  await expect(page.locator('.pk-found')).toContainText('Already on the list');
  await expect(page.getByRole('button', { name: 'Add anyway' })).toBeVisible();
  expect(await items(page)).toEqual(['Socks']);
  // Done on the keyboard doesn't add it again.
  await page.keyboard.press('Enter');
  expect((await stored(page)).items.length).toBe(7);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(box(page)).toBeFocused();
  expect((await items(page)).length).toBe(7);

  await box(page).fill('rope');
  await page.locator('.pk-cats').getByRole('button', { name: 'Electronics' }).click();
  await box(page).fill('rope, sunscreen, tarp');
  await expect(page.getByLabel('Category for rope')).toHaveValue('Electronics');
  await expect(page.getByLabel('Category for sunscreen')).toHaveValue('Toiletries and medicine');
  await page.getByLabel('Category for tarp').selectOption('Clothing');
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Add', exact: true }).first().click();
  await expect(page.locator('.toast')).toContainText('Added 3 items');
  // Shown in green for a moment, then like the rest.
  await expect(page.locator('.pt tr.new')).toHaveCount(3);
  await expect(page.locator('.pt tr.new')).toHaveCount(0, { timeout: 6000 });
  await expect(box(page)).toHaveValue('');
  const got = (await stored(page)).items.slice(-3).map((k: any) => [k.name, k.category, k.travellerIds.join()]);
  expect(got).toEqual([['rope', 'Electronics', 'ana,ben'], ['sunscreen', 'Toiletries and medicine', 'ana,ben'], ['tarp', 'Clothing', 'ana,ben']]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.pt td.item')).toHaveCount(7);

  // On one person's list, new things and ideas are theirs only.
  await who(page, 'Ana').click();
  await box(page).fill('hat');
  await expect(page.locator('.pk-found')).toContainText('Hat, in Clothing, needed by Ben');
  await box(page).fill('scarf');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pt td.item', { hasText: 'scarf' })).toBeVisible();
  await box(page).blur();
  await box(page).tap();
  await page.locator('.sh-ideas button').first().tap();
  await expect(page.locator('.toast')).toContainText('Added to');
  await expect(page.locator('.sh-ideas')).toBeVisible();
  await expect(page.locator('.sh-ideas button:not(.more)')).toHaveCount(1);
  expect((await stored(page)).items.slice(-2).map((k: any) => k.travellerIds.join())).toEqual(['ana', 'ana']);
  // The first tap elsewhere does its own job, and closes the ideas.
  await table(page).getByLabel('Socks: packed by Ana').tap();
  await expect(table(page).getByLabel('Socks: packed by Ana')).toBeChecked();
  await expect(page.locator('.sh-ideas')).toHaveCount(0);
  await errors.check();
});

test('hold and slide moves items and categories; a tap and a swipe still do their own thing', async ({ page }) => {
  const errors = watchErrors(page);
  await openPacking(page, CLOTHES);
  await holdAndSlide(page, 'Edit Socks', 60);
  await expect(page.locator('.toast')).toContainText('Moved “Socks”');
  await expect(page.locator('.pt .pk-edit')).toHaveCount(0);
  expect((await items(page)).slice(0, 4)).toEqual(['Passport', 'Jacket', 'Socks', 'Hat']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => items(page)).toEqual(['Passport', 'Socks', 'Jacket', 'Hat', 'Charger', 'Adapter', 'Tent']);

  // Never out of its own category, however far it's pulled.
  await holdAndSlide(page, 'Edit Hat', -400);
  await expect.poll(async () => (await items(page)).slice(0, 4)).toEqual(['Passport', 'Hat', 'Socks', 'Jacket']);

  // A closed category moves too, and stays closed.
  await page.locator('.pt').getByRole('button', { name: 'Documents and money' }).tap();
  await expect(page.locator('.pt .fold-row')).toContainText('✓ All packed');
  await holdAndSlide(page, 'Documents and money', 200);
  await expect.poll(async () => (await cats(page))[0]).toBe('Clothing');
  await expect(page.locator('.pt .fold-row')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.pt .fold-row')).toHaveCount(1);
  expect((await cats(page))[0]).toBe('Clothing');

  // A quick swipe scrolls and moves nothing.
  const before = await items(page);
  await page.setViewportSize({ width: 412, height: 500 });
  await page.evaluate(() => scrollTo(0, 0));
  await holdAndSlide(page, 'Edit Jacket', -150, { hold: 30 });
  expect(await items(page)).toEqual(before);
  // Holding without moving does nothing; a tap opens the form.
  await holdAndSlide(page, 'Edit Socks', 0);
  await expect(page.locator('.pt .pk-edit')).toHaveCount(0);
  await page.waitForTimeout(150);
  await page.getByRole('button', { name: 'Edit Socks' }).tap();
  await expect(page.getByRole('form', { name: 'Edit Socks' })).toBeVisible();
  await page.getByRole('form', { name: 'Edit Socks' }).getByLabel('Category').selectOption('Other');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => (await stored(page)).items.find((k: any) => k.id === 'a').category).toBe('Other');

  // Sorted another way there's nothing to move.
  await page.getByRole('button', { name: 'Item', exact: true }).click();
  await holdAndSlide(page, 'Edit Hat', 60);
  await expect(page.locator('.toast')).toContainText('Tap the Category heading first');
  await errors.check();
});

test('moving on one person’s list, and with the keyboard', async ({ page }) => {
  await openPacking(page, CLOTHES);
  await who(page, 'Ana').click();
  await holdAndSlide(page, 'Edit Jacket', -60);
  await expect.poll(async () => (await stored(page)).items.map((k: any) => k.id).join('')).toBe('pbahcso');
  await page.locator('.pt').getByRole('button', { name: /^Clothing/ }).focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(async () => (await stored(page)).categories.slice(0, 2)).toEqual(['Clothing', 'Documents and money']);
  await expect(page.locator('.pt').getByRole('button', { name: /^Clothing/ })).toBeFocused();
});

test('a change from another phone while something is being moved is kept', async ({ page }) => {
  const errors = watchErrors(page);
  await openPacking(page, CLOTHES);
  // A second window ticks something, so the table hears about it mid-move.
  const other = await page.context().newPage();
  await other.goto('./#/trip/' + T + '/packing');
  await expect(table(other)).toBeVisible();
  await page.bringToFront();
  await holdAndSlide(page, 'Edit Socks', 60, {
    during: async () => {
      await table(other).getByLabel('Jacket: packed by Ben').evaluate((e) => (e as HTMLElement).click());
      await expect(page.locator('.dayhero')).toContainText('4 of 12 packed');
      await expect(page.locator('.pt.moving .lift')).not.toHaveCount(0);
      await outside(page, `t.packing.items=t.packing.items.filter(k=>k.id!=='h');t.packing.items.find(k=>k.id==='c').packedBy=['ana'];t.packing.items.push({id:'n',name:'Gloves',category:'Clothing',travellerIds:['ana'],shared:false,packedBy:[]});`);
      await page.waitForTimeout(100);
    },
  });
  await expect.poll(async () => (await stored(page)).items.map((k: any) => k.id).join('')).toBe('pbacson');
  expect((await stored(page)).items.find((k: any) => k.id === 'c').packedBy).toEqual(['ana']);
  expect((await stored(page)).items.find((k: any) => k.id === 'b').packedBy).toEqual(['ben']);
  await page.reload();
  await expect.poll(() => items(page)).toEqual(['Passport', 'Jacket', 'Socks', 'Gloves', 'Charger', 'Adapter', 'Tent']);
  await errors.check();
});

test('changes from another phone are kept by the form, Undo and a new item', async ({ page }) => {
  await openPacking(page, CLOTHES);
  // The category is renamed elsewhere while an item's form is open.
  await page.getByRole('button', { name: 'Edit Socks' }).click();
  const form = page.locator('.pt .pk-edit');
  await outside(page, `t.packing.categories=t.packing.categories.map(c=>c==='Clothing'?'Clothes':c);for(const k of t.packing.items)if(k.category==='Clothing')k.category='Clothes'`);
  await form.getByLabel('Item').fill('Long socks');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Edit Long socks' })).toBeVisible();
  let p = await stored(page);
  expect(p.items.find((k: any) => k.id === 'a')).toMatchObject({ name: 'Long socks', category: 'Clothes' });
  expect(p.categories).not.toContain('Clothing');

  // Someone joins between taking Ben off and Undo: they stay.
  await table(page).getByLabel('Jacket: needed by Ben').click({ force: true });
  await expect(page.locator('.toast')).toContainText('no longer needs Jacket');
  await outside(page, `t.travellers.push({id:'cy',name:'Cy',short:'C'});t.packing.items.find(k=>k.id==='b').travellerIds.push('cy')`);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await stored(page)).items.find((k: any) => k.id === 'b').travellerIds).toEqual(['ana', 'ben', 'cy']);

  // And they get what's added next.
  await expect(who(page, 'Cy')).toBeVisible();
  await box(page).fill('rope');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await stored(page)).items.at(-1)).toMatchObject({ name: 'rope', travellerIds: ['ana', 'ben', 'cy'] });

  // A category isn't closed over an open form.
  await page.getByRole('button', { name: 'Edit Long socks' }).click();
  await page.locator('.pt').getByRole('button', { name: /^Clothes/ }).first().click();
  await expect(page.locator('.toast')).toContainText('Save or cancel your edit first');
  await expect(form).toBeVisible();
});

test('categories: a new name and emoji, remove and undo', async ({ page }) => {
  const errors = watchErrors(page);
  await openPacking(page, CLOTHES);
  await page.locator('.pt').getByRole('button', { name: /^Clothing/ }).click();
  await page.locator('.pk-manage > summary').click();
  const manage = page.locator('.pk-manage');
  // Typed in place, and saved on leaving the row.
  await manage.getByLabel('Name of Clothing').fill('other');
  await page.keyboard.press('Enter');
  await expect(page.locator('.toast')).toContainText('already a category');
  await expect(manage.getByLabel('Name of Clothing')).toHaveValue('Clothing');
  await manage.getByLabel('Emoji for Clothing').tap();
  await page.keyboard.insertText('🧦');
  await manage.getByLabel('Name of Clothing').tap();
  await manage.getByLabel('Name of Clothing').fill('Clothes');
  await expect(manage.getByLabel('Name of Clothing')).toBeFocused();
  await manage.getByLabel('Name of Electronics').tap();
  await expect(page.locator('.toast')).toContainText('Saved');
  await expect(manage.getByLabel('Name of Electronics')).toBeFocused();
  await expect(page.locator('.pt .fold-row')).toContainText('🧦Clothes'); // still closed
  expect((await stored(page)).items.filter((k: any) => k.category === '🧦 Clothes').length).toBe(3);
  await noSideScroll(page);
  await manage.getByRole('button', { name: 'Remove Clothes' }).click();
  await expect(page.locator('.toast')).toContainText('Its 3 items are now in Other');
  await expect(page.locator('.pt [data-c="🧦 Clothes"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.pt [data-c="🧦 Clothes"]')).toHaveCount(1);
  expect((await stored(page)).categories[1]).toBe('🧦 Clothes');
  await errors.check();
});

for (const width of [320, 360])
  test(`the allowance buttons share one line at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openPacking(page);
    await page.locator('.pk-luggage > summary').click();
    const m = await page.locator('.lg-ways .btn').evaluateAll((l) => l.map((b) => [Math.round(b.getBoundingClientRect().top), b.scrollWidth > b.clientWidth + 1]));
    expect(m.length).toBe(2);
    expect(m[0][0]).toBe(m[1][0]);
    expect(m.some((x) => x[1])).toBe(false);
    await noSideScroll(page);
    await box(page).tap();
    await expect(page.locator('.dayhero')).toContainText('Use commas to add multiple items.');
  });

test('four people: the page stays still, the table slides, and names stay in view', async ({ page }) => {
  await openPacking(page, CLOTHES + `t.travellers.push({id:'al',name:'Alexandra',short:'Al'},{id:'ch',name:'Christopher',short:'Ch'});`);
  await noSideScroll(page);
  const pt = page.locator('.pt.wide');
  expect(await pt.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  await pt.evaluate((e) => { e.scrollLeft = 200; });
  await expect.poll(() => pt.evaluate((e) => Math.round(e.querySelector('td.item')!.getBoundingClientRect().left - e.getBoundingClientRect().left))).toBe(0);
  await holdAndSlide(page, 'Edit Socks', 60, {
    during: async () => expect(await pt.evaluate((e) => Math.round(e.querySelector('td.item.lift')!.getBoundingClientRect().left - e.getBoundingClientRect().left))).toBe(0),
  });
  await expect(page.locator('.toast')).toContainText('Moved “Socks”');
  await expect(page.getByRole('group', { name: 'Whose list' }).locator('.pk-av')).toHaveText(['An', 'B', 'Al', 'C']);
  await who(page, 'Alexandra').click();
  await expect(page.locator('.pt-none')).toBeVisible();
  await box(page).fill('book');
  await page.keyboard.press('Enter');
  await expect(page.locator('.pt.wide')).toHaveCount(0);
  await expect(page.locator('.pt td.item')).toHaveCount(1);
});

test('someone travelling alone sees no names, just ticks', async ({ page }) => {
  await openPacking(page, `t.travellers=t.travellers.slice(0,1);for(const k of t.packing.items){k.travellerIds=['ana'];k.shared=false;k.packedBy=k.packedBy.filter(x=>x==='ana')}`);
  await expect(page.locator('.pk-who')).toHaveCount(0);
  await expect(table(page).getByRole('button', { name: /still has to pack first/ })).toHaveText('Packed');
  await box(page).fill('book');
  await expect(page.locator('.pk-pickwho')).toHaveCount(0);
  await expect(page.locator('.pt-none')).toHaveText('Not on the list yet. Tap Add to put it on.');
});

test('view-only: a tick goes back and says why', async ({ page }) => {
  await page.route(/googleapis\.com|firebase/, (r) => r.abort());
  await addDemo(page);
  await page.evaluate((id) => new Promise<void>((done) => {
    const open = indexedDB.open('travel-companion');
    open.onsuccess = () => {
      const tx = open.result.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ key: 'share:' + id, value: { shareId: 'test', role: 'viewer', ownerName: 'Ana' } });
      tx.oncomplete = () => { open.result.close(); done(); };
    };
  }), T);
  await page.goto('./#/trip/' + T + '/packing');
  await page.reload();
  const tick = table(page).getByLabel('Passport: packed by Ben');
  await tick.click();
  await expect(page.locator('.toast')).toContainText('view-only');
  await expect(tick).not.toBeChecked();
  await box(page).fill('book');
  await page.keyboard.press('Enter');
  await expect(page.locator('.toast')).toContainText('view-only');
  await expect(box(page)).toHaveValue('book');
});
