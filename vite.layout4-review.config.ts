import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('./layout4-review', import.meta.url));
export default defineConfig({
  root,
  envDir: false,
  envPrefix: [],
  resolve: {
    alias: { 'node:crypto': fileURLToPath(new URL('./layout4-review/browser-crypto.ts', import.meta.url)) },
  },
  plugins: [{
    name: 'layout4-review-license',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'licenses/NOBLE-HASHES.txt',
        source: readFileSync(new URL('./node_modules/@noble/hashes/LICENSE', import.meta.url)) });
    },
  }],
  build: {
    outDir: '../dist-layout4-private',
    emptyOutDir: true,
    sourcemap: false,
    modulePreload: false,
  },
});
