import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const host = 'localhost';
const port = 5173;
const path = '/layout4-sheets-proof/index.html';
const approvalFormat = /^https:\/\/github\.com\/rovainc-studio\/gajian-terkendali-lab\/issues\/41#issuecomment-[1-9][0-9]*$/;

export default defineConfig(({ command, mode, isPreview }) => {
  if (command !== 'serve' || mode !== 'layout4-sheets-proof' || isPreview) throw new Error('Proof Sheets hanya tersedia di Vite loopback.');
  const env = loadEnv(mode, process.cwd(), ['GT2_SHEETS_PROOF_APPROVAL', 'VITE_GOOGLE_CLIENT_ID']);
  const approval = env.GT2_SHEETS_PROOF_APPROVAL?.trim() ?? '';
  const clientId = env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
  if (!approvalFormat.test(approval) || !/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    throw new Error('Cantumkan URL persetujuan owner untuk uji aktual dan Client ID publik M1 yang sudah disetujui.');
  }
  return {
    appType: 'mpa',
    envDir: false,
    envPrefix: [],
    publicDir: false,
    cacheDir: 'node_modules/.vite-layout4-sheets-proof',
    define: { 'import.meta.env.GT2_APPROVAL': JSON.stringify(approval), 'import.meta.env.GT2_OAUTH_CLIENT_ID': JSON.stringify(clientId) },
    resolve: { alias: { 'node:crypto': fileURLToPath(new URL('./layout4-review/browser-crypto.ts', import.meta.url)) } },
    server: { host, port, strictPort: true, hmr: false, ws: false, cors: false, forwardConsole: false,
      headers: {
        'Content-Security-Policy': [
          "default-src 'none'", "script-src 'self' https://accounts.google.com/gsi/client",
          "style-src 'self' https://accounts.google.com/gsi/style", "connect-src 'self' https://accounts.google.com/gsi/ https://www.googleapis.com https://sheets.googleapis.com",
          'frame-src https://accounts.google.com/gsi/', "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
        ].join('; '),
        'Cross-Origin-Opener-Policy': 'same-origin-allow-popups', 'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow, noarchive',
      },
    },
    plugins: [{ name: 'only-layout4-proof', configureServer(server) {
      if (server.config.server.host !== host || server.config.server.port !== port) throw new Error('Gunakan origin M1 http://localhost:5173.');
      server.middlewares.use((request, response, next) => {
        if (request.headers.host !== host + ':' + port ||
          request.headers.accept?.includes('text/html') && request.url?.split('?')[0] !== path) {
          response.statusCode = 404;
          response.end();
          return;
        }
        next();
      });
    } }],
  };
});
