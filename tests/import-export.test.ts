import { beforeEach, describe, expect, it } from 'vitest';
import { TravelDB, db, useDatabase } from '../src/db/db';
import { addAttachment, addTrip, deleteTrip, duplicate, getTrip, updateTrip } from '../src/db/trips';
import { readImportFile, saveImport, tripToJson, tripToZip } from '../src/db/files';
import { normalizeTrip, parseTripFile, TripFileError } from '../src/model/validate';
import { createTrip, resizeDays } from '../src/model/factory';
import demo from '../src/model/demo-trip.json';

let n = 0;
beforeEach(() => {
  useDatabase(new TravelDB(`test-${++n}`));
});

const jsonBlob = (s: string) => new Blob([s], { type: 'application/json' });

describe('normalizeTrip', () => {
  it('accepts the demo trip unchanged in substance', () => {
    const t = normalizeTrip(demo);
    expect(t.name).toBe('Lisbon and Porto (demo)');
    expect(t.days).toHaveLength(5);
    expect(t.travellers.map((x) => x.name)).toEqual(['Ana', 'Ben']);
    expect(t.days[0].stops).toHaveLength(5);
    expect(t.days[0].legs).toHaveLength(4);
    expect(t.bookings).toHaveLength(8);
    expect(t.currencies).toContain('EUR');
  });

  it('fills a missing day for every date in the range', () => {
    const t = normalizeTrip({ ...demo, days: [demo.days[2]] });
    expect(t.days.map((d) => d.date)).toEqual(['2027-05-12', '2027-05-13', '2027-05-14', '2027-05-15', '2027-05-16']);
    expect(t.days[2].title).toBe(demo.days[2].title);
    expect(t.days[0].stops).toEqual([]);
  });

  it('rejects files without the essentials, with readable messages', () => {
    expect(() => normalizeTrip({ ...demo, name: '' })).toThrow(TripFileError);
    expect(() => normalizeTrip({ ...demo, startDate: '2027-02-30' })).toThrow(/start and end date/);
    expect(() => normalizeTrip({ ...demo, endDate: '2027-05-01' })).toThrow(/ends before/);
    expect(() => normalizeTrip({ ...demo, travellers: [] })).toThrow(/at least one traveller/);
    const seven = Array.from({ length: 7 }, (_, i) => ({ id: 't' + i, name: 'P' + i }));
    expect(() => normalizeTrip({ ...demo, travellers: seven })).toThrow(/at most 6/);
    expect(() => normalizeTrip({ ...demo, schemaVersion: 99 })).toThrow(/newer version/);
  });

  it('drops unsafe links and dangling references', () => {
    const t = normalizeTrip({
      ...demo,
      days: demo.days.map((d, i) => (i === 0 ? { ...d, liveLinks: [{ label: 'x', url: 'javascript:alert(1)' }], areaIds: ['nope', 'baixa'] } : d)),
      expenses: [{ id: 'e9', what: 'Ghost', amount: 5, currency: 'EUR', paidBy: 'nobody', shares: {} }],
      planOrder: ['d1', 'd1', 'd3', 'd4', 'd5'],
    });
    expect(t.days[0].liveLinks).toEqual([]);
    expect(t.days[0].areaIds).toEqual(['baixa']);
    expect(t.expenses).toEqual([]);
    expect(t.planOrder).toEqual([]);
  });

  it('makes duplicate ids unique', () => {
    const t = normalizeTrip({ ...demo, checklist: [{ id: 'same', text: 'a' }, { id: 'same', text: 'b' }] });
    expect(new Set(t.checklist.map((c) => c.id)).size).toBe(2);
  });
});

