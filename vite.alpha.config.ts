import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { alphaBuildConfig } from './alpha/config.ts';

const repo = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(repo, 'dist-alpha');
const assets = [
  'assets/solar.svg', 'assets/google-sans-flex.woff2', 'licenses/CC-BY-4.0.txt',
  'licenses/OFL.txt', 'licenses/REACT-MIT.txt', 'licenses/THIRD_PARTY_NOTICES.txt', 'licenses/TRADEMARKS.txt',
];

export default defineConfig(({ command, mode }) => {
  if (command !== 'build' || mode !== 'connected-alpha') {
    throw new Error('Gunakan npm run build:alpha untuk membuat artefak Connected Alpha.');
  }
  const { origin, clientId } = alphaBuildConfig(process.env.GT_ALPHA_ORIGIN, process.env.GT_ALPHA_GOOGLE_CLIENT_ID);
  return {
    root: resolve(repo, 'alpha'),
    base: '/',
    publicDir: false,
    envDir: false,
    envPrefix: [],
    define: {
      __GT_ALPHA_HTTPS_ORIGIN__: JSON.stringify(origin),
      'import.meta.env.VITE_GOOGLE_CLIENT_ID': JSON.stringify(clientId),
    },
    build: { outDir: output, emptyOutDir: true, sourcemap: false, modulePreload: false },
    plugins: [{
      name: 'connected-alpha-static-files',
      async closeBundle() {
        for (const [source, name] of [
          ...assets.map(name => [resolve(repo, 'public', name), name]),
          ...['_headers', '404.html'].map(name => [resolve(repo, 'alpha', name), name]),
        ]) {
          const destination = resolve(output, name);
          await mkdir(dirname(destination), { recursive: true });
          await copyFile(source, destination);
        }
      },
    }],
  };
});
