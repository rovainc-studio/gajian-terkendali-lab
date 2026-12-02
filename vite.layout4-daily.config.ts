import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('./layout4-daily', import.meta.url)),
  publicDir: false,
  envDir: false,
  envPrefix: [],
  resolve: { alias: { 'node:crypto': fileURLToPath(new URL('./layout4-review/browser-crypto.ts', import.meta.url)) } },
  server: { host: '127.0.0.1', hmr: false, ws: false },
  preview: { host: '127.0.0.1' },
  build: { outDir: '../dist-layout4-daily', emptyOutDir: true, sourcemap: false, license: true },
});