describe('JSON export and import', () => {
  it('round-trips a trip through a .json file', async () => {
    const t = await addTrip(normalizeTrip(demo));
    const text = tripToJson(t);
    expect(JSON.parse(text).format).toBe('travel-companion-trip');
    const back = parseTripFile(text);
    expect({ ...back, updatedAt: 0 }).toEqual({ ...t, updatedAt: 0 });
  });

  it('accepts a bare trip object and a UTF-8 BOM', () => {
    const t = parseTripFile('\uFEFF' + JSON.stringify(demo));
    expect(t.id).toBe('demo-lisbon-porto');
  });

  it('rejects text that is not a trip', async () => {
    await expect(readImportFile(jsonBlob('{"hello":1}'))).rejects.toThrow(/isn’t a trip/);
    await expect(readImportFile(jsonBlob('not json'))).rejects.toThrow(/valid JSON/);
  });

  it('imports as new, then as a copy alongside the original', async () => {
    const parsed = await readImportFile(jsonBlob(JSON.stringify(demo)));
    const a = await saveImport(parsed, 'new');
    await expect(saveImport(parsed, 'new')).rejects.toThrow(/already on this device/);
    const b = await saveImport(parsed, 'copy');
    expect(b.id).not.toBe(a.id);
    expect(b.name).toMatch(/\(imported\)$/);
    expect(await db.trips.count()).toBe(2);
  });

  it('replace keeps photos the imported JSON still refers to', async () => {
    const t = await addTrip(normalizeTrip(demo));
    const att = await addAttachment(t.id, new Blob(['qr-bytes'], { type: 'image/png' }), 'qr.png');
    const unused = await addAttachment(t.id, new Blob(['old'], { type: 'image/png' }), 'old.png');
    const withPhoto = await updateTrip(t.id, (d) => {
      d.bookings[0].attachmentIds = [att.id];
    });
    const parsed = await readImportFile(jsonBlob(tripToJson({ ...withPhoto, name: 'Renamed by partner' })));
    await saveImport(parsed, 'replace');
    expect((await getTrip(t.id))!.name).toBe('Renamed by partner');
    expect(await db.attachments.get(att.id)).toBeTruthy();
    expect(await db.attachments.get(unused.id)).toBeUndefined();
  });
});

describe('zip export and import (with photos)', () => {
  it('round-trips attachments', async () => {
    const t = await addTrip(normalizeTrip(demo));
    const att = await addAttachment(t.id, new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }), 'ticket.png');
    const rc = await addAttachment(t.id, new Blob(['receipt'], { type: 'image/jpeg' }), 'receipt.jpg');
    const full = await updateTrip(t.id, (d) => {
      d.bookings[0].attachmentIds = [att.id];
      d.expenses[0].receiptIds = [rc.id];
    });
    const zip = await tripToZip(full);

    await deleteTrip(t.id);
    expect(await db.attachments.count()).toBe(0);

    const parsed = await readImportFile(zip);
    expect(parsed.attachments.map((a) => a.name).sort()).toEqual(['receipt.jpg', 'ticket.png']);
    const back = await saveImport(parsed, 'new');
    const stored = await db.attachments.get(back.bookings[0].attachmentIds[0]);
    expect(stored?.type).toBe('image/png');
    expect([...new Uint8Array(await stored!.blob.arrayBuffer())]).toEqual([1, 2, 3, 4]);
  });

  it('a copy from a file without photos gets its own copies of the ones here', async () => {
    const t = normalizeTrip({ ...structuredClone(demo), id: 'orig' });
    t.bookings[0].attachmentIds = ['ticket'];
    await db.trips.put(t);
    await db.attachments.put({ id: 'ticket', tripId: 'orig', name: 'a.png', type: 'image/png', size: 3, blob: new Blob(['abc'], { type: 'image/png' }), createdAt: 1 });
    const copy = await saveImport({ trip: structuredClone(t), attachments: [] }, 'copy');
    const id = copy.bookings[0].attachmentIds[0];
    expect(id).not.toBe('ticket');
    expect((await db.attachments.get(id))?.tripId).toBe(copy.id);
    // Deleting it in one trip leaves the other's alone.
    expect((await db.attachments.get('ticket'))?.tripId).toBe('orig');
  });

  it('includes the cover photo and remaps it on copy', async () => {
    const t = await addTrip(normalizeTrip(demo));
    const cov = await addAttachment(t.id, new Blob(['jpeg'], { type: 'image/jpeg' }), 'cover.jpg');
    const full = await updateTrip(t.id, (d) => {
      d.cover = cov.id;
    });
    const parsed = await readImportFile(await tripToZip(full));
    expect(parsed.attachments.map((a) => a.id)).toEqual([cov.id]);
    const copy = await saveImport(parsed, 'copy');
    expect(copy.cover).not.toBe(cov.id);
    expect((await db.attachments.get(copy.cover))?.tripId).toBe(copy.id);
  });

  it('keeps a built-in cover as is', () => {
    expect(normalizeTrip(demo).cover).toBe('builtin:lisbon');
  });

  it('a copy gets new file ids so both trips keep their photos', async () => {
    const t = await addTrip(normalizeTrip(demo));
    const att = await addAttachment(t.id, new Blob(['x'], { type: 'image/png' }), 'a.png');
    const full = await updateTrip(t.id, (d) => {
      d.bookings[0].attachmentIds = [att.id];
    });
    const copy = await saveImport(await readImportFile(await tripToZip(full)), 'copy');
    const cid = copy.bookings[0].attachmentIds[0];
    expect(cid).not.toBe(att.id);
    expect((await db.attachments.get(cid))?.tripId).toBe(copy.id);
    expect((await db.attachments.get(att.id))?.tripId).toBe(t.id);
  });
});

