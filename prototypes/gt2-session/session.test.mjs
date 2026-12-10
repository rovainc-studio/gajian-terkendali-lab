import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFixtureProvider, fixtureOwner, otherOwner } from './provider.mjs';
import { challengeFor, createSessions, flowSeconds, nonce, scope, sessionSeconds } from './session.mjs';

function setup() {
  let time = 0;
  const now = () => time;
  const provider = createFixtureProvider(now);
  const records = new Map();
  const sessions = createSessions({ provider, accessOwner: fixtureOwner, records, now });
  return {
    provider, sessions, records, now, advance: ms => { time += ms; },
    async login(owner = fixtureOwner, previous) {
      const flow = sessions.start(previous);
      return sessions.complete(flow.flowCookie, flow.state, provider.approve({ ...flow, owner }), previous);
    },
  };
}

test('requires the browser flow, state, one-time code and matching PKCE challenge', async () => {
  const { provider, sessions, advance } = setup();
  const flow = sessions.start();
  const code = provider.approve({ ...flow, owner: fixtureOwner });
  await assert.rejects(sessions.complete(nonce(), flow.state, code), { status: 403 });
  await assert.rejects(sessions.complete(flow.flowCookie, nonce(), code), { status: 403 });
  const cookie = await sessions.complete(flow.flowCookie, flow.state, code);
  assert.equal(sessions.state(cookie).authenticated, true);
  await assert.rejects(sessions.complete(flow.flowCookie, flow.state, code), { status: 403 });

  const wrongChallenge = sessions.start();
  const wrongCode = provider.approve({ ...wrongChallenge, challenge: challengeFor(nonce()), owner: fixtureOwner });
  await assert.rejects(sessions.complete(wrongChallenge.flowCookie, wrongChallenge.state, wrongCode), { status: 403 });

  const expired = sessions.start();
  const expiredCode = provider.approve({ ...expired, owner: fixtureOwner });
  advance(flowSeconds * 1000);
  await assert.rejects(sessions.complete(expired.flowCookie, expired.state, expiredCode), { status: 403 });
});

test('refuses a different OAuth account or scope without replacing an existing session', async () => {
  const { login, provider, sessions, records } = setup();
  const cookie = await login();
  await assert.rejects(login(otherOwner, cookie), { status: 403 });
  const exchange = provider.exchange;
  provider.exchange = async input => ({ ...await exchange(input), scope: 'https://www.googleapis.com/auth/drive' });
  await assert.rejects(login(fixtureOwner, cookie), { status: 403 });
  assert.equal(records.size, 1);
  assert.equal(sessions.state(cookie).authenticated, true);
});

test('stores an authenticated encrypted refresh token and rotates the cookie after sign-in', async () => {
  const { login, provider, sessions, records } = setup();
  const exchange = provider.exchange;
  let fixtureToken;
  provider.exchange = async input => {
    const grant = await exchange(input);
    fixtureToken = grant.refreshToken;
    return grant;
  };
  const cookie = await login();
  const first = records.get(challengeFor(cookie));
  assert(!records.has(cookie));
  assert.equal(first.encrypted.version, 1);
  assert(Buffer.isBuffer(first.encrypted.ciphertext));
  assert(!JSON.stringify(first).includes(fixtureToken));

  const rotated = await login(fixtureOwner, cookie);
  const second = records.get(challengeFor(rotated));
  assert.notEqual(cookie, rotated);
  assert.deepEqual(sessions.state(cookie), { authenticated: false });
  second.encrypted = first.encrypted;
  await assert.rejects(sessions.refresh(rotated, second.csrf), { status: 401 });
  assert.deepEqual(sessions.state(rotated), { authenticated: false });
});

test('checks CSRF, refreshes across reload and enforces the absolute session lifetime', async () => {
  const { login, sessions, advance } = setup();
  const cookie = await login();
  await assert.rejects(sessions.refresh(cookie, nonce()), { status: 403 });
  await assert.rejects(sessions.logout(cookie, undefined), { status: 403 });
  const state = sessions.state(cookie);
  assert.deepEqual(sessions.state(cookie), state);
  const first = await sessions.refresh(cookie, state.csrf);
  advance((sessionSeconds - 10) * 1000);
  const refreshed = await sessions.refresh(cookie, state.csrf);
  assert.notEqual(first.accessToken, refreshed.accessToken);
  assert.equal(refreshed.expiresAt, state.expiresAt);
  advance(10 * 1000);
  await assert.rejects(sessions.refresh(cookie, state.csrf), { status: 401 });
});

test('serializes refresh and prevents publication of its result after logout', async () => {
  const { login, provider, sessions } = setup();
  const cookie = await login();
  const { csrf } = sessions.state(cookie);
  let calls = 0;
  let revoked = false;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const revoke = provider.revoke;
  provider.refresh = () => { calls++; return pending; };
  provider.revoke = async token => { revoked = true; await revoke(token); };
  const first = assert.rejects(sessions.refresh(cookie, csrf), { status: 401 });
  const second = assert.rejects(sessions.refresh(cookie, csrf), { status: 401 });
  assert.equal(calls, 1);
  await sessions.logout(cookie, csrf);
  assert.equal(revoked, true);
  release({ owner: fixtureOwner, scope, accessToken: nonce(), expiresAt: 100000 });
  await Promise.all([first, second]);
  assert.deepEqual(sessions.state(cookie), { authenticated: false });
});

test('saves rotated refresh tokens without retaining the previous plaintext', async () => {
  const { login, provider, sessions } = setup();
  const cookie = await login();
  const { csrf } = sessions.state(cookie);
  const refresh = provider.refresh;
  const rotated = nonce();
  let calls = 0;
  provider.refresh = async token => {
    if (++calls === 1) return { ...await refresh(token), refreshToken: rotated };
    assert.equal(token, rotated);
    return { owner: fixtureOwner, scope, accessToken: nonce(), expiresAt: 60000 };
  };
  await sessions.refresh(cookie, csrf);
  await sessions.refresh(cookie, csrf);
  assert.equal(calls, 2);
});

test('prevents an in-flight callback from reopening a logged-out session', async () => {
  const { login, provider, sessions } = setup();
  const cookie = await login();
  const { csrf } = sessions.state(cookie);
  const flow = sessions.start(cookie);
  const code = provider.approve({ ...flow, owner: fixtureOwner });
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const exchange = provider.exchange;
  provider.exchange = async input => {
    const result = await exchange(input);
    await wait;
    return result;
  };
  const rejected = assert.rejects(sessions.complete(flow.flowCookie, flow.state, code, cookie), { status: 401 });
  await sessions.logout(cookie, csrf, flow.flowCookie);
  release();
  await rejected;
  assert.equal(sessions.state(cookie).authenticated, false);
});
