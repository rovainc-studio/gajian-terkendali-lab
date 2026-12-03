import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import type { IncomingMessage } from 'node:http';
import { checkDailyApproval, DailyRun, repository } from './layout4-connected/approval';
import { OWNER, RUN, SheetsProvider } from './layout4-daily-rest/provider-fixture';
import { ProofHttpError } from './engineering/layout4/sheets-proof/http';
import { CAP } from './engineering/layout4/sheets-proof/protocol';

const host = 'localhost';
const port = 5173;
const origin = 'http://' + host + ':' + port;
const endpoint = '/_layout4_connected/';
const m1ClientId = '502830107664-224j12na886hqr54n56mg9ngr92f91oq.apps.googleusercontent.com';

async function payload(request: IncomingMessage, limit: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.byteLength;
    if (size > limit) throw new Error('Envelope terlalu besar.');
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

export default defineConfig(({ mode, command, isPreview }) => {
  const actual = mode === 'connected-actual';
  const pilot = mode === 'connected-pilot';
  if (command === 'serve' && !isPreview) throw new Error('Gunakan build dan preview loopback Connected Daily.');
  const google = actual ? ' https://accounts.google.com/gsi/' : '';
  return {
    root: fileURLToPath(new URL('./layout4-connected', import.meta.url)),
    publicDir: false,
    envDir: false,
    envPrefix: [],
    define: { __GT2_DAILY_HOSTED__: false, __GT2_DAILY_REST__: false, __GT2_DAILY_CONNECTED__: true, __GT2_CONNECTED_ACTUAL__: actual, __GT2_CONNECTED_PILOT__: pilot },
    resolve: { alias: { 'node:crypto': fileURLToPath(new URL('./layout4-review/browser-crypto.ts', import.meta.url)) } },
    plugins: [{
      name: 'layout4-connected-loopback',
      configurePreviewServer(server) {
        if (server.config.preview.host !== host || server.config.preview.port !== port) throw new Error('Gunakan origin M1 ' + origin);
        const fixtureRun = pilot ? randomUUID() : RUN;
        const provider = actual ? undefined : new SheetsProvider(pilot ? 'pilot-fixture' : 'proof', fixtureRun);
        let actualRun: DailyRun | undefined;
        let clientId: string | undefined;
        let approvedOwner = OWNER;
        if (actual) {
          const approval = process.env.GT2_CONNECTED_APPROVAL ?? '';
          const email = process.env.GT2_CONNECTED_OWNER_EMAIL?.trim().toLowerCase() ?? '';
          clientId = m1ClientId;
          if (!/^[^ @]+@[^ @]+\.[^ @]+$/.test(email)) throw new Error('Masukkan akun uji untuk proyek M1.');
          const id = checkDailyApproval(approval, n => JSON.parse(execFileSync('gh', ['api', 'repos/' + repository + '/issues/comments/' + n],
            { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] })));
          approvedOwner = createHash('sha256').update(email).digest('hex');
          const gitDir = execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim();
          actualRun = new DailyRun(resolve(gitDir, 'gt2-connected-daily-runs'), id);
        }
        let fixtureDeadline: number | undefined;
        server.middlewares.use((request, response, next) => {
          if (request.headers.host !== host + ':' + port) { response.writeHead(403).end(); return; }
          if (!request.url?.startsWith(endpoint)) { next(); return; }
          const action = request.url.slice(endpoint.length);
          if (request.method !== 'POST' || request.headers.origin !== origin || request.headers['sec-fetch-site'] !== 'same-origin') {
            response.writeHead(403).end();
            return;
          }
          void (async () => {
            if (action === 'activate') {
              fixtureDeadline ??= Date.now() + CAP.minutes * 60_000;
              const run = actualRun?.start() ?? { run: fixtureRun, deadline: fixtureDeadline };
              response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ...run, approvedOwner, clientId }));
              return;
            }
            if (provider && action === 'fixture' && fixtureDeadline && Date.now() < fixtureDeadline) {
              const call = await payload(request, 3_000_000);
              const result = await provider.send(call);
              response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
              return;
            }
            if (actualRun && action === 'halt') {
              actualRun.halt();
              response.writeHead(204).end();
              return;
            }
            if (actualRun && action === 'usage') {
              response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(actualRun.counts));
              return;
            }
            if (actualRun && (action === 'permit' || action === 'bind')) {
              const input = await payload(request, 512);
              if (action === 'bind') actualRun.bind(input);
              else actualRun.permit(input);
              response.writeHead(204).end();
              return;
            }
            response.writeHead(404).end();
          })().catch((error: unknown) => response.writeHead(error instanceof ProofHttpError ? error.status : 409).end());
        });
      },
    }],
    preview: {
      host, port, strictPort: true, cors: false,
      headers: {
        'Content-Security-Policy': "default-src 'none'; script-src 'self'" + google + "; style-src 'self'" + google +
          "; connect-src 'self'" + (actual ? ' https://accounts.google.com/gsi/ https://www.googleapis.com https://sheets.googleapis.com' : '') +
          (actual ? "; frame-src https://accounts.google.com/gsi/" : '') + "; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
        'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
      },
    },
    build: { outDir: actual ? '../dist-layout4-connected-actual' : pilot ? '../dist-layout4-connected-pilot' : '../dist-layout4-connected',
      emptyOutDir: true, sourcemap: false, license: true },
  };
});
