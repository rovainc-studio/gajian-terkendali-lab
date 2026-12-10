import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeAll, expect, it } from 'vitest';
import { hostedAuth } from '../../engineering/hosted-auth/worker';
import { FLOW, ISSUER, ORIGIN, SCOPE, SESSION, base64url, digest, encoder, nonce } from '../../engineering/hosted-auth/security';
import type { SessionDatabase, SessionStatement } from '../../engineering/hosted-auth/store';

const audience = 'e'.repeat(64);
const time = 1_800_000_000_000;
const client = '12345-fixture.apps.googleusercontent.com';
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
let keyPair: CryptoKeyPair;
let publicKey: JsonWebKey;

beforeAll(async () => {
  keyPair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  publicKey = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
});

async function assertion(claims = {}, algorithm = 'RS256') {
  const encode = (object: object) => base64url(encoder.encode(JSON.stringify(object)));
  const base = encode({ kid: 'fixture-key', alg: algorithm }) + '.' + encode({
    iss: ISSUER, aud: [audience], exp: time / 1000 + 600, sub: 'fixture-id', email: 'fixture@example.invalid', ...claims,
  });
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, encoder.encode(base));
  return base + '.' + base64url(new Uint8Array(signature));
}

function sqlite() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../../engineering/hosted-auth/schema.sql', import.meta.url), 'utf8'));
  const prepare = (sql: string): SessionStatement => {
    const statement = db.prepare(sql);
    let values: (string | number | null)[] = [];
    return {
      bind(...parameters) { values = parameters; return this; },
      async first<T>() { return (statement.get(...values) ?? null) as T | null; },
      async run() { return { success: true, meta: { changes: Number(statement.run(...values).changes) } }; },
    };
  };
  const binding: SessionDatabase = {
    withSession(bookmark) {
      expect(bookmark).toBe('first-primary');
      return {
        prepare,
        async batch(statements) {
          db.exec('BEGIN IMMEDIATE');
          try {
            const results = [];
            for (const statement of statements) results.push(await statement.run());
            db.exec('COMMIT');
            return results;
          } catch (error) {
            db.exec('ROLLBACK');
            throw error;
          }
        },
      };
    },
  };
  return { db, binding };
}

async function fixture() {
  const { db, binding } = sqlite();
  const signed = await assertion();
  let now = time;
  let challenge: string | null = null;
  let identity = 'fixture@example.invalid';
  let pause: Promise<void> | undefined;
  let notifyRefresh: (() => void) | undefined;
  let refreshCount = 0;
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push(url);
    expect(init?.redirect).toBe('error');
    if (url === ISSUER + '/cdn-cgi/access/certs') return Response.json({ keys: [{ ...publicKey, kid: 'fixture-key' }] });
    if (url === tokenEndpoint) {
      const body = init?.body as URLSearchParams;
      expect(body.get('client_id')).toBe(client);
      expect(body.get('client_secret')).toBe('fixture-secret');
      if (body.get('grant_type') === 'authorization_code') {
        expect(await digest(body.get('code_verifier') ?? '')).toBe(challenge);
        expect(body.get('redirect_uri')).toBe(ORIGIN + '/auth/callback');
        return Response.json({ access_token: 'fixture-access', refresh_token: 'fixture-refresh-secret', token_type: 'Bearer',
          scope: SCOPE, expires_in: 3600 });
      }
      expect(body.get('refresh_token')).toBe('fixture-refresh-secret');
      refreshCount++;
      notifyRefresh?.();
      await pause;
      return Response.json({ access_token: 'fixture-renewed', token_type: 'Bearer', expires_in: 3600 });
    }
    expect(url).toBe('https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer fixture-access');
    return Response.json({ user: { permissionId: 'fixture-owner', emailAddress: identity } });
  };
  const env = { GT2_AUTH_DB: binding, GT2_AUTH_KEY: nonce(), GT2_ACCESS_AUD: audience, GT2_GOOGLE_CLIENT_SECRET: 'fixture-secret',
    ASSETS: { fetch: async () => new Response('static fixture') } };
  // Separate handlers use separate isolate caches and share only the SQL binding.
  const handlers = [hostedAuth(client, fetcher, () => now), hostedAuth(client, fetcher, () => now)];
  const request = (path: string, options: { method?: string; cookie?: string; csrf?: string;
    origin?: string; token?: string; isolate?: number } = {}) => {
    const method = options.method ?? 'GET';
    const headers = new Headers();
    headers.set('Cf-Access-Jwt-Assertion', options.token ?? signed);
    if (options.cookie) headers.set('Cookie', options.cookie);
    if (options.csrf) headers.set('X-GT2-CSRF', options.csrf);
    if (method === 'POST') headers.set('Origin', options.origin ?? ORIGIN);
    return handlers[options.isolate ?? 0](new Request(ORIGIN + path, { method, headers }), env);
  };
  const cookie = (response: Response, name: string) => response.headers.getSetCookie()
    .find(value => value.startsWith(name + '='))?.split(';')[0];
  async function flow() {
    const start = await request('/auth/start', { method: 'POST' });
    expect(start.status).toBe(200);
    const url = new URL((await start.json()).next);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('scope')).toBe(SCOPE);
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    challenge = url.searchParams.get('code_challenge');
    const path = '/auth/callback?' + new URLSearchParams({ code: 'fixture-code', state: url.searchParams.get('state')! });
    return { path, cookie: cookie(start, FLOW)! };
  }
  async function login() {
    const next = await flow();
    const result = await request(next.path, next);
    expect(result.status).toBe(303);
    expect(result.headers.get('Location')).toBe('/');
    expect(result.headers.get('Cache-Control')).toContain('no-store');
    expect(result.headers.getSetCookie().find(value => value.startsWith(SESSION + '=')))
      .toContain('; Path=/; Secure; HttpOnly; SameSite=Lax;');
    const session = cookie(result, SESSION)!;
    const state = await (await request('/auth/state', { cookie: session, isolate: 1 })).json();
    expect(state.authenticated).toBe(true);
    return { cookie: session, csrf: state.csrf as string };
  }
  return { db, calls, request, login, flow, refreshCount: () => refreshCount,
    advance: (ms: number) => { now += ms; }, differentGoogle: () => { identity = 'another@example.invalid'; },
    delayRefresh: (wait: Promise<void>, notify: () => void) => { pause = wait; notifyRefresh = notify; } };
}

