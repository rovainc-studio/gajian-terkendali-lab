import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const loopback = '127.0.0.1';

export default defineConfig(({ command, isPreview }) => {
  if (command === 'serve' && !isPreview) throw new Error('Gunakan build dan preview loopback untuk kandidat REST dummy.');
  return {
    root: fileURLToPath(new URL('./layout4-daily', import.meta.url)),
    publicDir: false,
    envDir: false,
    envPrefix: [],
    define: { __GT2_DAILY_HOSTED__: false, __GT2_DAILY_REST__: true, __GT2_DAILY_CONNECTED__: false },
    resolve: { alias: { 'node:crypto': fileURLToPath(new URL('./layout4-review/browser-crypto.ts', import.meta.url)) } },
    plugins: [{
      name: 'layout4-daily-rest-loopback',
      configurePreviewServer(server) {
        if (server.config.preview.host !== loopback) throw new Error('Kandidat REST dummy membutuhkan loopback.');
        server.middlewares.use((request, response, next) => {
          if (request.headers.host !== loopback + ':' + server.config.preview.port) {
            response.writeHead(403).end();
            return;
          }
          next();
        });
      },
    }],
    preview: {
      host: loopback, port: 4174, strictPort: true, cors: false,
      headers: {
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
      },
    },
    build: { outDir: '../dist-layout4-daily-rest', emptyOutDir: true, sourcemap: false, license: true },
  };
});
