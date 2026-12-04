import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  const productQc = mode === 'hosted-product-qc';
  return {
    root: fileURLToPath(new URL('./layout4-hosted', import.meta.url)),
    envDir: false,
    envPrefix: [],
    define: { __GT2_DAILY_HOSTED__: true, __GT2_DAILY_REST__: false, __GT2_DAILY_CONNECTED__: false, __GT2_HOSTED_QC__: productQc },
    resolve: { alias: { 'node:crypto': fileURLToPath(new URL('./layout4-review/browser-crypto.ts', import.meta.url)) } },
    plugins: [{
      name: 'daily-preview-license',
      generateBundle(_options, bundle) {
        for (const asset of Object.values(bundle)) {
          if (asset.type !== 'chunk') continue;
          const forbidden = Object.entries(asset.modules).find(([path, module]) => module.renderedLength > 0 &&
            /\/(?:layout4-(?:connected|daily-rest)\/|layout4\/(?:indexed-device\.ts|sheets-proof\/)|layout4-daily\/(?:session|local-workbook)\.ts)/.test(path));
          if (forbidden) {
            this.error('Artefak harian hosted memuat transport atau penyimpanan di luar memori. ' + forbidden[0]);
          }
        }
        this.emitFile({ type: 'asset', fileName: 'licenses/THIRD-PARTY.txt',
          source: ['react', 'react-dom', 'scheduler', '@noble/hashes'].map(name =>
            name + '\n' + readFileSync(new URL('./node_modules/' + name + '/LICENSE', import.meta.url), 'utf8')).join('\n\n') });
      },
    }],
    build: { outDir: productQc ? '../dist-layout4-hosted-product-qc' : '../dist-layout4-hosted',
      emptyOutDir: true, sourcemap: false, modulePreload: false },
  };
});
