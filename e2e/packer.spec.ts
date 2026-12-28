import { expect, test, type Page } from '@playwright/test';
import { addDemo, noSideScroll, watchErrors } from './helpers';

const T = 'demo-lisbon-porto';
const table = (page: Page) => page.getByRole('table', { name: 'Packing list' });
const row = (page: Page, name: string) => page.locator('.pt tbody tr', { has: page.getByRole('button', { name: 'Edit ' + name, exact: true }) });
const who = (page: Page, name: string) => page.getByRole('group', { name: 'Whose list' }).getByRole('button', { name });
const form = (page: Page) => page.locator('.pt .pk-edit');
const edit = (page: Page, name: string) => page.getByRole('button', { name: 'Edit ' + name, exact: true }).click();

const inTrip = (page: Page, code: string) => page.evaluate(([id, body]) => new Promise<any>((done) => {
  const open = indexedDB.open('travel-companion');
  open.onsuccess = () => {
    const tx = open.result.transaction('trips', 'readwrite');
    const s = tx.objectStore('trips');
    const get = s.get(id);
    get.onsuccess = () => { const t = get.result; new Function('t', body)(t); s.put(t); };
    tx.oncomplete = () => { open.result.close(); done(get.result.packing.items); };
  };
}), [T, code]);
const saved = async (page: Page, id: string) => (await inTrip(page, '')).find((k: any) => k.id === id);

const ITEMS = `const it=(id,name,category,need=['ana','ben'],o={})=>({id,name,category,travellerIds:need,shared:false,packedBy:[],...o});
  t.packing.items=[it('p','Passport','Documents and money',undefined,{packedBy:['ana']}),it('h','Hat','Clothing',['ben']),it('j','Jacket','Clothing'),
  it('c','Charger','Electronics',['ben'],{packer:'ana'}),it('s','Adapter','Electronics',undefined,{shared:true}),it('l','Lenses','Toiletries and medicine',['ben'],{packedBy:['ben']})];`;

async function openPacking(page: Page, code = ITEMS) {
  await addDemo(page);
  await inTrip(page, code);
  await page.goto('./#/trip/' + T + '/packing');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Packing', level: 2 })).toBeVisible();
}

for (const width of [320, 360, 412])
  test(`who packs it: handed over, back, and packed, at ${width} px`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: 800 });
    await openPacking(page);
    await noSideScroll(page);
    // A dashed box only on one person's things that aren't packed: Hat (+) and Charger (A).
    await expect(page.locator('.pt .give')).toHaveText(['+', 'A']);
    const boxes = await page.locator('.pt .give').evaluateAll((l) => l.map((b) => {
      const [r, c, s] = [b.getBoundingClientRect(), b.closest('td')!.getBoundingClientRect(), b.querySelector('span')!.getBoundingClientRect()];
      return { tap: r.height, fits: s.left >= c.left && s.right <= c.right, dashed: getComputedStyle(b.querySelector('span')!).borderTopStyle };
    }));
    for (const b of boxes) expect(b).toEqual({ tap: 49, fits: true, dashed: 'dashed' });

    await page.getByRole('button', { name: 'Ana packs Hat for Ben' }).click();
    await expect(page.locator('.toast')).toContainText('Ana packs Hat for Ben');
    await expect(table(page).getByLabel('Hat: packed by Ana')).not.toBeChecked();
    await expect(table(page).getByLabel('Hat: packed by Ben')).toHaveCount(0);
    expect(await saved(page, 'h')).toMatchObject({ packer: 'ana', travellerIds: ['ben'], packedBy: [] });
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
    await expect(table(page).getByLabel('Hat: packed by Ben')).toBeVisible();
    expect(await saved(page, 'h')).not.toHaveProperty('packer');

    // Packed: the dashed box goes, the letter stays, and the tick is kept under Ben.
    await table(page).getByLabel('Charger: packed by Ana').click();
    await expect(row(page, 'Charger')).toHaveClass(/done/);
    await expect(row(page, 'Charger').locator('.give')).toHaveCount(0);
    await expect(row(page, 'Charger').locator('.na b')).toHaveText('A');
    expect((await saved(page, 'c')).packedBy).toEqual(['ben']);
    await table(page).getByLabel('Charger: packed by Ana').click();
    await page.waitForTimeout(450);
    await page.getByRole('button', { name: 'Ana packs Charger. Give it back to Ben' }).click();
    await expect(table(page).getByLabel('Charger: packed by Ben')).not.toBeChecked();
    await errors.check();
  });

