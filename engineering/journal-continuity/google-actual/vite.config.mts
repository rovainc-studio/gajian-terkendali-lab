import { writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('./', import.meta.url));
const client = process.env.GT2_CONTINUITY_OAUTH_CLIENT_ID;
if (!client || !/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(client)) throw Error('Client ID Testing M1 wajib.');
const owner = process.env.GT2_CONTINUITY_OWNER_EMAIL?.trim().toLowerCase();
if (!owner || !/^[^ @]+@[^ @]+\.[^ @]+$/.test(owner)) throw Error('Akun pemilik fixture wajib.');
const ownerHash = createHash('sha256').update(owner).digest('hex');
const origin = 'http://localhost:5173';
const resumeFile = process.env.GT2_CONTINUITY_RESUME_FILE;
const resumeMarker = process.env.GT2_CONTINUITY_RESUME_MARKER;
if ((resumeFile || resumeMarker) && (!resumeFile || !/^[A-Za-z0-9_-]{15,150}$/.test(resumeFile) ||
  !resumeMarker || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(resumeMarker))) {
  throw Error('Identitas resume fixture tidak sah.');
}
const crossRaw = process.env.GT2_CONTINUITY_CROSS_FIXTURE;
const cross = crossRaw ? JSON.parse(crossRaw) as { marker: string; parent: string; control: string; successor: string } : undefined;
if (cross && (process.env.GT2_CONTINUITY_CROSS_WRITE !== '1' || resumeFile ||
  !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(cross.marker) ||
  ![cross.parent, cross.control, cross.successor].every(file => /^[A-Za-z0-9_-]{15,150}$/.test(file)) ||
  new Set([cross.parent, cross.control, cross.successor]).size !== 3)) {
  throw Error('Fixture lintas workbook atau sakelar tulis belum sah.');
}
const setupLock = process.env.GT2_CONTINUITY_SETUP_LOCK;
if (setupLock && (cross || resumeFile || process.env.GT2_CONTINUITY_CROSS_WRITE !== '1')) {
  throw Error('Setup fixture tidak diotorisasi untuk mode ini.');
}
const crossResume = process.env.GT2_CONTINUITY_CROSS_RESUME;
if (crossResume && (setupLock || cross || resumeFile || process.env.GT2_CONTINUITY_CROSS_WRITE !== '1' ||
  !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(crossResume))) {
  throw Error('Resume lintas workbook tidak sah.');
}
const marker = cross?.marker ?? crossResume ?? resumeMarker ?? randomUUID();
const deadline = Date.now() + 20 * 60_000;
const allowed = new Set(['A', 'B']);
const ready = new Set<string>();
const armed = new Set<string>();
const races: Record<string, { accepted: boolean; winner: string }> = {};
const recovered = new Set<string>();
const crossResults = new Map<string, boolean>();
let attempted = Boolean(resumeFile);
let id: string | undefined = cross?.control ?? resumeFile;
let startAt: number | undefined;
let dropped = false;
let stopped = false;
const events: { action: string; role: string; outcome: string }[] = [];