it('verifies JWT signature, issuer, audience, lifetime and email before exposing state', async () => {
  const { request } = await fixture();
  for (const claims of [{ aud: ['foreign'] }, { iss: 'https://other.invalid' }, { exp: 1 }, { email: undefined },
    { nbf: time / 1000 + 60 }]) {
    expect((await request('/auth/state', { token: await assertion(claims) })).status).toBe(401);
  }
  expect((await request('/auth/state', { token: await assertion({}, 'none') })).status).toBe(401);
  const valid = await assertion();
  const [header, data] = valid.split('.');
  expect((await request('/auth/state', { token: header + '.' + data + '.YmFk' })).status).toBe(401);
});

it('allows signed Service Auth to probe only the configured schema without contacting Google', async () => {
  const { request, db, calls } = await fixture();
  const token = await assertion({ sub: '', email: undefined, common_name: 'fixture.access' });
  const healthy = await request('/auth/health', { token });
  expect(healthy.status).toBe(200);
  expect(await healthy.json()).toEqual({ ready: true });
  expect((await request('/auth/health')).status).toBe(403);
  expect((await request('/auth/state', { token })).status).toBe(401);
  expect((await request('/auth/start', { token, method: 'POST' })).status).toBe(401);
  expect(calls).toEqual([ISSUER + '/cdn-cgi/access/certs']);
  db.exec('DROP TABLE gt2_auth_sessions');
  expect((await request('/auth/health', { token })).status).toBe(503);
});

it('consumes a state- and browser-bound grant and rejects a Google account mismatch', async () => {
  const { flow, request, db, differentGoogle } = await fixture();
  const first = await flow();
  expect((await request(first.path)).status).toBe(403);
  expect((await request(first.path.replace(/state=[^&]+/, 'state=' + nonce()), first)).status).toBe(403);
  differentGoogle();
  expect((await request(first.path, first)).status).toBe(403);
  expect((await request(first.path, first)).status).toBe(403);
  expect(db.prepare('SELECT count(*) AS total FROM gt2_auth_sessions').get()).toMatchObject({ total: 0 });
});

it('restores from shared SQL across isolates, encrypts credentials and binds the Access identity', async () => {
  const { db, request, login } = await fixture();
  const session = await login();
  const row = db.prepare('SELECT * FROM gt2_auth_sessions').get();
  expect(JSON.stringify(row)).not.toMatch(/fixture-refresh-secret|fixture@example.invalid|fixture-owner/);
  const result = await request('/auth/refresh', { ...session, method: 'POST', isolate: 1 });
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ token: 'fixture-renewed', owner: expect.stringMatching(/^[a-f0-9]{64}$/) });
  const signed = await assertion({ sub: 'different-fixture-id' });
  expect(await (await request('/auth/state', { ...session, token: signed })).json()).toEqual({ authenticated: false });
  expect((await request('/auth/refresh', { ...session, token: signed, method: 'POST' })).status).toBe(401);
  expect((await request('/auth/refresh', { ...session, method: 'POST', origin: 'https://foreign.invalid' })).status).toBe(403);
  expect((await request('/auth/logout', { ...session, method: 'POST', csrf: nonce() })).status).toBe(403);
});

it('keeps a single cross-isolate refresh and withholds an in-flight result after logout', async () => {
  const { login, request, delayRefresh, refreshCount } = await fixture();
  const session = await login();
  let release!: () => void;
  let started!: () => void;
  const initiated = new Promise<void>(resolve => { started = resolve; });
  delayRefresh(new Promise(resolve => { release = resolve; }), started);
  const first = request('/auth/refresh', { ...session, method: 'POST' });
  await initiated;
  expect((await request('/auth/refresh', { ...session, method: 'POST', isolate: 1 })).status).toBe(409);
  expect((await request('/auth/logout', { ...session, method: 'POST', isolate: 1 })).status).toBe(200);
  release();
  expect((await first).status).toBe(401);
  expect(refreshCount()).toBe(1);
  expect(await (await request('/auth/state', session)).json()).toEqual({ authenticated: false });
});

it('discards a stale refresh lock without retry and fails closed on a tampered envelope', async () => {
  const { db, login, request, refreshCount, advance } = await fixture();
  const stale = await login();
  db.prepare('UPDATE gt2_auth_sessions SET lock = ?, lock_until = ?').run('old-lock', time + 30000);
  advance(31000);
  expect((await request('/auth/refresh', { ...stale, method: 'POST' })).status).toBe(401);
  const tampered = await login();
  db.prepare('UPDATE gt2_auth_sessions SET sealed = ?').run('1.invalid.invalid');
  expect((await request('/auth/refresh', { ...tampered, method: 'POST' })).status).toBe(401);
  expect(refreshCount()).toBe(0);
});
