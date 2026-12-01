import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';

const host = 'localhost';
const port = 5173;
const path = '/v050-connected.html';
const output = 'dist-v050-connected';
const allowedAssets = [
  'assets/solar.svg', 'assets/google-sans-flex.woff2', 'licenses/CC-BY-4.0.txt', 'licenses/OFL.txt',
  'licenses/REACT-MIT.txt', 'licenses/THIRD_PARTY_NOTICES.txt', 'licenses/TRADEMARKS.txt',
];
const headers = {
  'Content-Security-Policy': [
    "default-src 'none'", "script-src 'self' https://accounts.google.com/gsi/client",
    "style-src 'self' https://accounts.google.com/gsi/style", "font-src 'self'", "img-src 'self' data: https://accounts.google.com",
    'connect-src https://accounts.google.com/gsi/ https://www.googleapis.com https://sheets.googleapis.com',
    'frame-src https://accounts.google.com/gsi/', "worker-src 'none'", "object-src 'none'",
    "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  ].join('; '),
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};

export default defineConfig(({ command, mode, isPreview }) => {
  if (mode !== 'connected-alpha' || isPreview) throw new Error('Gunakan dev:v050-connected atau build:v050-connected.');
  const clientId = loadEnv(mode, process.cwd(), 'VITE_GOOGLE_CLIENT_ID').VITE_GOOGLE_CLIENT_ID?.trim();
  if (!clientId || !/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    throw new Error('Tetapkan VITE_GOOGLE_CLIENT_ID ke ID publik klien OAuth M1 yang sudah disetujui.');
  }
  return {
    appType: 'mpa',
    envDir: false,
    envPrefix: [],
    publicDir: command === 'serve' ? 'public' : false,
    cacheDir: 'node_modules/.vite-v050-connected',
    define: { 'import.meta.env.VITE_GOOGLE_CLIENT_ID': JSON.stringify(clientId) },
    server: { host, port, strictPort: true, cors: false, hmr: false, ws: false, forwardConsole: false, headers },
    build: { outDir: output, emptyOutDir: true, sourcemap: false, rollupOptions: { input: path.slice(1) } },
    plugins: [{
      name: 'connected-v050-opt-in',
      configureServer(server) {
        if (server.config.server.host !== host || server.config.server.port !== port) throw new Error('Origin OAuth M1 harus http://localhost:5173.');
        server.middlewares.use((request, response, next) => {
          const requested = request.url?.split('?')[0];
          if (request.headers.host !== host + ':' + port ||
            (request.headers.accept?.includes('text/html') && requested !== path)) {
            response.statusCode = 404;
            response.end('Gunakan preview opt-in di http://localhost:5173/v050-connected.html');
            return;
          }
          if (requested !== path) return next();
          for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
          response.setHeader('Content-Type', 'text/html; charset=utf-8');
          void readFile(resolve(server.config.root, path.slice(1))).then(html => response.end(html), next);
        });
      },
      async closeBundle() {
        if (command !== 'build') return;
        for (const asset of allowedAssets) {
          const filename = resolve(output, asset);
          await mkdir(dirname(filename), { recursive: true });
          await copyFile(resolve('public', asset), filename);
        }
      },
    }],
  };
});
