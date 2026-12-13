import { expect, it, vi } from 'vitest';
import { FLOW, SESSION, nonce } from '../../engineering/hosted-auth/security';
import { appProperties } from '../../engineering/layout4/sheets-proof/protocol';
import { hash } from '../../engineering/layout4/wire';
import { customerFixture, fixtureAccess, fixtureEmail, fixtureOrigin, fixtureOwner, fixtureRefresh } from './customer-auth-fixture';

const about = '/auth/google/drive/v3/about?fields=user(permissionId,emailAddress)';
const cookies = (response: Response, name: string) => response.headers.getSetCookie()
  .find(value => value.startsWith(name + '='))?.split(';')[0] ?? '';

type Browser = { cookie?: string; csrf?: string };
type Call = Browser & { method?: string; origin?: string; data?: object; isolate?: number };

async function fixture() {
  const f = await customerFixture();
  const request = (path: string, options: Call = {}) => {
    const method = options.method ?? 'GET';
    const headers = new Headers();
    if (method === 'POST') headers.set('Origin', options.origin ?? fixtureOrigin);
    if (options.cookie) headers.set('Cookie', options.cookie);
    if (options.csrf) headers.set('X-GT2-CSRF', options.csrf);
    if (options.data) headers.set('Content-Type', 'application/json');
    return f.handle(new Request(new URL(path, fixtureOrigin), { method, headers,
      body: options.data ? JSON.stringify(options.data) : undefined }), options.isolate);
  };
  async function flow(receipt: string, claims = {}) {
    const res = await request('/auth/start', { method: 'POST', data: { receipt } });
    expect(res.status).toBe(200);
    const callback = f.authorize(new URL((await res.json()).next), claims);
    return { callback: callback.href, cookie: cookies(res, FLOW) };
  }
  async function signIn(receipt = '', claims = {}) {
    const { callback, cookie } = await flow(receipt, claims);
    return request(callback, { cookie });
  }
  async function login(receipt: string | typeof awaitableDefault = awaitableDefault, claims = {}) {
    const result = await signIn(receipt === awaitableDefault ? await f.sign() : receipt, claims);
    expect(result.headers.get('Location')).toBe('/');
    expect(result.headers.getSetCookie().find(value => value.startsWith(SESSION + '=')))
      .toContain('; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=1800');
    const cookie = cookies(result, SESSION);
    const state = await (await request('/auth/state', { cookie, isolate: 1 })).json();
    expect(state.authenticated).toBe(true);
    return { cookie, csrf: state.csrf as string, expiresAt: state.expiresAt as number };
  }
  const withdraw = async (status: string, fields?: object) => {
    const receipt = await f.sign({ purpose: 'withdraw', status, ...fields });
    return request('/auth/order-withdrawal', { method: 'POST', data: { receipt } });
  };
  return { ...f, request, flow, signIn, login, withdraw };
}
const awaitableDefault = Symbol('fixture checkout');

it('restores the cookie across isolates and tabs with no access JWT or token returned and expires absolutely', async () => {
  const f = await fixture();
  const session = await f.login();
  const state = await f.request('/auth/state', { ...session, isolate: 1 });
  expect(state.headers.get('cache-control')).toContain('no-store');
  expect(await state.json()).toEqual({ authenticated: true, csrf: session.csrf,
    owner: expect.stringMatching(/^[0-9a-f]{64}$/), expiresAt: session.expiresAt });
  expect((await f.request(about, { ...session, isolate: 1 })).status).toBe(200);
  expect(f.calls).toMatchObject({ start: 1, exchange: 1, refresh: 0 });
  expect(JSON.stringify(f.db.prepare('SELECT * FROM gt2_auth_sessions').all())).not.toMatch(/fixture-refresh|fixture-access|gmail|fixture-subject/);
  f.advance(1799000);
  expect((await (await f.request('/auth/state', session)).json()).expiresAt).toBe(session.expiresAt);
  f.advance(1100);
  expect(await (await f.request('/auth/state', session)).json()).toEqual({ authenticated: false });
  expect((await f.request(about, session)).status).toBe(401);
});

