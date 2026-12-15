import { customerIdentity, emailPattern } from './customer-identity';
import { admit, admitStart } from './admission';
import type { AdmissionBinding } from './admission';
import { customerCookie, issueCustomerCookie } from './customer-cookie';
import { googleTarget, gridFilters, gridTopology, parseBody, readCustomerBody, requestField, sheetBatch, sheetsRead } from './customer-google';
import { GOOGLE_PROXY } from './google-transport';
import { createContract, listContract, workbookAccess } from './customer-workbook';
import { seedSheet, topology } from '../layout4/sheets-proof/protocol';
import type { Send } from '../layout4/sheets-proof/protocol';
import { volumeSeedRange } from '../journal-continuity/hosted-volume-storage';
import { LIMIT } from '../layout4/wire';
import { complimentaryOrigin } from './complimentary-contract';
import { entitlements, verifyOrder } from './entitlement';
import { driveIdentity, googleOAuth } from './google';
import { acceptLynkWebhook, acknowledgeLynkTest } from './lynk';
import type { LynkEnv } from './lynk';
import { fulfillLynkRequest } from './lynk-fulfillment';
import type { LynkFulfillmentEnv } from './lynk-fulfillment';
import { AuthError, FLOW, FLOW_SECONDS, SESSION, SESSION_SECONDS, cookie, digest, encryptionKey, equalNonce,
  hostedOwner, jsonResponse, nonce, noncePattern, seal, unseal } from './security';
import { authStore } from './store';
import type { Flow, Session, SessionDatabase } from './store';

type Env = LynkEnv & LynkFulfillmentEnv & {
  GT2_AUTH_DB: SessionDatabase;
  GT2_ADMISSION?: AdmissionBinding;
  GT2_AUTH_KEY: string;
  GT2_GOOGLE_CLIENT_SECRET: string;
  GT2_ORDER_KEY: string;
  GT2_COMPLIMENTARY_OWNER_EMAIL?: string;
  GT2_ONBOARDING_TIMING_UNTIL_MS?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
};
type Credential = { token: string; refresh: string; expiresAt: number;
  drive?: { owner: string; email: string; checkedAt: number } };
declare const __GT2_SESSION_GOOGLE_CLIENT_ID__: string;
declare const __GT2_CUSTOMER_ORIGIN__: string;

const FLOW_IDENTITY = 'customer-v1';
const onboardingIdentityFreshMs = 60_000;
const logOnboardingTiming = (env: Env, now: number, timing: string) => {
  if (Number(env.GT2_ONBOARDING_TIMING_UNTIL_MS) > now) console.info('GT2 onboarding timing: ' + timing);
};
const sessionContext = (session: Session) => ['gt2-customer-session-v1', session.id, session.identity, session.owner, session.expires] as const;
const flowContext = (flow: Flow) => ['gt2-customer-flow-v1', flow.id, flow.state, flow.expires] as const;
const headers = {
  'Cache-Control': 'no-store, private',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
};
function json(value: unknown, status = 200, cookies: string[] = []) {
  const response = Response.json(value, { status, headers });
  for (const item of cookies) response.headers.append('Set-Cookie', item);
  return response;
}

const signedOut = () => json({ authenticated: false }, 200, [cookie(SESSION, '', 0), cookie(FLOW, '', 0)]);

