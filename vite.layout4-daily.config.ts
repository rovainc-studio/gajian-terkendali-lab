import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { localWorkbook } from './layout4-daily/local-workbook';

const headers = { 'Content-Security-Policy': "frame-ancestors 'none'", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
export default defineConfig({
  root: fileURLToPath(new URL('./layout4-daily', import.meta.url)),
  publicDir: false,
  envDir: false,
  envPrefix: [],
  define: { __GT2_DAILY_HOSTED__: false, __GT2_DAILY_REST__: false, __GT2_DAILY_CONNECTED__: false },
  plugins: [localWorkbook()],
  resolve: { alias: { 'node:crypto': fileURLToPath(new URL('./layout4-review/browser-crypto.ts', import.meta.url)) } },
  server: { host: '127.0.0.1', hmr: false, ws: false, headers },
  preview: { host: '127.0.0.1', headers },
  build: { outDir: '../dist-layout4-daily', emptyOutDir: true, sourcemap: false, license: true },
});
