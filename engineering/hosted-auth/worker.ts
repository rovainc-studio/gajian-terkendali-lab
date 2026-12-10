import { accessVerifier } from './access';
import { googleOAuth } from './google';
import { AuthError, FLOW, FLOW_SECONDS, ORIGIN, SESSION, SESSION_SECONDS,
  cookie, digest, encryptionKey, equalNonce, hostedOwner, nonce, noncePattern, readCookie, seal, unseal } from './security';
import { authStore } from './store';
import type { Flow, Session, SessionDatabase } from './store';

type Env = {
  GT2_AUTH_DB: SessionDatabase;
  GT2_AUTH_KEY: string;
  GT2_ACCESS_AUD: string;
  GT2_GOOGLE_CLIENT_SECRET: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
};
declare const __GT2_SESSION_GOOGLE_CLIENT_ID__: string;

const responseHeaders = {
  'Cache-Control': 'no-store, private',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
};
const sessionContext = (session: Session) => ['gt2-session-v1', session.id, session.identity, session.owner, session.expires] as const;
const flowContext = (flow: Flow) => ['gt2-flow-v1', flow.id, flow.identity, flow.state, flow.previous ?? '', flow.expires] as const;

function json(value: unknown, status = 200, cookies: readonly string[] = []) {
  const headers = new Headers({ ...responseHeaders, 'Content-Type': 'application/json; charset=utf-8' });
  for (const item of cookies) headers.append('Set-Cookie', item);
  return new Response(JSON.stringify(value), { status, headers });
}

function validateConfig(env: Env, clientId: string) {
  if (!env.GT2_AUTH_DB || !/^[A-Za-z0-9_-]{32,128}$/.test(env.GT2_ACCESS_AUD ?? '') ||
      !/^\d+-[a-z\d]+\.apps\.googleusercontent\.com$/.test(clientId) ||
      !/^[A-Za-z0-9_-]{8,256}$/.test(env.GT2_GOOGLE_CLIENT_SECRET ?? '')) throw new AuthError(503);
}