describe('database upgrade', () => {
  it('turns an old card rate into the charged amount and adds categories', async () => {
    const name = `upgrade-${++n}`;
    const { default: Dexie } = await import('dexie');
    const old = new Dexie(name);
    old.version(3).stores({ trips: 'id, name, startDate, updatedAt', attachments: 'id, tripId', meta: 'key' });
    const t = normalizeTrip(demo) as unknown as Record<string, unknown>;
    delete t.expenseCategories;
    t.id = 'old-trip';
    t.baseCurrency = 'EUR';
    t.rates = { GBP: { base: 'EUR', cash: 0.84, card: 0.85 } };
    t.expenses = [
      { id: 'c', date: '', what: 'Card', currency: 'GBP', amount: 17, paidBy: 'ana', shares: { ana: 17 }, receiptIds: [], createdAt: 1, method: 'card', rate: null },
      { id: 'h', date: '', what: 'Cash', currency: 'GBP', amount: 8.4, paidBy: 'ana', shares: { ana: 8.4 }, receiptIds: [], createdAt: 2, method: 'cash', rate: null },
    ];
    await old.table('trips').put(t);
    old.close();
    const got = (await new TravelDB(name).trips.get('old-trip'))!;
    expect(got.expenses[0].charged).toEqual({ base: 'EUR', amount: 20 });
    expect(got.expenses[1].charged).toBeNull();
    expect(got.expenses[0].business).toBe('');
    expect(got.rates).toEqual({ GBP: { base: 'EUR', cash: 0.84 } });
    expect(got.expenseCategories.map((c) => c.emoji)).toEqual(['🍜', '🛍️', '🚆', '🎟️']);
  });

  it('adds cover fields to trips saved by version 1', async () => {
    const name = `upgrade-${++n}`;
    const { default: Dexie } = await import('dexie');
    const old = new Dexie(name);
    old.version(1).stores({ trips: 'id, name, startDate, updatedAt', attachments: 'id, tripId', meta: 'key' });
    const t = normalizeTrip(demo) as Partial<ReturnType<typeof normalizeTrip>>;
    delete t.cover;
    delete t.coverPosition;
    await old.table('trips').put(t);
    await old.table('trips').put({ ...t, id: 'my-trip' });
    old.close();
    const fresh = new TravelDB(name);
    const mine = await fresh.trips.get('my-trip');
    expect(mine?.cover).toBe('');
    expect(mine?.coverPosition).toBe('center');
    // The demo trip gets its drawing.
    expect((await fresh.trips.get('demo-lisbon-porto'))?.cover).toBe('builtin:lisbon');
  });
});

describe('trip management', () => {
  it('duplicates a trip with its photos', async () => {
    const t = await addTrip(normalizeTrip(demo));
    const att = await addAttachment(t.id, new Blob(['x']), 'a.png');
    await updateTrip(t.id, (d) => {
      d.bookings[0].attachmentIds = [att.id];
    });
    const c = await duplicate(t.id);
    expect(c.name).toBe('Lisbon and Porto (demo) (copy)');
    expect(c.bookings[0].attachmentIds[0]).not.toBe(att.id);
    expect(await db.attachments.where('tripId').equals(c.id).count()).toBe(1);
  });

  it('creates a blank trip with one day per date', () => {
    const t = createTrip({ name: 'Test', startDate: '2027-01-30', endDate: '2027-02-02', baseCurrency: 'bnd', travellerNames: ['Ana', ' ', 'Z'] });
    expect(t.days.map((d) => d.date)).toEqual(['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-02']);
    expect(t.travellers.map((x) => x.name)).toEqual(['Ana', 'Z']);
    expect(t.baseCurrency).toBe('BND');
    expect(normalizeTrip(t)).toEqual(t);
  });

  it('changing dates keeps days by date', () => {
    const t = normalizeTrip(demo);
    const r = resizeDays(t, '2027-05-14', '2027-05-18');
    expect(r.days.map((d) => d.date)).toEqual(['2027-05-14', '2027-05-15', '2027-05-16', '2027-05-17', '2027-05-18']);
    expect(r.days[0].id).toBe('d3');
    expect(r.bookings.find((b) => b.id === 'b-out')!.dayIds).toEqual([]);
  });
});
