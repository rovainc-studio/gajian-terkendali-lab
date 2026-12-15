import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { customerAuth } from '../../engineering/hosted-auth/customer-worker';
import type { AdmissionBinding } from '../../engineering/hosted-auth/admission';
import type { LynkEnv } from '../../engineering/hosted-auth/lynk';
import { SCOPE, base64url, digest, encoder, nonce } from '../../engineering/hosted-auth/security';
import { lynkOrderPrefix, orderIdentity } from '../../engineering/hosted-auth/entitlement';
import { sqliteAuth } from './auth-sqlite';

export const client = '12345-fixture.apps.googleusercontent.com';
export const fixtureOrigin = 'https://gt2-commercial-fixture.pages.dev';
export const fixtureOwner = 'fictional-owner-permission';
export const fixtureEmail = 'gt2-fictional@gmail.com';
export const fixtureAccess = 'fixture-access-only-on-server';
export const fixtureRefresh = 'fixture-refresh-only-on-server';
export const fixtureScope = SCOPE + ' openid https://www.googleapis.com/auth/userinfo.email';
const encode = (value: object) => base64url(encoder.encode(JSON.stringify(value)));

export async function customerFixture(provider?: (input: string, init?: RequestInit) => Promise<Response>, runtime = customerAuth,
  lynk?: { env: LynkEnv; fetch: typeof fetch }, admission?: { binding?: AdmissionBinding },
  pilot?: { origin: string; owner?: string; schema?: boolean }) {
  const sql = sqliteAuth();
  const origin = pilot?.origin ?? fixtureOrigin;
  if (pilot?.schema) sql.db.exec(readFileSync(new URL('../../engineering/hosted-auth/complimentary-schema.sql', import.meta.url), 'utf8'));
  const access = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', access.publicKey);
  const order = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, true, ['sign']);
  const env = { GT2_AUTH_DB: sql.binding, GT2_AUTH_KEY: nonce(), GT2_GOOGLE_CLIENT_SECRET: 'synthetic-secret-only',
    GT2_ORDER_KEY: base64url(new Uint8Array(await crypto.subtle.exportKey('raw', order))),
    GT2_COMPLIMENTARY_OWNER_EMAIL: pilot?.owner,
    GT2_ADMISSION: admission ? admission.binding : { getByName: () => ({ fetch: async () => new Response(null, { status: 204 }) }) },
    ASSETS: { fetch: async () => new Response('asset') }, ...lynk?.env };
  let delta = 0;
  const now = () => Date.now() + delta;
  const authorizations = new Map<string, { url: URL; claims: object }>();
  const calls = { start: 0, exchange: 0, refresh: 0, jwks: 0, drive: 0, reads: 0, writes: 0, create: 0 };
  let tokenLife = 3600;
  let rejectRefresh = false;
  let holdRefresh: Promise<void> | undefined;
  let notifyRefresh: (() => void) | undefined;
  let driveEmail = fixtureEmail;
  let rejectApi = false;
  let lostCreate = false;
  let rejectSignature = false;
  let revoked = false;

  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(init?.redirect, 'error');
    if (url.origin === 'https://api.lynk.id' && lynk) return lynk.fetch(input, init);
    if (url.href === 'https://www.googleapis.com/oauth2/v3/certs') {
      calls.jwks++;
      return Response.json({ keys: [{ ...jwk, kid: 'fixture-google-key', alg: 'RS256', use: 'sig' }] });
    }
    if (url.href === 'https://oauth2.googleapis.com/token') {
      const params = init?.body as URLSearchParams;
      assert.equal(params.get('client_id'), client);
      assert.equal(params.get('client_secret'), env.GT2_GOOGLE_CLIENT_SECRET);
      if (params.get('grant_type') === 'refresh_token') {
        calls.refresh++;
        assert.equal(params.get('refresh_token'), fixtureRefresh);
        notifyRefresh?.();
        await holdRefresh;
        if (rejectRefresh) return Response.json({ echo: fixtureRefresh }, { status: 400 });
        return Response.json({ access_token: fixtureAccess, token_type: 'Bearer', expires_in: 3600, scope: fixtureScope });
      }
      calls.exchange++;
      const code = params.get('code') ?? '';
      const entry = authorizations.get(code)!;
      assert(entry);
      authorizations.delete(code);
      assert.equal(await digest(params.get('code_verifier') ?? ''), entry.url.searchParams.get('code_challenge'));
      assert.equal(params.get('redirect_uri'), origin + '/auth/callback');
      const seconds = Math.floor(now() / 1000);
      const payload = encode({ iss: 'https://accounts.google.com', aud: client, exp: seconds + 600, iat: seconds,
        sub: 'fixture-subject', email: fixtureEmail, email_verified: true, nonce: entry.url.searchParams.get('nonce'), ...entry.claims });
      const signed = encode({ alg: 'RS256', kid: 'fixture-google-key' }) + '.' + payload;
      const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', access.privateKey, encoder.encode(signed)));
      if (rejectSignature) sig[0] ^= 1;
      return Response.json({ access_token: fixtureAccess, token_type: 'Bearer', expires_in: tokenLife,
        refresh_token: fixtureRefresh, scope: fixtureScope, id_token: signed + '.' + base64url(sig) });
    }
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ' + fixtureAccess);
    const isDrive = url.hostname === 'www.googleapis.com';
    assert(isDrive || url.hostname === 'sheets.googleapis.com');
    calls[isDrive ? 'drive' : url.pathname.endsWith(':batchUpdate') ? 'writes' : 'reads']++;
    const create = isDrive && url.pathname === '/drive/v3/files' && init?.method === 'POST';
    if (create) calls.create++;
    if (rejectApi) return Response.json({ echo: fixtureAccess }, { status: 401 });
    if (revoked) throw new Error('Unexpected outbound call after revocation');
    if (!provider && url.pathname.endsWith('/about')) {
      return Response.json({ user: { permissionId: fixtureOwner, emailAddress: driveEmail } });
    }
    const result = provider ? await provider(url.href, init)
      : Response.json(url.pathname === '/drive/v3/files' && !create ? { files: [] } : { mock: true });
    if (create && lostCreate) throw new Error('fixture: lost create acknowledgement');
    return result;
  };

  const runtimes = [runtime(origin, client, fetcher, now), runtime(origin, client, fetcher, now)];
  async function handle(request: Request, isolate = 0) {
    if (new URL(request.url).pathname === '/auth/start') {
      calls.start++;
      if (!request.headers.has('CF-Connecting-IP')) request.headers.set('CF-Connecting-IP', '192.0.2.1');
    }
    return runtimes[isolate](request, env);
  }
  function authorize(url: URL, claims = {}) {
    assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(url.searchParams.get('scope'), 'openid email ' + SCOPE);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    const code = nonce();
    authorizations.set(code, { url, claims });
    const callback = new URL('/auth/callback', origin);
    callback.search = new URLSearchParams({ state: url.searchParams.get('state')!, code }).toString();
    return callback;
  }
  async function sign(fields: Record<string, unknown> = {}, withPaidProof = true) {
    const receipt = {
      order: 'lynk.fixture-order', product: 'gt2', purpose: 'activate', email: fixtureEmail,
      exp: Math.floor(now() / 1000) + 600, ...fields,
    };
    if (withPaidProof && receipt.purpose === 'activate' && receipt.order.startsWith(lynkOrderPrefix)) {
      sql.db.prepare('INSERT OR IGNORE INTO gt2_lynk_payments (id) VALUES (?)').run(await orderIdentity(receipt.order));
    }
    const payload = 'v1.' + encode(receipt);
    return payload + '.' + base64url(new Uint8Array(await crypto.subtle.sign('HMAC', order, encoder.encode(payload))));
  }
  return { ...sql, handle, authorize, sign, calls, authKey: env.GT2_AUTH_KEY, orderKey: env.GT2_ORDER_KEY, now, origin,
    configureComplimentaryOwner: (email?: string) => { env.GT2_COMPLIMENTARY_OWNER_EMAIL = email; },
    advance: (ms: number) => { delta += ms; },
    shortGrant: () => { tokenLife = 30; }, rejectRefresh: () => { rejectRefresh = true; },
    differentDrive: () => { driveEmail = 'different@gmail.com'; }, invalidSignature: () => { rejectSignature = true; },
    rejectApi: () => { rejectApi = true; }, loseCreate: () => { lostCreate = true; }, freezeProvider: () => { revoked = true; },
    delayRefresh: (wait: Promise<void>, notify: () => void) => { holdRefresh = wait; notifyRefresh = notify; } };
}
