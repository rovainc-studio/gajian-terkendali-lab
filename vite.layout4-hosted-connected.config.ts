import { copyFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { alphaBuildConfig } from './alpha/config.ts';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const origin = 'https://connected-private.gt2-native-alpha.pages.dev';

export default defineConfig(({ command }) => {
  if (command !== 'build') throw new Error('Hosted Connected memerlukan build HTTPS tersendiri.');
  if (process.env.GT_ALPHA_ORIGIN !== origin) throw new Error('Gunakan origin Connected privat yang dipatok.');
  const config = alphaBuildConfig('https://gt2-native-alpha.pages.dev', process.env.GT_ALPHA_GOOGLE_CLIENT_ID);
  const output = at('./dist-layout4-hosted-connected');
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
        this.emitFile({ type: 'asset', fileName: 'licenses/THIRD-PARTY.txt', source: source.join('\n\n') });
      },
      async closeBundle() {
        await Promise.all(['_headers', '404.html'].map(name => copyFile(at('./alpha/' + name), output + '/' + name)));
      },
    }],
  };
});
