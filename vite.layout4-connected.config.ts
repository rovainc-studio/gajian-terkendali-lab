import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import type { IncomingMessage } from 'node:http';
import { checkDailyApproval, DailyRun, repository } from './layout4-connected/approval';
import { checkPilotApproval, PilotRun } from './layout4-connected/pilot-approval';
import { pilotRequestGapMs, productPilotScope } from './layout4-connected/pilot-policy';
import { OWNER, RUN, SheetsProvider } from './layout4-daily-rest/provider-fixture';
import { ProofHttpError } from './engineering/layout4/sheets-proof/http';
import { CAP } from './engineering/layout4/sheets-proof/protocol';

const host = 'localhost';
const port = 5173;
const origin = 'http://' + host + ':' + port;
const endpoint = '/_layout4_connected/';
function pilotRequest(raw: string) {
  const path = new URL(raw).pathname;
  const kind = path === '/drive/v3/files' ? 'create' : path === '/drive/v3/about' ? 'about' : 'file';
  const fileId = path.split(path.startsWith('/drive/') ? '/files/' : '/spreadsheets/')[1]?.split(/[:/]/)[0];
  return { kind, target: kind === 'file' && fileId ? createHash('sha256').update(fileId).digest('hex') : undefined } as const;
}
const pilotOutput = fileURLToPath(new URL('./dist-layout4-connected-actual-pilot', import.meta.url));
const productActualOutput = fileURLToPath(new URL('./dist-layout4-connected-product-actual', import.meta.url));
const git = (...args: string[]) => execFileSync('git', args, {
  encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'],
}).trim();
const issueComment = (id: string) => JSON.parse(execFileSync('gh', ['api', 'repos/' + repository + '/issues/comments/' + id],
  { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] }));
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
  const actualProductPilot = mode === 'connected-product-actual';
  const actualPilot = mode === 'connected-actual-pilot' || actualProductPilot;
  const product = mode === 'connected-product';
  const productRehearsal = mode === 'connected-product-rehearsal';
  const rehearsal = mode === 'connected-pilot-rehearsal' || productRehearsal;
  const boundedPilot = actualPilot || rehearsal;
  const actual = mode === 'connected-actual' || actualPilot;
  const pilot = mode === 'connected-pilot' || product || boundedPilot;
  const sha = actualPilot ? git('rev-parse', 'HEAD') : undefined;
  if (actualPilot && git('status', '--porcelain', actualProductPilot ? '--untracked-files=normal' : '--untracked-files=no')) {
    throw new Error('Commit kandidat pilot harus bersih.');
  }
  const actualPilotOutput = actualProductPilot ? productActualOutput : pilotOutput;
  const pilotMeta = sha ? ['<meta name="gt2-pilot-sha" content="' + sha + '">',
    '<meta name="gt2-pilot-profile" content="' + mode + '">'] : [];
  if (command === 'serve' && !isPreview) throw new Error('Gunakan build dan preview loopback Connected Daily.');
  const google = actual ? ' https://accounts.google.com/gsi/' : '';
  return {
    root: fileURLToPath(new URL('./layout4-connected', import.meta.url)),
    publicDir: false,
    envDir: false,
    envPrefix: [],
    define: {
      __GT2_DAILY_HOSTED__: false, __GT2_DAILY_REST__: false, __GT2_DAILY_CONNECTED__: true, __GT2_HOSTED_CONNECTED__: false,
      __GT2_CONNECTED_ACTUAL__: actual, __GT2_CONNECTED_PILOT__: pilot, __GT2_BOUNDED_PILOT__: boundedPilot,
      __GT2_CONNECTED_MVP__: product || productRehearsal || actualProductPilot,
      __GT2_PRODUCT_COMPLETION__: mode === 'connected-pilot' || product,
    },
    resolve: { alias: { 'node:crypto': fileURLToPath(new URL('./layout4-review/browser-crypto.ts', import.meta.url)) } },
    plugins: [{
      name: 'layout4-connected-loopback',
      transformIndexHtml: sha ? html => html.replace('</head>', pilotMeta.join('') + '</head>') : undefined,
      configurePreviewServer(server) {
        if (server.config.preview.host !== host || server.config.preview.port !== port) throw new Error('Gunakan origin M1 ' + origin);
        const fixtureRun = pilot ? randomUUID() : RUN;
        let provider = actual || rehearsal ? undefined : new SheetsProvider(pilot ? 'pilot-fixture' : 'proof', fixtureRun);
        let pilotRun: PilotRun | undefined;
        let virtualNow = Date.now();
        let actualRun: DailyRun | undefined;
        let clientId: string | undefined;
        let approvedOwner = OWNER;
        if (actualPilot) {
          if (actualProductPilot && resolve(server.config.root, server.config.build.outDir) !== actualPilotOutput) {
            throw new Error('Preview pilot produk harus memakai direktori build kandidat yang diverifikasi.');
          }
          const id = checkPilotApproval(process.env.GT2_ACTUAL_PILOT_APPROVAL ?? '', sha!, issueComment,
            actualProductPilot ? productPilotScope : undefined);
          const page = readFileSync(resolve(actualPilotOutput, 'index.html'), 'utf8');
          if (!pilotMeta.every(tag => page.includes(tag))) {
            throw new Error('Build pilot tidak cocok dengan commit atau mode persetujuan.');
          }
          const email = process.env.GT2_CONNECTED_OWNER_EMAIL?.trim().toLowerCase() ?? '';
          if (!/^[^ @]+@[^ @]+\.[^ @]+$/.test(email)) throw new Error('Masukkan akun uji untuk proyek M1.');
          approvedOwner = createHash('sha256').update(email).digest('hex');
          clientId = m1ClientId;
          pilotRun = new PilotRun(resolve(git('rev-parse', '--git-common-dir'), 'gt2-actual-pilot-runs'), id, {
            A: process.env.GT2_PILOT_CODE_A ?? '', B: process.env.GT2_PILOT_CODE_B ?? '',
          });
        } else if (rehearsal) {
          const directory = mkdtempSync(resolve(tmpdir(), 'gt2-pilot-rehearsal-'));
          server.httpServer.once('close', () => rmSync(directory, { recursive: true, force: true }));
          pilotRun = new PilotRun(directory, '1', {
            A: 'rehearsal-only-device-A-000000000', B: 'rehearsal-only-device-B-000000000',
          }, () => virtualNow);
          provider = new SheetsProvider('pilot-actual', pilotRun.run);
        } else if (actual) {
          const approval = process.env.GT2_CONNECTED_APPROVAL ?? '';
          const email = process.env.GT2_CONNECTED_OWNER_EMAIL?.trim().toLowerCase() ?? '';
          clientId = m1ClientId;
          if (!/^[^ @]+@[^ @]+\.[^ @]+$/.test(email)) throw new Error('Masukkan akun uji untuk proyek M1.');
          const id = checkDailyApproval(approval, issueComment);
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
            if (pilotRun && action !== 'fixture') {
              const input = await payload(request, 512);
              const secret = request.headers['x-gt2-pilot-ticket'];
              if (action === 'activate') {
                const { role, ticket, run, deadline } = pilotRun.activate(input);
                response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ role, ticket, run, deadline, approvedOwner, clientId }));
                return;
              }
              if (action === 'usage') {
                const usage = pilotRun.usage(secret);
                response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(usage));
                return;
              }
              if (action === 'permit' || action === 'bind' || action === 'halt') {
                if (action === 'permit') {
                  if (rehearsal) virtualNow += pilotRequestGapMs;
                  pilotRun.permit(secret, input);
                } else if (action === 'bind') pilotRun.bind(secret, input);
                else pilotRun.halt(secret);
                response.writeHead(204).end();
                return;
              }
              response.writeHead(404).end();
              return;
            }
            if (action === 'activate') {
              fixtureDeadline ??= Date.now() + CAP.minutes * 60_000;
              const run = actualRun?.start() ?? { run: fixtureRun, deadline: fixtureDeadline };
              response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ...run, approvedOwner, clientId }));
              return;
            }
            if (provider && action === 'fixture' && (rehearsal || fixtureDeadline && Date.now() < fixtureDeadline)) {
              const call = await payload(request, 3_000_000);
              if (pilotRun) {
                const { kind, target } = pilotRequest(call.url);
                virtualNow += pilotRequestGapMs;
                pilotRun.permit(request.headers['x-gt2-pilot-ticket'], { kind, channel: call.channel, target });
              }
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
    build: { outDir: actualPilot ? actualPilotOutput : product ? '../dist-layout4-connected-product' :
      productRehearsal ? '../dist-layout4-connected-product-rehearsal' :
      rehearsal ? '../dist-layout4-connected-pilot-rehearsal' :
      actual ? '../dist-layout4-connected-actual' : pilot ? '../dist-layout4-connected-pilot' : '../dist-layout4-connected',
      emptyOutDir: true, sourcemap: false, license: true },
  };
});