it('checks logout CSRF and expires a copied cookie server-side', async () => {
  const f = await fixture();
  const session = await f.login();
  expect((await f.request('/auth/logout', { ...session, method: 'POST', origin: 'https://other.invalid' })).status).toBe(403);
  expect((await f.request('/auth/logout', { ...session, method: 'POST', csrf: nonce() })).status).toBe(403);
  const result = await f.request('/auth/logout', { ...session, method: 'POST' });
  expect(result.headers.getSetCookie().every(value => value.endsWith('Max-Age=0'))).toBe(true);
  expect((await f.request(about, session)).status).toBe(401);
  expect((await f.request('/auth/health', session)).status).toBe(404);
  expect((await f.request('https://alias.pages.dev/auth/state', session)).status).toBe(403);
});

it('refreshes only when needed without extending the session, serializes refresh and withholds a result after logout', async () => {
  const f = await fixture();
  f.shortGrant();
  const s = await f.login();
  expect((await f.request(about, s)).status).toBe(200);
  expect(f.calls.refresh).toBe(0);
  f.advance(16000);
  expect((await f.request(about, s)).status).toBe(200);
  expect(f.calls.refresh).toBe(1);
  expect((await (await f.request('/auth/state', s)).json()).expiresAt).toBe(s.expiresAt);
  const another = await f.login('');
  f.advance(16000);
  let entered!: () => void, release!: () => void;
  const waiting = new Promise<void>(done => { entered = done; });
  f.delayRefresh(new Promise(done => { release = done; }), entered);
  const refresh = f.request(about, another);
  await waiting;
  const inProgress = await f.request(about, { ...another, isolate: 1 });
  expect(inProgress.status).toBe(409);
  expect(inProgress.headers.get('X-GT2-Refresh-Pending')).toBe('1');
  expect((await f.request('/auth/logout', { ...another, method: 'POST', isolate: 1 })).status).toBe(200);
  release();
  expect((await refresh).status).toBe(401);
  expect(f.calls.refresh).toBe(2);
});

it('discards failed refresh and rejected Google grants without echoing provider credentials', async () => {
  const logs = (['log', 'info', 'warn', 'error'] as const).map(method => vi.spyOn(console, method).mockImplementation(() => {}));
  try {
    const f = await fixture();
    f.shortGrant();
    const s = await f.login();
    f.advance(16000);
    f.rejectRefresh();
    const failed = await f.request(about, s);
    expect(failed.status).toBe(401);
    expect(await failed.text()).not.toContain(fixtureRefresh);
    expect(await (await f.request('/auth/state', s)).json()).toEqual({ authenticated: false });
    const next = await f.login('');
    f.rejectApi();
    const invalid = await f.request(about, next);
    expect(invalid.status).toBe(401);
    expect(await invalid.text()).not.toContain(fixtureAccess);
    expect(await (await f.request('/auth/state', next)).json()).toEqual({ authenticated: false });
    expect(JSON.stringify(logs.flatMap(spy => spy.mock.calls))).not.toMatch(/fixture-(?:access|refresh)|synthetic-secret-only/);
  } finally {
    logs.forEach(spy => spy.mockRestore());
  }
});

it('fails closed on forged or replayed OAuth callbacks and validates Google issuer, audience, lifetime, nonce and email', async () => {
  const f = await fixture();
  const receipt = await f.sign();
  const { callback, cookie } = await f.flow(receipt);
  expect((await f.request(callback)).headers.get('Location')).toBe('/?auth=license');
  expect((await f.request(callback.replace(/state=[^&]+/, 'state=' + nonce()), { cookie })).headers.get('Location')).toBe('/?auth=license');
  expect((await f.request(callback, { cookie })).headers.get('Location')).toBe('/');
  expect((await f.request(callback, { cookie })).headers.get('Location')).toBe('/?auth=license');
  for (const claims of [{ iss: 'https://foreign.invalid' }, { aud: 'foreign' }, { azp: 'foreign' }, { exp: 1 },
    { iat: 1 }, { nonce: nonce() }, { email_verified: false }, { at_hash: 'mismatch' }]) {
    expect((await f.signIn(receipt, claims)).headers.get('Location')).toBe('/?auth=retry');
  }
  f.invalidSignature();
  expect((await f.signIn(receipt)).headers.get('Location')).toBe('/?auth=retry');
});

