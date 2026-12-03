import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('./layout4-hosted', import.meta.url)),
  envDir: false,
  envPrefix: [],
  define: { __GT2_DAILY_HOSTED__: true, __GT2_DAILY_REST__: false, __GT2_DAILY_CONNECTED__: false },
  resolve: { alias: { 'node:crypto': fileURLToPath(new URL('./layout4-review/browser-crypto.ts', import.meta.url)) } },
  plugins: [{
    name: 'daily-preview-license',
    generateBundle(_options, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type === 'chunk' && Object.keys(asset.modules).some(path =>
          /\/(?:layout4-daily\/(?:session|local-workbook)|layout4\/indexed-device)\.ts(?:$|\?)/.test(path))) {
          this.error('Artefak harian hosted memuat modul penyimpanan atau loopback.');
        }
      }
      this.emitFile({ type: 'asset', fileName: 'licenses/THIRD-PARTY.txt',
        source: ['react', 'react-dom', 'scheduler', '@noble/hashes'].map(name =>
          name + '\n' + readFileSync(new URL('./node_modules/' + name + '/LICENSE', import.meta.url), 'utf8')).join('\n\n') });
    },
  }],
  build: { outDir: '../dist-layout4-hosted', emptyOutDir: true, sourcemap: false, modulePreload: false },
});