export function hostedAuth(clientId: string, fetcher: typeof fetch = fetch, now = Date.now) {
  const verifyAccess = accessVerifier(fetcher, now);

  return async (request: Request, env: Env): Promise<Response> => {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/auth/')) return env.ASSETS.fetch(request);
    try {
      if (url.origin !== ORIGIN || (request.method === 'POST' && request.headers.get('Origin') !== ORIGIN)) {
        throw new AuthError(403);
      }
      const route = request.method + ' ' + url.pathname;
      if (route !== 'GET /auth/callback' && url.search) throw new AuthError(400);
      if (!['GET /auth/health', 'POST /auth/start', 'GET /auth/callback', 'GET /auth/state', 'POST /auth/refresh', 'POST /auth/logout'].includes(route)) {
        return json({ error: 'Rute tidak tersedia.' }, 404);
      }
      validateConfig(env, clientId);
      const owner = await verifyAccess(request.headers.get('Cf-Access-Jwt-Assertion'), env.GT2_ACCESS_AUD);
      if ('service' in owner && route !== 'GET /auth/health') throw new AuthError(401);
      const store = authStore(env.GT2_AUTH_DB);
      if ('service' in owner) {
        await encryptionKey(env.GT2_AUTH_KEY);
        await store.checkSchema();
        return json({ ready: true });
      }
      if (route === 'GET /auth/health') throw new AuthError(403);
      const identity = await digest(owner.subject + '\n' + owner.email);
      const sessionCookie = readCookie(request, SESSION);
      const id = sessionCookie && await digest(sessionCookie);
      const active = id ? await store.session(id, identity, now()) : null;
      if (route === 'GET /auth/state') {
        return json(active ? { authenticated: true, csrf: active.csrf } : { authenticated: false });
      }
      if (route === 'POST /auth/logout') {
        if (!active || !equalNonce(active.csrf, request.headers.get('X-GT2-CSRF'))) throw new AuthError(403);
        if (!await store.logout(active.id, identity)) throw new AuthError(503);
        return json({ authenticated: false }, 200, [cookie(SESSION, '', 0), cookie(FLOW, '', 0)]);
      }
      const google = googleOAuth(clientId, env.GT2_GOOGLE_CLIENT_SECRET, fetcher, now);
      const encryption = await encryptionKey(env.GT2_AUTH_KEY);
      if (route === 'POST /auth/start') {
        if (active && !equalNonce(active.csrf, request.headers.get('X-GT2-CSRF'))) throw new AuthError(403);
        const flowCookie = nonce(), state = nonce(), verifier = nonce();
        const flow: Flow = { id: await digest(flowCookie), identity, state: await digest(state),
          verifier: '', previous: active?.id ?? null, expires: now() + FLOW_SECONDS * 1000 };
        flow.verifier = await seal(encryption, verifier, flowContext(flow));
        if (!await store.start(flow, now())) throw new AuthError(503);
        return json({ next: google.authorize(state, await digest(verifier)) }, 200, [cookie(FLOW, flowCookie, FLOW_SECONDS)]);
      }
      if (route === 'GET /auth/callback') {
        const state = url.searchParams.get('state');
        const code = url.searchParams.get('code');
        const flowCookie = readCookie(request, FLOW);
        if (url.searchParams.getAll('state').length !== 1 || url.searchParams.getAll('code').length !== 1 ||
            !flowCookie || !state || !noncePattern.test(state) || !code || !/^[!-~]{1,2048}$/.test(code)) {
          throw new AuthError(403);
        }
        const flow = await store.consumeFlow(await digest(flowCookie), identity, await digest(state), active?.id ?? null, now());
        if (!flow) throw new AuthError(403);
        const verifier = await unseal(encryption, flow.verifier, flowContext(flow));
        const grant = await google.exchange(code, verifier);
        if (grant.email !== owner.email || flow.expires <= now()) throw new AuthError(403);
        const freshCookie = nonce();
        const next: Session = { id: await digest(freshCookie), identity, owner: await hostedOwner(grant.owner),
          csrf: nonce(), sealed: '', expires: now() + SESSION_SECONDS * 1000 };
        next.sealed = await seal(encryption, grant.refresh, sessionContext(next));
        if (!await store.rotate(next, flow.previous, now())) throw new AuthError(401);
        const headers = new Headers({ ...responseHeaders, Location: '/' });
        headers.append('Set-Cookie', cookie(FLOW, '', 0));
        headers.append('Set-Cookie', cookie(SESSION, freshCookie, SESSION_SECONDS));
        return new Response(null, { status: 303, headers });
      }

      if (!active) throw new AuthError(401);
      if (!equalNonce(active.csrf, request.headers.get('X-GT2-CSRF'))) throw new AuthError(403);
      const lock = nonce();
      const session = await store.lock(active.id, identity, lock, now());
      if (!session) {
        if (await store.discardStaleLock(active.id, identity, now()) || !await store.session(active.id, identity, now())) {
          throw new AuthError(401);
        }
        throw new AuthError(409);
      }
      try {
        const refresh = await unseal(encryption, session.sealed, sessionContext(session));
        const grant = await google.refresh(refresh);
        const sealed = grant.refresh && grant.refresh !== refresh
          ? await seal(encryption, grant.refresh, sessionContext(session)) : session.sealed;
        if (!await store.publishRefresh(session, lock, sealed, now())) throw new AuthError(401);
        return json({ token: grant.token, expiresAt: Math.min(grant.expiresAt, session.expires), owner: session.owner });
      } catch {
        await store.discardLocked(session.id, identity, lock);
        throw new AuthError(401);
      }
    } catch (error) {
      const status = error instanceof AuthError ? error.status : 503;
      return json({ error: 'Sesi GT2 tidak tersedia.' }, status);
    }
  };
}

export default { fetch: (request: Request, env: Env) => runtime(request, env) };
const runtime = hostedAuth(typeof __GT2_SESSION_GOOGLE_CLIENT_ID__ === 'string' ? __GT2_SESSION_GOOGLE_CLIENT_ID__ : '');