export default defineConfig(({ command }) => {
  if (command !== 'serve') throw Error('Probe ini hanya dapat dijalankan pada loopback.');
  return {
    root, envDir: false, envPrefix: [], publicDir: false, appType: 'mpa',
    resolve: { alias: { 'node:crypto': fileURLToPath(new URL('../../../layout4-review/browser-crypto.ts', import.meta.url)) } },
    define: { 'import.meta.env.GT2_CONTINUITY_CLIENT': JSON.stringify(client),
      'import.meta.env.GT2_CONTINUITY_OWNER': JSON.stringify(ownerHash),
      'import.meta.env.GT2_CONTINUITY_CROSS': JSON.stringify(cross ?? null),
      'import.meta.env.GT2_CONTINUITY_SETUP': JSON.stringify(Boolean(setupLock)),
      'import.meta.env.GT2_CONTINUITY_CROSS_RESUME': JSON.stringify(Boolean(crossResume)) },
    server: { host: 'localhost', port: 5173, strictPort: true, hmr: false, ws: false, cors: false, forwardConsole: false,
      fs: { allow: [fileURLToPath(new URL('../../../', import.meta.url))] },
      headers: { 'Cache-Control': 'no-store', 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; script-src 'self' https://accounts.google.com; frame-src https://accounts.google.com; style-src 'self' https://accounts.google.com; connect-src 'self' https://accounts.google.com https://www.googleapis.com https://sheets.googleapis.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" },
    },
    plugins: [{
      name: 'gt2-continuity-loopback',
      transformIndexHtml: { order: 'post', handler: html => html.replace(/^\s*<script type="module" src="\/@vite\/client"><\/script>\s*$/m, '\n') },
      configureServer(server) {
        server.middlewares.use(async (request, response, next) => {
          if (request.headers.host !== 'localhost:5173') { response.statusCode = 403; return response.end(); }
          if (request.url !== '/coordinate') return next();
          response.setHeader('Content-Type', 'application/json');
          const finish = () => response.end(JSON.stringify({ marker, deadline, id, startAt, dropped,
            ready: ready.size === 2, races, events, crossWinners: crossResults.size === 2 ? [...crossResults.values()].filter(Boolean).length : null, complete: recovered.size === 2, stopped }));
          let event = { action: 'request', role: '-', outcome: 'rejected' };
          try {
            if (request.method === 'GET') return finish();
            if (request.method !== 'POST' || request.headers.origin !== origin ||
              request.headers['sec-fetch-site'] !== 'same-origin' || Date.now() > deadline) throw Error();
            let raw = '';
            for await (const part of request) {
              raw += String(part);
              if (raw.length > 550) throw Error();
            }
            const { action, role, data } = JSON.parse(raw);
            event = { action: typeof action === 'string' && /^[a-z-]{1,20}$/.test(action) ? action : 'invalid',
              role: allowed.has(role) ? role : '-', outcome: stopped ? 'stopped' : 'rejected' };
            if (!allowed.has(role) || stopped) throw Error();
            switch (action) {
              case 'ready': if (ready.has(role)) throw Error(); ready.add(role); break;
              case 'claim': if (role !== 'A' || ready.size !== 2 || attempted) throw Error(); attempted = true; break;
              case 'file': if (role !== 'A' || !attempted || id || !/^[A-Za-z0-9_-]{15,150}$/.test(data)) throw Error(); id = data; break;
              case 'armed': if ((!id && !crossResume) || armed.has(role)) throw Error(); armed.add(role); if (armed.size === 2) startAt = Date.now() + 2_500; break;
              case 'race': if (!startAt || races[role] || typeof data?.accepted !== 'boolean' || !allowed.has(data.winner)) throw Error();
                races[role] = { accepted: data.accepted, winner: data.winner }; break;
              case 'lost': if (role !== 'A' || !races.A || !races.B || dropped) throw Error(); dropped = true; break;
              case 'recovered': if (!dropped || recovered.has(role)) throw Error(); recovered.add(role); break;
              case 'setup-claim':
                if (!setupLock || role !== 'A' || attempted) throw Error();
                writeFileSync(setupLock, JSON.stringify({ marker, startedAt: Date.now() }), { flag: 'wx', mode: 0o600 });
                attempted = true;
                break;
              case 'cross-result': if ((!cross && !crossResume) || !startAt || crossResults.has(role) || typeof data !== 'boolean') throw Error(); crossResults.set(role, data); break;
              case 'stop': stopped = true; break;
              default: throw Error();
            }
            event.outcome = "accepted";
            if (events.length < 24) events.push(event);
            return finish();
          } catch {
            if (events.length < 24) events.push(event);
            response.statusCode = 409;
            return response.end('{}');
          }
        });
      },
    }],
  };
});