test('a double tap on a dashed box hands it over once, and doesn’t tick it', async ({ page }) => {
  await openPacking(page);
  await page.getByRole('button', { name: 'Ana packs Hat for Ben' }).dblclick();
  await expect(table(page).getByLabel('Hat: packed by Ana')).not.toBeChecked();
  await page.waitForTimeout(500);
  expect(await saved(page, 'h')).toMatchObject({ packer: 'ana', packedBy: [] });
  // A moment later a tap ticks as usual, and other items never wait.
  await table(page).getByLabel('Hat: packed by Ana').click();
  await expect(table(page).getByLabel('Hat: packed by Ana')).toBeChecked();
  await page.getByRole('button', { name: 'Ana packs Charger. Give it back to Ben' }).click();
  await table(page).getByLabel('Jacket: packed by Ana').click();
  await expect(table(page).getByLabel('Jacket: packed by Ana')).toBeChecked();
  await expect.poll(async () => (await saved(page, 'j')).packedBy).toEqual(['ana']);
});

test('each person’s own list says who packs what', async ({ page }) => {
  await openPacking(page, ITEMS + `Object.assign(t.packing.items.find(k=>k.id==='s'),{packer:'ben'})`);
  await expect(who(page, 'Ana')).toContainText('1 of 4');
  await who(page, 'Ana').click();
  await expect(page.locator('.pt td.item span')).toHaveText(['Passport', 'Jacket', 'Adapter', 'Charger']);
  await expect(page.locator('.pt td.cat').last()).toContainText('For Ben');
  await expect(row(page, 'Adapter')).toContainText('Ben packs it');
  await expect(table(page).getByLabel('Adapter: packed by Ana')).toBeDisabled();
  await table(page).getByLabel('Charger: packed by Ana').click();
  await expect(who(page, 'Ana')).toContainText('2 of 4');
  await who(page, 'Ben').click();
  await expect(row(page, 'Charger')).toContainText('Ana packs it');
  await expect(table(page).getByLabel('Charger: packed by Ben')).toBeChecked();
  await expect(table(page).getByLabel('Charger: packed by Ben')).toBeDisabled();
  await expect(row(page, 'Adapter')).toContainText('Also for Ana');
  await expect(table(page).getByLabel('Adapter: packed by Ben')).toBeEnabled();
  // A closed category doesn't hide what's packed for someone else, or the other way round.
  await who(page, 'Ana').click();
  await page.locator('.pt [data-cat]', { hasText: 'Electronics' }).click();
  await expect(page.locator('.pt .fold-row')).toContainText('0 of 1 packed');
  await expect(row(page, 'Charger')).toBeVisible();
});

