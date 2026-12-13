import { createHash } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const raw = process.env.GT2_HOSTED_BOOTSTRAP_FIXTURE;
if (!raw || process.env.GT2_HOSTED_BOOTSTRAP_ARM !== '1') throw Error('Izin probe Hosted belum dipasang.');
const fixture = JSON.parse(raw) as { account: string; run: string; clientId: string };
if (!/^[^ @]+@[^ @]+\.[^ @]+$/.test(fixture.account) ||
  !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(fixture.run) ||
  !/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(fixture.clientId)) throw Error('Fixture Hosted berbeda.');
const ready = new Map<string, ServerResponse>();
const accountHash = createHash('sha256').update(fixture.account.trim().toLowerCase()).digest('hex');

export default defineConfig(({ command }) => {
  if (command !== 'serve') throw Error('Probe Hosted hanya untuk loopback.');
  return {
    root: fileURLToPath(new URL('./', import.meta.url)), envDir: false, envPrefix: [], publicDir: false, appType: 'mpa',
    resolve: { alias: { 'node:crypto': fileURLToPath(new URL('../../../layout4-review/browser-crypto.ts', import.meta.url)) } },
    define: { 'import.meta.env.GT2_HOSTED_FIXTURE': 'true', 'import.meta.env.GT2_HOSTED_BOOTSTRAP_FIXTURE': JSON.stringify({ run: fixture.run, accountHash, clientId: fixture.clientId }) },
    server: {
      host: 'localhost', port: 5173, strictPort: true, hmr: false, ws: false, cors: false,
      fs: { allow: [fileURLToPath(new URL('../../../', import.meta.url))] },
      headers: { 'Cache-Control': 'no-store', 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; script-src 'self' https://accounts.google.com; frame-src https://accounts.google.com; style-src 'self' https://accounts.google.com; connect-src 'self' https://accounts.google.com https://www.googleapis.com https://sheets.googleapis.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" },
    },
    plugins: [{
      name: 'gt2-bootstrap-loopback',
      transformIndexHtml: { order: 'post', handler: html => html.replace(/^\s*<script type="module" src="\/@vite\/client"><\/script>\s*$/m, '\n') },
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.headers.host !== 'localhost:5173') { response.statusCode = 403; return response.end(); }
          const url = new URL(request.url ?? '/', 'http://localhost:5173');
          if (url.pathname !== '/__hosted_race') return next();
          const role = url.searchParams.get('role') ?? '';
          if (request.method !== 'POST' || request.headers.origin !== 'http://localhost:5173' ||
              !['legacy', 'active'].includes(role) || ready.has(role)) {
            response.statusCode = 409;
            return response.end();
          }
          ready.set(role, response);
          const expiry = setTimeout(() => {
            ready.delete(role);
            response.statusCode = 408;
            response.end();
          }, 180_000);
          response.on('close', () => {
            clearTimeout(expiry);
            if (ready.get(role) === response) ready.delete(role);
          });
          if (ready.size !== 2) return;
          const participants = [...ready.values()];
          ready.clear();
          const startAt = Date.now() + 1_250;
          for (const participant of participants) {
            participant.setHeader('Content-Type', 'application/json');
            participant.end(JSON.stringify({ startAt }));
          }
        });
      },
    }],
  };
});
