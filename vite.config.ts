/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';

/** Every file under public/, as served paths. */
function publicFiles(dir = 'public', root = 'public'): string[] {
  try {
    return readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? publicFiles(p, root) : [relative(root, p).replace(/\\/g, '/')];
    });
  } catch {
    return [];
  }
}

/** Only for chat apps fetching a sent link: phones needn't save it. */
const ONLINE_ONLY = ['link-preview.png'];

/**
 * Emits sw.js with the list of built files to save for offline use, and a
 * version that changes whenever any of them changes (so phones get updates).
 */
function serviceWorker(): Plugin {
  return {
    name: 'travel-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const files = [...Object.keys(bundle), ...publicFiles()].filter((f) => !f.endsWith('.map') && f !== 'sw.js' && !ONLINE_ONLY.includes(f)).sort();
      const template = readFileSync('sw/sw.js', 'utf8');
      const hash = createHash('sha256').update(template);
      for (const f of files) {
        const item = bundle[f];
        hash.update(f);
        if (item) hash.update(item.type === 'chunk' ? item.code : item.source);
        else hash.update(readFileSync(join('public', f)));
      }
      const version = hash.digest('hex').slice(0, 12);
      const src = template
        .replace("'__VERSION__'", JSON.stringify(version))
        .replace('__PRECACHE__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

// base './' keeps every asset path relative, so the built site works on
// GitHub Pages under any repo name (https://<user>.github.io/<repo>/).
export default defineConfig({
  base: './',
  plugins: [preact(), serviceWorker()],
  server: {
    host: true,
    port: 5173,
    // The dev server is open to the whole Wi-Fi (for phone previews): never hand out private trips.
    // Setting this replaces Vite's own list, so its entries are repeated first.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '**/reference/**', '*.trip.json', '*.trip.zip'] },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
});