test('the form: who packs it, for one person’s things and for both', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openPacking(page);
  await edit(page, 'Hat');
  await expect(form(page).locator('.pk-by label')).toHaveCount(2);
  await expect(form(page).getByRole('radio', { name: 'Ben' })).toBeChecked();
  await form(page).getByRole('radio', { name: 'Ana' }).check({ force: true });
  await expect(form(page).locator('.pk-by p')).toHaveText('On Ana’s list, and Ben sees “Ana packs it”.');
  // One line each, the circle beside the name.
  for (const l of await form(page).locator('.pk-by label').evaluateAll((all) => all.map((e) => ({ h: e.getBoundingClientRect().height, flex: getComputedStyle(e).display })))) expect(l).toEqual({ h: 44, flex: 'flex' });
  await noSideScroll(page);
  await form(page).getByRole('button', { name: 'Save' }).click();
  await expect(table(page).getByLabel('Hat: packed by Ana')).toBeVisible();

  await edit(page, 'Passport');
  await expect(form(page).locator('.pk-by label')).toHaveText(['Each their own', 'Anyone', 'AAna', 'BBen']);
  await form(page).getByRole('radio', { name: 'Ben' }).check({ force: true });
  await form(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.toast')).toContainText('A tick is cleared');
  expect(await saved(page, 'p')).toMatchObject({ packer: 'ben', shared: true, packedBy: [] });
  // Both need it: a plain letter, changed in the form.
  await expect(row(page, 'Passport').locator('.na b')).toHaveText('B');
  await expect(row(page, 'Passport').locator('.give')).toHaveCount(0);
  await edit(page, 'Passport');
  await form(page).getByRole('radio', { name: 'Anyone' }).check({ force: true });
  await form(page).getByRole('button', { name: 'Save' }).click();
  await expect(row(page, 'Passport')).toContainText('Shared');
  expect(await saved(page, 'p')).not.toHaveProperty('packer');
  // Saving only a new name leaves the rest alone.
  await edit(page, 'Lenses');
  await form(page).getByLabel('Item').fill('Contact lenses');
  await form(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.toast')).toHaveText(/^Saved/);
  expect(await saved(page, 'l')).toMatchObject({ name: 'Contact lenses', packedBy: ['ben'] });
});

test('who needs it changes around the packer, and Undo puts it back', async ({ page }) => {
  await openPacking(page, ITEMS + `Object.assign(t.packing.items.find(k=>k.id==='s'),{packer:'ana',packedBy:['ana','ben']})`);
  await table(page).getByLabel('Adapter: needed by Ana').click({ force: true });
  await expect(page.locator('.toast')).toContainText('Ana no longer needs Adapter');
  await expect(page.locator('.toast')).not.toContainText('cleared');
  expect(await saved(page, 's')).toMatchObject({ travellerIds: ['ben'], packer: 'ana', packedBy: ['ben'] });
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => saved(page, 's')).toMatchObject({ travellerIds: ['ana', 'ben'], packer: 'ana', shared: true });
  await expect(table(page).getByLabel('Adapter: packed by Ana')).toBeChecked();
  await table(page).getByLabel('Adapter: needed by Ben').click({ force: true });
  await expect.poll(async () => (await saved(page, 's')).travellerIds).toEqual(['ana']);
  expect(await saved(page, 's')).not.toHaveProperty('packer');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => saved(page, 's')).toMatchObject({ travellerIds: ['ana', 'ben'], packer: 'ana', shared: true });
  await expect(table(page).getByLabel('Adapter: packed by Ana')).toBeChecked();
});

test('packed on another phone meanwhile: a dashed box doesn’t wipe the tick', async ({ page }) => {
  await openPacking(page);
  await inTrip(page, `t.packing.items.find(k=>k.id==='h').packedBy=['ben']`);
  await page.getByRole('button', { name: 'Ana packs Hat for Ben' }).click();
  await expect(page.locator('.toast')).toContainText('Hat is already packed');
  expect(await saved(page, 'h')).toMatchObject({ packedBy: ['ben'] });
  expect(await saved(page, 'h')).not.toHaveProperty('packer');
});

test('the ? opens a short guide that fits the list on screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openPacking(page);
  const help = page.getByRole('button', { name: 'How packing works' });
  const guide = page.locator('#pk-help');
  await expect(guide).toBeHidden();
  await help.click();
  await expect(guide.locator('dd')).toHaveCount(5);
  await expect(guide).toContainText('Ana packs it instead');
  await noSideScroll(page);
  await who(page, 'Ben').click();
  await expect(guide.locator('dd')).toHaveCount(2);
  await help.click();
  await expect(guide).toBeHidden();
});