it('binds each order to one verified Google subject and requires the session-specific CSRF', async () => {
  const f = await fixture();
  const receipt = await f.sign();
  const a = await f.login(receipt);
  expect((await f.signIn('', { sub: 'different' })).headers.get('Location')).toBe('/?auth=license');
  expect((await f.signIn(receipt, { sub: 'different' })).headers.get('Location')).toBe('/?auth=license');
  expect((await f.signIn(receipt, { email: 'foreign@gmail.com' })).headers.get('Location')).toBe('/?auth=license');
  const b = await f.login(await f.sign({ order: 'other-order' }), { sub: 'different', email: fixtureEmail });
  expect((await f.request(about, { cookie: a.cookie, csrf: b.csrf })).status).toBe(403);
  expect((await f.request(about, { csrf: a.csrf })).status).toBe(401);
  expect((await f.request('/auth/google/drive/v3/files/id', { ...a, method: 'POST', data: {} })).status).toBe(400);
  expect((await f.request('/auth/google/v4/spreadsheets/id%2Fother', a)).status).toBe(400);
  expect((await f.request('/auth/google/elsewhere', a)).status).toBe(400);
  expect((await f.request(about + '&access_token=fixture-injected', a)).status).toBe(400);
  expect((await f.request('/auth/google/v4/spreadsheets/id:batchUpdate', { ...a, method: 'POST',
    origin: 'https://foreign.invalid', data: {} })).status).toBe(403);
});

it('verifies signed, expiring activation, and never reopens a refunded or revoked order on replay', async () => {
  for (const status of ['refunded', 'revoked']) {
    const f = await fixture();
    const receipt = await f.sign();
    const tampered = receipt.slice(0, -43) + nonce();
    for (const bad of [tampered, await f.sign({ exp: 1 }), await f.sign({ product: 'other' })]) {
      expect((await f.request('/auth/start', { method: 'POST', data: { receipt: bad } })).status).toBe(403);
    }
    expect((await f.request('/auth/order-withdrawal', { method: 'POST', data: { receipt } })).status).toBe(403);
    const session = await f.login(receipt);
    expect((await f.withdraw(status)).status).toBe(200);
    expect((await f.withdraw(status)).status).toBe(200);
    const calls = f.calls.drive;
    expect((await f.request(about, session)).status).toBe(401);
    expect(f.calls.drive).toBe(calls);
    expect((await f.signIn(receipt)).headers.get('Location')).toBe('/?auth=license');
    expect((await f.signIn()).headers.get('Location')).toBe('/?auth=license');
    await f.withdraw(status, { order: 'withdrawn-before-activation' });
    expect((await f.signIn(await f.sign({ order: 'withdrawn-before-activation' }))).headers.get('Location')).toBe('/?auth=license');
  }
});

it('recovers after a binding succeeds and the session insert fails', async () => {
  const f = await fixture();
  f.interruptSessionInsert();
  expect((await f.signIn(await f.sign())).headers.get('Location')).toBe('/?auth=retry');
  expect(f.db.prepare('SELECT COUNT(*) as n FROM gt2_orders').get()?.n).toBe(1);
  expect(f.db.prepare('SELECT COUNT(*) as n FROM gt2_auth_sessions').get()?.n).toBe(0);
  await f.login('');
  expect(f.db.prepare('SELECT COUNT(*) as n FROM gt2_orders').get()?.n).toBe(1);
});

it('blocks a second workbook create across sessions after a lost acknowledgment', async () => {
  const f = await fixture();
  const a = await f.login();
  const b = await f.login('');
  const path = '/auth/google/drive/v3/files?fields=id';
  const owner = hash('gt2-hosted-alpha:' + fixtureOwner);
  const run = owner.slice(0, 32).replace(/^(........)(....)(....)(....)/, '$1-$2-$3-$4-');
  const options = { method: 'POST', data: { name: 'Gajian Terkendali Alpha', mimeType: 'application/vnd.google-apps.spreadsheet',
    appProperties: appProperties(run, 'hosted-alpha') } };
  f.loseCreate();
  expect((await f.request(path, { ...a, ...options })).status).toBe(503);
  expect((await f.request(path, { ...b, ...options, isolate: 1 })).status).toBe(409);
  expect(f.calls.create).toBe(1);
});
