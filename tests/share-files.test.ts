import { describe, expect, it } from 'vitest';
import {
  FILE_LIMIT, MAX_PARTS, PART_SIZE, TRIP_LIMIT, fromB64, importKey, joinParts, lock, lockMeta, newKeyText,
  shareProblem, shouldShrink, splitParts, toB64, unlock, unlockMeta,
} from '../src/sync/files';

const bytes = (n: number) => {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = (i * 31 + 7) % 256;
  return b;
};

describe('locking shared ticket files', () => {
  it('a locked file comes back exactly with the same key', async () => {
    const key = await importKey(newKeyText());
    const plain = bytes(5000);
    const sealed = await lock(key, plain);
    expect(sealed).not.toEqual(plain);
    expect(await unlock(key, sealed)).toEqual(plain);
  });

  it('cannot be read with another trip’s key', async () => {
    const sealed = await lock(await importKey(newKeyText()), bytes(100));
    await expect(unlock(await importKey(newKeyText()), sealed)).rejects.toThrow();
  });

  it('notices a damaged or cut-short file', async () => {
    const key = await importKey(newKeyText());
    const sealed = await lock(key, bytes(100));
    const bad = sealed.slice();
    bad[40] ^= 1;
    await expect(unlock(key, bad)).rejects.toThrow();
    await expect(unlock(key, sealed.slice(0, 60))).rejects.toThrow();
  });

  it('locks the same file differently each time', async () => {
    const key = await importKey(newKeyText());
    const a = await lock(key, bytes(50));
    const b = await lock(key, bytes(50));
    expect(a).not.toEqual(b);
  });

  it('keeps the file name and type locked too', async () => {
    const key = await importKey(newKeyText());
    const sealed = await lockMeta(key, { name: 'boarding-pass.pdf', type: 'application/pdf' });
    expect(new TextDecoder().decode(sealed)).not.toContain('boarding');
    expect(await unlockMeta(key, sealed)).toEqual({ name: 'boarding-pass.pdf', type: 'application/pdf' });
  });

  it('rejects a key of the wrong length', async () => {
    await expect(importKey(toB64(bytes(16)))).rejects.toThrow();
    expect(fromB64(toB64(bytes(32)))).toEqual(bytes(32));
  });
});

describe('cutting files into parts', () => {
  it('parts fit a Firestore document and join back', () => {
    const b = bytes(PART_SIZE * 2 + 123);
    const parts = splitParts(b);
    expect(parts.map((p) => p.length)).toEqual([PART_SIZE, PART_SIZE, 123]);
    expect(joinParts(parts)).toEqual(b);
  });

  it('the largest allowed file, once locked, needs at most MAX_PARTS parts', async () => {
    const key = await importKey(newKeyText());
    const sealed = await lock(key, new Uint8Array(FILE_LIMIT));
    expect(splitParts(sealed).length).toBeLessThanOrEqual(MAX_PARTS);
    expect(MAX_PARTS).toBeLessThanOrEqual(8); // the rules allow parts 0–7
  });
});

describe('size limits', () => {
  it('allows ordinary tickets and explains the limits', () => {
    expect(shareProblem(300_000, 0)).toBe('');
    expect(shareProblem(FILE_LIMIT + 1, 0)).toMatch(/5 MB/);
    expect(shareProblem(1_000_000, TRIP_LIMIT - 500_000)).toMatch(/50 MB/);
  });

  it('shrinks only big photos', () => {
    expect(shouldShrink('image/jpeg', 4_000_000)).toBe(true);
    expect(shouldShrink('image/jpeg', 400_000)).toBe(false);
    expect(shouldShrink('application/pdf', 4_000_000)).toBe(false);
    expect(shouldShrink('image/gif', 4_000_000)).toBe(false);
  });
});