test('the form keeps up when another phone changes who needs it', async ({ page, context }) => {
  await openPacking(page);
  await edit(page, 'Hat');
  await form(page).getByRole('radio', { name: 'Ana' }).check({ force: true });
  await form(page).getByRole('radio', { name: 'Ben' }).check({ force: true });
  const other = await context.newPage();
  await other.goto('./#/trip/' + T + '/packing');
  await table(other).getByLabel('Hat: needed by Ana').click({ force: true });
  await expect(form(page).locator('.pk-by label')).toHaveCount(4);
  await expect(form(page).getByRole('radio', { name: 'Ben' })).toBeChecked();
  await form(page).getByRole('radio', { name: 'Anyone' }).check({ force: true });
  await table(other).getByLabel('Hat: needed by Ana').click({ force: true });
  await expect(form(page).locator('.pk-by label')).toHaveCount(2);
  await expect(form(page).getByRole('radio', { name: 'Ben' })).toBeChecked();
  await expect(form(page).locator('.pk-by p')).toHaveText('Ben packs it.');
});

test('Undo doesn’t take back what another phone did since', async ({ page, context }) => {
  await openPacking(page, ITEMS + `Object.assign(t.packing.items.find(k=>k.id==='j'),{packer:'ben',shared:true})`);
  await table(page).getByLabel('Jacket: needed by Ben').click({ force: true });
  await expect(page.locator('.toast')).toContainText('Ben no longer needs Jacket');
  const other = await context.newPage();
  await other.goto('./#/trip/' + T + '/packing');
  await other.getByRole('button', { name: 'Ben packs Jacket. Give it back to Ana' }).click();
  await expect(table(page).getByLabel('Jacket: packed by Ana')).toBeVisible();
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await saved(page, 'j')).travellerIds).toEqual(['ana', 'ben']);
  expect(await saved(page, 'j')).not.toHaveProperty('packer');
});

test('on a person’s list, what’s for someone else stays last and isn’t moved', async ({ page }) => {
  await openPacking(page);
  await who(page, 'Ana').click();
  await page.locator('.pt [data-cat]', { hasText: 'Electronics' }).focus();
  await page.keyboard.press('Alt+ArrowDown');
  await page.getByRole('button', { name: 'Edit Charger' }).focus();
  await page.keyboard.press('Alt+ArrowUp');
  await page.waitForTimeout(300);
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('with a keyboard, and the last item’s form in full view', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openPacking(page);
  await page.getByRole('button', { name: 'Ana packs Hat for Ben' }).focus();
  await page.keyboard.press('Enter');
  await expect(table(page).getByLabel('Hat: packed by Ana')).toBeFocused();
  await expect(table(page).getByLabel('Hat: packed by Ana')).not.toBeChecked();
  await edit(page, 'Lenses');
  const gap = () => page.evaluate(() => document.querySelector('.bottombar')!.getBoundingClientRect().top - document.querySelector('.pk-edit .primary')!.getBoundingClientRect().bottom);
  await expect.poll(gap).toBeGreaterThan(0);
});

test('three people: no dashed boxes, the form does it', async ({ page }) => {
  await openPacking(page, ITEMS + `t.travellers.push({id:'cy',name:'Christopher',short:'C'});t.packing.items.find(k=>k.id==='j').packer='cy'`);
  await noSideScroll(page);
  await expect(page.locator('.pt .give')).toHaveCount(0);
  await expect(row(page, 'Charger').locator('.na b')).toHaveText('A');
  await expect(row(page, 'Jacket').locator('.na b')).toHaveText(['C', 'C']);
  await edit(page, 'Hat');
  await expect(form(page).locator('.pk-by label')).toHaveCount(3);
  await form(page).getByRole('radio', { name: 'Christopher' }).check({ force: true });
  await form(page).getByRole('button', { name: 'Save' }).click();
  await who(page, 'Christopher').click();
  await expect(page.locator('.pt td.cat')).toHaveText([/For Ana and Ben/, /For Ben/]);
  await noSideScroll(page);
});
