import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { hostedBuild } from './engineering/hosted-auth/build.ts';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ command, mode }) => {
  if (command !== 'build') throw new Error('Hosted Connected memerlukan build HTTPS tersendiri.');
  const { origin, clientId, commercial, persistent, output: directory } = hostedBuild(mode);
  const output = at('./' + directory);
  return {
    root: at('./layout4-connected'),
    base: '/',
    envDir: false,
    envPrefix: [],
    publicDir: at('./layout4-connected/brand-public'),
    define: {
      __GT2_DAILY_HOSTED__: false, __GT2_DAILY_REST__: false, __GT2_DAILY_CONNECTED__: true, __GT2_HOSTED_QC__: false,
      __GT2_HOSTED_CONNECTED__: true, __GT2_CONNECTED_PILOT__: true, __GT2_CONNECTED_MVP__: true, __GT2_PRODUCT_COMPLETION__: false,
      __GT2_HOSTED_CONNECTED_ORIGIN__: JSON.stringify(origin), __GT2_HOSTED_CONNECTED_CLIENT_ID__: JSON.stringify(clientId),
      __GT2_PERSISTENT_HOSTED_SESSION__: persistent, __GT2_COMMERCIAL_HOSTED_SESSION__: commercial, 'import.meta.env.GT2_HOSTED_FIXTURE': false,
    },
    resolve: { alias: { 'node:crypto': at('./layout4-review/browser-crypto.ts') } },
    build: { outDir: output, emptyOutDir: true, sourcemap: false, license: true, modulePreload: false },
    plugins: [{
      name: 'hosted-connected-boundaries',
      async generateBundle(_options, bundle) {
        for (const asset of Object.values(bundle)) {
          if (asset.type === 'chunk' && /_layout4_connected\/|localhost:5173|GT2_ACTUAL_PILOT_APPROVAL|GT2_PILOT_DAILY/.test(asset.code)) {
            this.error('Bundle Hosted Connected memuat jalur pilot lokal.');
          }
        }
        const source = await Promise.all(['react', 'react-dom', 'scheduler', '@noble/hashes', 'exceljs', 'jspdf', 'jspdf-autotable', 'dejavu-fonts-ttf'].map(async name =>
          name + '\n' + await readFile(at('./node_modules/' + name + (name === 'jspdf-autotable' ? '/LICENSE.txt' : '/LICENSE')), 'utf8')));
        const notices = await readFile(at('./public/licenses/THIRD_PARTY_NOTICES.txt'), 'utf8');
        const solar = notices.slice(notices.indexOf('SOLAR ICONS'), notices.indexOf('REACT, REACT DOM')).trim();
        const solarLicense = await readFile(at('./public/licenses/CC-BY-4.0.txt'), 'utf8');
        this.emitFile({ type: 'asset', fileName: 'licenses/THIRD-PARTY.txt',
          source: [...source, solar, solarLicense].join('\n\n') });
      },
      async closeBundle() {
        await Promise.all([
          copyFile(at('./alpha/404.html'), output + '/404.html'),
          commercial
            ? readFile(at('./engineering/hosted-auth/_headers'), 'utf8').then(headers =>
              writeFile(output + '/_headers', headers.replace(' https://www.googleapis.com https://sheets.googleapis.com', '')))
            : copyFile(at(persistent ? './engineering/hosted-auth/_headers' : './alpha/_headers'), output + '/_headers'),
        ]);
      },
    }],
  };
});
