import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const repo = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(repo, 'dist-sandbox');
const assets = [
  'assets/solar.svg', 'assets/google-sans-flex.woff2', 'licenses/CC-BY-4.0.txt',
  'licenses/OFL.txt', 'licenses/REACT-MIT.txt', 'licenses/THIRD_PARTY_NOTICES.txt', 'licenses/TRADEMARKS.txt',
];

export default defineConfig({
  root: resolve(repo, 'sandbox'),
  base: '/',
  publicDir: false,
  // Sandbox builds must never inject local VITE_* environment values into a public bundle.
  envDir: false,
  build: { outDir: output, emptyOutDir: true, sourcemap: false, modulePreload: false },
  plugins: [{
    name: 'sandbox-static-files',
    apply: 'build',
    async closeBundle() {
      for (const [source, filename] of [
        ...assets.map(filename => [resolve(repo, 'public', filename), filename]),
        ...['_headers', '404.html'].map(filename => [resolve(repo, 'sandbox', filename), filename]),
      ]) {
        const destination = resolve(output, filename);
        await mkdir(dirname(destination), { recursive: true });
        await copyFile(source, destination);
      }
    },
  }],
});
