import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { CAP } from './engineering/layout4/sheets-proof/protocol';
import { bindInvitation, checkedApproval, claimRole } from './engineering/layout4/sheets-proof/local-approval';

const host = 'localhost';
const port = 5173;
const path = '/layout4-sheets-proof/index.html';

export default defineConfig(({ command, mode, isPreview }) => {
  if (command !== 'serve' || mode !== 'layout4-sheets-proof' || isPreview) throw new Error('Proof Sheets hanya tersedia di Vite loopback.');
  const env = loadEnv(mode, process.cwd(), ['GT2_SHEETS_PROOF_APPROVAL', 'GT2_SHEETS_PROOF_OWNER_EMAIL', 'VITE_GOOGLE_CLIENT_ID']);
  const approval = env.GT2_SHEETS_PROOF_APPROVAL?.trim() ?? '';
  const clientId = env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
  const ownerEmail = env.GT2_SHEETS_PROOF_OWNER_EMAIL?.trim().toLowerCase() ?? '';
  if (!/^[^ @]+@[^ @]+\.[^ @]+$/.test(ownerEmail) || !/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    throw new Error('Cantumkan akun uji owner serta Client ID publik M1 yang sudah disetujui.');
  }
  const commentId = checkedApproval(approval, id => {
    try {
      return JSON.parse(execFileSync('gh', ['api', 'repos/rovainc-studio/gajian-terkendali-lab/issues/comments/' + id],
        { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'pipe'] }));
    } catch {
      throw new Error('Persetujuan owner belum dapat diverifikasi dengan GitHub CLI.');
    }
  });
  const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim();
  const claims = resolve(common, 'gt2-sheets-proof-claims');
  const owner = createHash('sha256').update(ownerEmail).digest('hex');
  return {
    appType: 'mpa',
    envDir: false,
    envPrefix: [],
    publicDir: false,
    cacheDir: 'node_modules/.vite-layout4-sheets-proof',
    define: { 'import.meta.env.GT2_APPROVAL': JSON.stringify(approval), 'import.meta.env.GT2_OAUTH_CLIENT_ID': JSON.stringify(clientId),
      'import.meta.env.GT2_APPROVED_OWNER': JSON.stringify(owner) },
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
    plugins: [{ name: 'only-layout4-proof',
      transformIndexHtml: { order: 'post', handler: html => html.replace(/^\s*<script type="module" src="\/@vite\/client"><\/script>\s*$/m, '\n') },
      configureServer(server) {
        if (server.config.server.host !== host || server.config.server.port !== port) throw new Error('Gunakan origin M1 http://localhost:5173.');
        server.middlewares.use((request, response, next) => {
          if (request.headers.host !== host + ':' + port ||
            request.headers.accept?.includes('text/html') && request.url?.split('?')[0] !== path) {
            response.statusCode = 404;
            response.end();
            return;
          }
          const claim = request.url === '/_layout4_sheets_proof/claim';
          const bind = request.url === '/_layout4_sheets_proof/bind';
          if (claim || bind) {
            const role = request.headers['x-gt2-proof-role'];
            if (request.method !== 'POST' || request.headers.origin !== 'http://' + host + ':' + port ||
                request.headers['sec-fetch-site'] !== 'same-origin' || (role !== 'A' && role !== 'B') || bind && role !== 'A') {
              response.statusCode = 403;
              response.end();
              return;
            }
            try {
              const invitation = request.headers['x-gt2-proof-invitation'];
              if (bind) {
                bindInvitation(claims, commentId, request.headers['x-gt2-proof-key'], invitation, Date.now());
                response.statusCode = 204;
                response.end();
              } else {
                const result = claimRole(claims, commentId, role, Number(request.headers['x-gt2-proof-start']), Date.now(), CAP.minutes, invitation);
                response.setHeader('Content-Type', 'application/json');
                response.setHeader('Cache-Control', 'no-store');
                response.end(JSON.stringify(result));
              }
            } catch {
              response.statusCode = 409;
              response.end();
            }
            return;
          }
          next();
        });
      },
    }],
  };
});
