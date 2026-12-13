import { copyFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { alphaBuildConfig } from './alpha/config.ts';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const origin = 'https://gt2-connected-alpha.pages.dev';

export default defineConfig(({ command, mode }) => {
  if (command !== 'build') throw new Error('Hosted Connected memerlukan build HTTPS tersendiri.');
  if (process.env.GT_ALPHA_ORIGIN !== origin) throw new Error('Gunakan origin Connected privat yang dipatok.');
  const config = alphaBuildConfig(origin, process.env.GT_ALPHA_GOOGLE_CLIENT_ID);
  const persistent = mode === 'hosted-session';
  const output = at(persistent ? './dist-layout4-hosted-session' : './dist-layout4-hosted-connected');
  return {
    root: at('./layout4-connected'),
    base: '/',
    envDir: false,
    envPrefix: [],
    publicDir: false,
    define: {
      __GT2_DAILY_HOSTED__: false, __GT2_DAILY_REST__: false, __GT2_DAILY_CONNECTED__: true, __GT2_HOSTED_QC__: false,
      __GT2_HOSTED_CONNECTED__: true, __GT2_CONNECTED_PILOT__: true, __GT2_CONNECTED_MVP__: true, __GT2_PRODUCT_COMPLETION__: false,
      __GT2_HOSTED_CONNECTED_ORIGIN__: JSON.stringify(origin), __GT2_HOSTED_CONNECTED_CLIENT_ID__: JSON.stringify(config.clientId),
      __GT2_PERSISTENT_HOSTED_SESSION__: persistent, 'import.meta.env.GT2_HOSTED_FIXTURE': false,
    },
    resolve: { alias: { 'node:crypto': at('./layout4-review/browser-crypto.ts') } },
    build: { outDir: output, emptyOutDir: true, sourcemap: false, modulePreload: false },
    plugins: [{
      name: 'hosted-connected-boundaries',
      async generateBundle(_options, bundle) {
        for (const asset of Object.values(bundle)) {
          if (asset.type === 'chunk' && /_layout4_connected\/|localhost:5173|GT2_ACTUAL_PILOT_APPROVAL|GT2_PILOT_DAILY/.test(asset.code)) {
            this.error('Bundle Hosted Connected memuat jalur pilot lokal.');
          }
        }
        const source = await Promise.all(['react', 'react-dom', 'scheduler', '@noble/hashes'].map(async name =>
          name + '\n' + await readFile(at('./node_modules/' + name + '/LICENSE'), 'utf8')));
        const notices = await readFile(at('./public/licenses/THIRD_PARTY_NOTICES.txt'), 'utf8');
        const solar = notices.slice(notices.indexOf('SOLAR ICONS'), notices.indexOf('REACT, REACT DOM')).trim();
        const solarLicense = await readFile(at('./public/licenses/CC-BY-4.0.txt'), 'utf8');
        this.emitFile({ type: 'asset', fileName: 'licenses/THIRD-PARTY.txt',
          source: [...source, solar, solarLicense].join('\n\n') });
      },
      async closeBundle() {
        await Promise.all([
          copyFile(at('./alpha/404.html'), output + '/404.html'),
          copyFile(at(persistent ? './engineering/hosted-auth/_headers' : './alpha/_headers'), output + '/_headers'),
        ]);
      },
    }],
  };
});
