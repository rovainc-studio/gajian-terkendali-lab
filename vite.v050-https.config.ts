import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { v050ProtectedBuildConfig } from './alpha-v050/config.ts';

const repo = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(repo, 'dist-v050-https');
const assets = [
  'assets/solar.svg', 'assets/google-sans-flex.woff2', 'licenses/CC-BY-4.0.txt',
  'licenses/OFL.txt', 'licenses/REACT-MIT.txt', 'licenses/THIRD_PARTY_NOTICES.txt', 'licenses/TRADEMARKS.txt',
];

export default defineConfig(({ command, mode }) => {
  if (command !== 'build' || mode !== 'connected-alpha') throw new Error('Gunakan npm run build:v050-https.');
  const { clientId } = v050ProtectedBuildConfig(process.env.GT_ALPHA_ORIGIN, process.env.GT_ALPHA_GOOGLE_CLIENT_ID);
  return {
    root: resolve(repo, 'alpha-v050'),
    base: '/',
    publicDir: false,
    envDir: false,
    envPrefix: [],
    define: { 'import.meta.env.VITE_GOOGLE_CLIENT_ID': JSON.stringify(clientId) },
    build: { outDir: output, emptyOutDir: true, sourcemap: false, modulePreload: false },
    plugins: [{
      name: 'v050-protected-static-files',
      async closeBundle() {
        for (const [source, name] of [
          ...assets.map(name => [resolve(repo, 'public', name), name]),
          ...['_headers', '404.html'].map(name => [resolve(repo, 'alpha', name), name]),
        ]) {
          const target = resolve(output, name);
          await mkdir(dirname(target), { recursive: true });
          await copyFile(source, target);
        }
      },
    }],
  };
});
