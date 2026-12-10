import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { pathToFileURL } from 'node:url';
import { createFixtureProvider, fixtureOwner, otherOwner } from './provider.mjs';
import { createSessions, flowSeconds, sessionSeconds, SessionFailure } from './session.mjs';

const sessionCookie = '__Host-gt2-fixture-session';
const flowCookie = '__Host-gt2-fixture-flow';
const cookie = (name, value, seconds) => name + '=' + value +
  '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + seconds;
const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
};
const page = readFileSync(new URL('index.html', import.meta.url));
const browser = readFileSync(new URL('browser.mjs', import.meta.url));
const consent = readFileSync(new URL('consent.mjs', import.meta.url));

function readCookie(header, name) {
  const values = (header ?? '').split(';').map(part => part.trim()).filter(part => part.startsWith(name + '='));
  if (values.length > 1) throw new SessionFailure(403);
  return values[0]?.slice(name.length + 1);
}

function send(response, status, type, body, extra = {}) {
  response.writeHead(status, { ...headers, 'Content-Type': type, ...extra });
  response.end(body);
}

function json(response, value, status = 200, extra = {}) {
  return send(response, status, 'application/json; charset=utf-8', JSON.stringify(value), extra);
}

function requireFields(params) {
  const state = params.get('state');
  const challenge = params.get('challenge');
  if (params.getAll('state').length !== 1 || params.getAll('challenge').length !== 1 ||
      !/^[A-Za-z0-9_-]{43}$/.test(state ?? '') || !/^[A-Za-z0-9_-]{43}$/.test(challenge ?? '')) {
    throw new SessionFailure(403);
  }
  return { state, challenge };
}

async function body(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > 1024) throw new SessionFailure(413);
    parts.push(part);
  }
  return new URLSearchParams(Buffer.concat(parts).toString('utf8'));
}

async function route(request, response, { origin, provider, sessions }) {
  if (request.headers.host !== new URL(origin).host) throw new SessionFailure(403);
  const url = new URL(request.url, origin);
  if (url.origin !== origin) throw new SessionFailure(403);
  if (request.method === 'POST' && request.headers.origin !== origin) throw new SessionFailure(403);
  const key = request.method + ' ' + url.pathname;
  const session = readCookie(request.headers.cookie, sessionCookie);
  const flow = readCookie(request.headers.cookie, flowCookie);
  const csrf = request.headers['x-gt2-csrf'];

  switch (key) {
    case 'GET /':
      return send(response, 200, 'text/html; charset=utf-8', page);
    case 'GET /browser.mjs':
      return send(response, 200, 'text/javascript; charset=utf-8', browser);
    case 'GET /consent.mjs':
      return send(response, 200, 'text/javascript; charset=utf-8', consent);
    case 'GET /auth/state':
      return json(response, sessions.state(session));
    case 'POST /auth/start': {
      const next = sessions.start(session);
      const query = new URLSearchParams({ state: next.state, challenge: next.challenge });
      return json(response, { next: '/fixture/consent?' + query }, 200,
        { 'Set-Cookie': cookie(flowCookie, next.flowCookie, flowSeconds) });
    }
    case 'GET /fixture/consent': {
      const { state, challenge } = requireFields(url.searchParams);
      const form = '<!doctype html><html lang="id"><meta charset="utf-8"><title>OAuth fiktif GT2</title>' +
        '<script type="module" src="/consent.mjs"></script>' +
        '<main><h1>OAuth fiktif GT2</h1><form method="post" action="/fixture/consent">' +
        '<input type="hidden" name="state" value="' + state + '">' +
        '<input type="hidden" name="challenge" value="' + challenge + '">' +
        '<label>Akun fiktif <select name="owner"><option value="' + fixtureOwner + '">Akun A</option>' +
        '<option value="' + otherOwner + '">Akun B</option></select></label> ' +
        '<button type="submit">Izinkan sesi fiktif</button></form><p role="status"></p></main></html>';
      return send(response, 200, 'text/html; charset=utf-8', form);
    }
    case 'POST /fixture/consent': {
      if (request.headers['content-type']?.split(';', 1)[0] !== 'application/x-www-form-urlencoded') {
        throw new SessionFailure(415);
      }
      const fields = await body(request);
      const { state, challenge } = requireFields(fields);
      const code = provider.approve({ state, challenge, owner: fields.get('owner') });
      return json(response, { next: '/auth/callback?' + new URLSearchParams({ code, state }) });
    }
    case 'GET /auth/callback': {
      if (url.searchParams.getAll('state').length !== 1 || url.searchParams.getAll('code').length !== 1) {
        throw new SessionFailure(403);
      }
      const next = await sessions.complete(flow, url.searchParams.get('state'), url.searchParams.get('code'), session);
      return send(response, 303, 'text/plain', '', {
        Location: '/',
        'Set-Cookie': [cookie(flowCookie, '', 0), cookie(sessionCookie, next, sessionSeconds)],
      });
    }
    case 'POST /auth/refresh':
      return json(response, await sessions.refresh(session, csrf));
    case 'POST /auth/logout':
      await sessions.logout(session, csrf, flow);
      return json(response, { authenticated: false }, 200, {
        'Set-Cookie': [cookie(sessionCookie, '', 0), cookie(flowCookie, '', 0)],
      });
    default:
      return json(response, { error: 'Rute fixture tidak tersedia.' }, 404);
  }
}

export async function startFixture({ key, cert, port = 0, now = Date.now }) {
  const provider = createFixtureProvider(now);
  // The single Access identity is a fixture constant. No request header can select it.
  const sessions = createSessions({ provider, accessOwner: fixtureOwner, now });
  let origin;
  const server = createServer({ key, cert, requestTimeout: 5000, headersTimeout: 5000 }, (request, response) => {
    void route(request, response, { origin, provider, sessions }).catch(error => {
      const status = error instanceof SessionFailure ? error.status : 500;
      if (!response.headersSent) json(response, { error: 'Sesi fiktif tidak dapat dibuka.' }, status);
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  origin = 'https://127.0.0.1:' + server.address().port;
  return { server, origin };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [certPath, keyPath] = process.argv.slice(2);
  if (!certPath || !keyPath) throw new Error('Gunakan: node server.mjs <sertifikat-lokal> <kunci-lokal>');
  const { origin } = await startFixture({ cert: readFileSync(certPath), key: readFileSync(keyPath) });
  console.log('Fixture sesi GT2: ' + origin);
}