export function customerAuth(origin: string, clientId: string, fetcher: typeof fetch = fetch, now = Date.now) {
  const verifyGoogle = customerIdentity(clientId, fetcher, now);

  return async (request: Request, env: Env): Promise<Response> => {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/auth/')) return env.ASSETS.fetch(request);
    try {
      if (url.origin !== origin) throw new AuthError(403);
      const route = request.method + ' ' + url.pathname;
      const proxy = url.pathname === GOOGLE_PROXY || url.pathname.startsWith(GOOGLE_PROXY + '/');
      if (!proxy && !['GET /auth/state', 'POST /auth/start', 'GET /auth/callback', 'POST /auth/logout',
        'POST /auth/order-withdrawal', 'POST /auth/lynk/webhook', 'POST /auth/lynk/test-url',
        'POST /auth/lynk/fulfillment'].includes(route)) {
        return json({ error: 'Rute tidak tersedia.' }, 404);
      }
      if (!proxy && route !== 'GET /auth/callback' && url.search) throw new AuthError(400);
      if (route === 'POST /auth/lynk/test-url') {
        const result = await acknowledgeLynkTest(request, env.GT2_LYNK_TEST_UNTIL, now());
        return result ? json({ result }) : json({ error: 'Rute tidak tersedia.' }, 404);
      }
      if (route === 'POST /auth/lynk/webhook') {
        return json({ result: await acceptLynkWebhook(request, env, fetcher) });
      }
      if (route === 'POST /auth/lynk/fulfillment') {
        return json(await fulfillLynkRequest(request, env, now));
      }
      if (request.method === 'POST' && route !== 'POST /auth/order-withdrawal' && request.headers.get('Origin') !== origin) {
        throw new AuthError(403);
      }
      const target = proxy ? googleTarget(request, url) : undefined;
      const sessionCookie = route === 'POST /auth/order-withdrawal' ? undefined :
        await customerCookie(request, SESSION, env.GT2_AUTH_KEY, origin, now());
      const state = route === 'GET /auth/state';
      const logout = route === 'POST /auth/logout';
      if (!sessionCookie && state) return json({ authenticated: false });
      if (!sessionCookie && logout) return signedOut();
      const sessionId = sessionCookie && await digest(sessionCookie.value);
      let startReceipt: string | undefined;
      if (route === 'POST /auth/start') {
        startReceipt = await requestField(request, 'receipt');
        await admitStart(env.GT2_ADMISSION, request, env.GT2_AUTH_KEY);
      }
      if (target) {
        if (!sessionCookie) throw new AuthError(401);
        if (!noncePattern.test(request.headers.get('X-GT2-CSRF') ?? '')) throw new AuthError(403);
        // Reserve from one shared bucket before a session cookie can trigger any D1 work.
        await admit(env.GT2_ADMISSION, 'proxy-ingress');
      }
      if ((state || logout) && sessionCookie) {
        if (sessionCookie.legacy) await admit(env.GT2_ADMISSION, 'session-ingress');
        else await admit(env.GT2_ADMISSION, logout ? 'verified-logout' : 'verified-state', sessionId);
      }
      let callback: { id: string; state: string; code: string } | undefined;
      if (route === 'GET /auth/callback') {
        const state = url.searchParams.get('state');
        const code = url.searchParams.get('code');
        if (!state || !noncePattern.test(state) || !code || !/^[!-~]{1,2048}$/.test(code) ||
            url.searchParams.getAll('state').length !== 1 || url.searchParams.getAll('code').length !== 1) throw new AuthError(403);
        const flowCookie = await customerCookie(request, FLOW, env.GT2_AUTH_KEY, origin, now(), state);
        if (!flowCookie) throw new AuthError(403);
        const id = await digest(flowCookie.value);
        if (flowCookie.legacy) await admit(env.GT2_ADMISSION, 'session-ingress');
        else await admit(env.GT2_ADMISSION, 'verified-flow', id);
        callback = { id, state, code };
      }
      const configuredOwner = env.GT2_COMPLIMENTARY_OWNER_EMAIL?.toLowerCase();
      const complimentaryEmail = origin === complimentaryOrigin && configuredOwner && configuredOwner.length <= 254 &&
        emailPattern.test(configuredOwner) ? configuredOwner : undefined;
      const complimentaryOwner = complimentaryEmail ? await digest('gt2-complimentary-owner:' + complimentaryEmail) : undefined;
      const licenses = entitlements(env.GT2_AUTH_DB, complimentaryOwner);

      if (route === 'POST /auth/order-withdrawal') {
        const receipt = await verifyOrder(await requestField(request, 'receipt'), env.GT2_ORDER_KEY, now());
        if (receipt.purpose !== 'withdraw') throw new AuthError(403);
        if (receipt.source === 'complimentary') {
          if (origin !== complimentaryOrigin) throw new AuthError(403);
          await licenses.revokeComplimentary(receipt.order, now());
        } else {
          await licenses.withdraw(receipt.order, receipt.status);
        }
        return json({ accepted: true });
      }
      const store = authStore(env.GT2_AUTH_DB);
      const active = sessionId ? await store.customerSession(sessionId, now()) : null;
      if (state) {
        if (!active) return json({ authenticated: false });
        if (!await licenses.active(active.identity, now())) return json({ authenticated: false, csrf: active.csrf });
        return json({ authenticated: true, csrf: active.csrf, owner: active.owner, expiresAt: active.expires });
      }
      if (active && route !== 'GET /auth/callback' && !equalNonce(active.csrf, request.headers.get('X-GT2-CSRF'))) {
        throw new AuthError(403);
      }
      if (logout) {
        if (active && !await store.logout(active.id, active.identity)) throw new AuthError(503);
        return signedOut();
      }

      const key = await encryptionKey(env.GT2_AUTH_KEY);
      if (!/^[A-Za-z0-9_-]{8,256}$/.test(env.GT2_GOOGLE_CLIENT_SECRET ?? '')) throw new AuthError(503);
      const google = googleOAuth(clientId, env.GT2_GOOGLE_CLIENT_SECRET, fetcher, now, origin, true);

      if (route === 'POST /auth/start') {
        if (active && await licenses.active(active.identity, now())) throw new AuthError(409);
        const receipt = startReceipt!;
        if (receipt) {
          const activation = await verifyOrder(receipt, env.GT2_ORDER_KEY, now());
          if (activation.purpose !== 'activate' || (activation.source === 'complimentary'
            ? activation.email !== complimentaryEmail : !await licenses.lynkPaid(activation.order))) {
            throw new AuthError(403);
          }
        }
        if (active && !await store.logout(active.id, active.identity)) throw new AuthError(503);
        const state = nonce(), verifier = nonce(), loginNonce = nonce();
        const expires = now() + FLOW_SECONDS * 1000;
        const flowCookie = await issueCustomerCookie(env.GT2_AUTH_KEY, origin, FLOW, expires, state);
        const flow: Flow = { id: await digest(flowCookie), identity: FLOW_IDENTITY, state: await digest(state),
          verifier: '', previous: null, expires };
        flow.verifier = await seal(key, JSON.stringify({ verifier, loginNonce, receipt }), flowContext(flow));
        if (!await store.start(flow, now())) throw new AuthError(503);
        return json({ next: google.authorize(state, await digest(verifier), loginNonce) }, 200, [cookie(FLOW, flowCookie, FLOW_SECONDS), ...(active ? [cookie(SESSION, '', 0)] : [])]);
      }
      if (callback) {
        if (active) throw new AuthError(409);
        const flow = await store.consumeFlow(callback.id, FLOW_IDENTITY, await digest(callback.state), null, now());
        if (!flow) throw new AuthError(403);
        const { verifier, loginNonce, receipt } = JSON.parse(await unseal(key, flow.verifier, flowContext(flow)));
        const exchangeAt = performance.now();
        const grant = await google.exchangeCode(callback.code, verifier);
        const oidcAt = performance.now();
        const identity = await verifyGoogle(grant.idToken, loginNonce, grant.token);
        const driveAt = performance.now();
        const drive = await driveIdentity(grant.token, fetcher);
        const driveDone = performance.now();
        const driveCheckedAt = now();
        if (drive.email !== identity.email || flow.expires <= now()) throw new AuthError(403);
        const activation = receipt ? await verifyOrder(receipt, env.GT2_ORDER_KEY, now()) : undefined;
        if (activation) {
          if (activation.purpose !== 'activate' || !identity.authoritativeEmail || activation.email !== identity.email ||
              (activation.source === 'complimentary' && activation.email !== complimentaryEmail)) {
            throw new AuthError(403);
          }
          // Bind before issuing a session. A later retry can recover using the same verified sub.
          const bound = activation.source === 'complimentary'
            ? await licenses.bindComplimentary(activation, identity.id, now())
            : await licenses.bind(activation.order, identity.id);
          if (!bound) throw new AuthError(403);
        }
        if (!await licenses.active(identity.id, now())) throw new AuthError(403);
        const expires = now() + SESSION_SECONDS * 1000;
        const freshCookie = await issueCustomerCookie(env.GT2_AUTH_KEY, origin, SESSION, expires);
        const next: Session = { id: await digest(freshCookie), identity: identity.id, owner: await hostedOwner(drive.owner),
          csrf: nonce(), sealed: '', expires };
        const credential: Credential = { token: grant.token, refresh: grant.refresh!, expiresAt: grant.expiresAt,
          drive: { ...drive, checkedAt: driveCheckedAt } };
        next.sealed = await seal(key, JSON.stringify(credential), sessionContext(next));
        if (!await store.rotate(next, null, now())) throw new AuthError(503);
        const response = new Response(null, { status: 303, headers: { ...headers, Location: '/' } });
        const timing = `gt2-token;dur=${Math.round(oidcAt - exchangeAt)}, ` +
          `gt2-oidc;dur=${Math.round(driveAt - oidcAt)}, gt2-drive;dur=${Math.round(driveDone - driveAt)}`;
        response.headers.set('Server-Timing', timing);
        logOnboardingTiming(env, now(), timing);
        response.headers.append('Set-Cookie', cookie(FLOW, '', 0));
        response.headers.append('Set-Cookie', cookie(SESSION, freshCookie, SESSION_SECONDS));
        return response;
      }

      if (!active || !target) throw new AuthError(401);
      if (!await licenses.authorize(active.id, active.identity, now())) throw new AuthError(401);
      await admit(env.GT2_ADMISSION, 'proxy', active.identity);
      const body = request.method === 'POST' ? await readCustomerBody(request, target.operation === 'create' ? 4096 : 2_000_000) : undefined;
      const payload = body === undefined ? undefined : parseBody(body);
      const creation = target.operation === 'create' ? createContract(payload, active.owner) : undefined;
      const listing = target.operation === 'list' ? listContract(target.params.get('q'), active.owner) : undefined;
      const filteredSheetId = target.operation === 'filter' ? gridFilters(payload) : undefined;
      if (target.operation === 'batch') sheetBatch(payload);
      let ciphertext = active.sealed;
      let credential: Credential = JSON.parse(await unseal(key, ciphertext, sessionContext(active)));
      if (credential.expiresAt <= now()) {
        const lock = nonce();
        const session = await store.lock(active.id, active.identity, lock, now());
        if (!session) {
          if (await store.discardStaleLock(active.id, active.identity, now())) throw new AuthError(401);
          const response = json({ error: 'Sesi sedang diperbarui.' }, 409);
          response.headers.set('X-GT2-Refresh-Pending', '1');
          return response;
        }
        try {
          // Another request may have refreshed before this request obtained the lock.
          credential = JSON.parse(await unseal(key, session.sealed, sessionContext(session)));
          if (credential.expiresAt <= now()) {
            const grant = await google.refresh(credential.refresh);
            credential = { token: grant.token, refresh: grant.refresh ?? credential.refresh, expiresAt: grant.expiresAt };
          }
          ciphertext = await seal(key, JSON.stringify(credential), sessionContext(session));
          if (!await licenses.active(active.identity, now()) || !await store.publishRefresh(session, lock, ciphertext, now())) throw new AuthError(401);
        } catch {
          await store.discardLocked(active.id, active.identity, lock);
          throw new AuthError(401);
        }
      }
      if (target.operation === 'about' && credential.drive &&
          credential.drive.checkedAt <= now() && now() - credential.drive.checkedAt < onboardingIdentityFreshMs) {
        // The OAuth callback already checked this Drive account with this access token.
        if (!await licenses.authorize(active.id, active.identity, now())) throw new AuthError(401);
        const cached = json({ user: { permissionId: credential.drive.owner, emailAddress: credential.drive.email } });
        cached.headers.set('Server-Timing', 'gt2-drive-reuse;dur=0');
        logOnboardingTiming(env, now(), 'gt2-drive-reuse;dur=0');
        return cached;
      }
      const proof: Send = call => jsonResponse(fetcher, call.url, {
        headers: { Authorization: 'Bearer ' + credential.token }, cache: 'no-store',
      }, call.channel === 'reads' && new URL(call.url).searchParams.get('ranges') === volumeSeedRange ? LIMIT.routineBytes : undefined);
      async function verifyGrid(id: string, expected?: number) {
        const grid = await proof(topology(id, gridTopology));
        try {
          const actual = seedSheet(id, grid);
          if (expected !== undefined && actual !== expected) throw new AuthError(403);
        } catch { throw new AuthError(403); }
      }
      const workbooks = workbookAccess(proof, active.owner);
      try {
        if (creation) {
          const purpose = await workbooks.allowCreate(creation.role, creation.properties);
          if (!await licenses.reserveWorkbook(active.identity, purpose, active.id, now())) {
            return json({ error: 'Pembuatan workbook sudah pernah diminta.' }, 409);
          }
        }
        if (listing && listing.kind !== 'root') await workbooks.root(listing.root);
        if (target.id) {
          const verified = await workbooks.authorize(target.id);
          if (target.operation === 'file' || target.operation === 'permissions') {
            if (!await licenses.authorize(active.id, active.identity, now())) throw new AuthError(401);
            return json(target.operation === 'file' ? verified.file : verified.permissions);
          }
          if (verified.pending && verified.role.kind === 'control') throw new AuthError(403);
          if (target.operation === 'batch') {
            const sheetId = sheetBatch(payload, verified.role.kind, verified.pending);
            if (verified.role.kind === 'control') {
              await workbooks.allowHandoff(target.id, verified.role.root, payload.requests[0].createDeveloperMetadata.developerMetadata);
            } else {
              const named = payload.requests[0]?.addNamedRange?.namedRange;
              if (named) await workbooks.allowBootstrap(target.id, named);
              await verifyGrid(target.id, sheetId);
            }
          } else {
            sheetsRead(verified.role.kind, target);
            if (filteredSheetId !== undefined || target.params.has('ranges')) await verifyGrid(target.id, filteredSheetId);
          }
        }
      } catch (error) {
        if (error instanceof AuthError && error.status === 401) await store.discardRejected(active, ciphertext);
        throw error;
      }
      if (!await licenses.authorize(active.id, active.identity, now())) throw new AuthError(401);
      // Forward the validated representation so JSON parser differences cannot revive duplicate fields.
      const upstreamAt = performance.now();
      const result = await fetcher(target.target, { method: request.method,
        body: body === undefined ? undefined : JSON.stringify(payload), redirect: 'error', cache: 'no-store',
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
        headers: { Authorization: 'Bearer ' + credential.token, ...(body !== undefined && { 'Content-Type': 'application/json' }) } });
      if (!result.ok) {
        void result.body?.cancel().catch(() => undefined);
        if (result.status === 401) await store.discardRejected(active, ciphertext);
        const response = json({ error: 'Google menolak permintaan GT2.' }, result.status);
        const retry = result.headers.get('Retry-After');
        if (retry && /^\d{1,5}$/.test(retry)) response.headers.set('Retry-After', retry);
        return response;
      }
      // Forward the bounded-by-client JSON stream without upstream headers or error bodies.
      const timing = target.operation === 'about' ? `gt2-drive;dur=${Math.round(performance.now() - upstreamAt)}` : undefined;
      if (timing) logOnboardingTiming(env, now(), timing);
      return new Response(result.body, { headers: { ...headers, 'Content-Type': 'application/json',
        ...(timing && { 'Server-Timing': timing }) } });
    } catch (error) {
      const status = error instanceof AuthError ? error.status : 503;
      if (url.origin === origin && url.pathname === '/auth/callback' && request.method === 'GET') {
        return new Response(null, { status: 303, headers: { ...headers,
          Location: status === 403 ? '/?auth=license' : '/?auth=retry',
        } });
      }
      if (status === 429) {
        const response = json({ error: 'Batas permintaan GT2 tercapai.' }, status);
        response.headers.set('Retry-After', '60');
        return response;
      }
      return json({ error: 'Sesi atau lisensi GT2 tidak tersedia.' }, status);
    }
  };
}

export default {
  fetch(request: Request, env: Env) { return runtime(request, env); },
};
const runtime = customerAuth(
  typeof __GT2_CUSTOMER_ORIGIN__ === 'string' ? __GT2_CUSTOMER_ORIGIN__ : '',
  typeof __GT2_SESSION_GOOGLE_CLIENT_ID__ === 'string' ? __GT2_SESSION_GOOGLE_CLIENT_ID__ : '',
);
