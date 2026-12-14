import type { GoogleSession } from '../src/google/oauth';
import { GOOGLE_PROXY, GOOGLE_TARGET_HEADER } from '../engineering/hosted-auth/google-transport';

declare const __GT2_COMMERCIAL_HOSTED_SESSION__: boolean;
export const commercial = typeof __GT2_COMMERCIAL_HOSTED_SESSION__ === 'boolean' && __GT2_COMMERCIAL_HOSTED_SESSION__;

type State = { authenticated: false; csrf?: string } | { authenticated: true; csrf: string; owner?: unknown; expiresAt?: unknown };
export type PersistentToken = GoogleSession & { owner: string; transport?: typeof fetch };
const nonce = /^[A-Za-z0-9_-]{43}$/;

function request(path: string, signal: AbortSignal, method = 'GET', csrf?: string, body?: string) {
  return fetch('/auth/' + path, { method, signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    body, headers: { ...(csrf && { 'X-GT2-CSRF': csrf }), ...(body && { 'Content-Type': 'application/json' }) } });
}

async function state(signal: AbortSignal): Promise<State> {
  const response = await request('state', signal);
  if (!response.ok) throw new Error('Sesi privat belum bisa diperiksa.');
  const info = await response.json() as Partial<{ authenticated: boolean; csrf: string; owner: unknown; expiresAt: unknown }>;
  if (info.authenticated === false) return { authenticated: false, csrf: typeof info.csrf === 'string' && nonce.test(info.csrf) ? info.csrf : undefined };
  if (info.authenticated !== true || typeof info.csrf !== 'string' || !nonce.test(info.csrf)) {
    throw new Error('Status sesi privat tidak sah.');
  }
  return { authenticated: true, csrf: info.csrf, owner: info.owner, expiresAt: info.expiresAt };
}

export async function restorePersistentAuth(signal: AbortSignal): Promise<PersistentToken | undefined> {
  const info = await state(signal);
  if (!info.authenticated) return undefined;
  if (commercial) {
    const { csrf, owner, expiresAt } = info;
    if (typeof owner !== 'string' || !/^[a-f0-9]{64}$/.test(owner) ||
        typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return undefined;
    const transport: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      const send = () => fetch(GOOGLE_PROXY, {
        ...init, credentials: 'same-origin',
        headers: { 'X-GT2-CSRF': csrf, [GOOGLE_TARGET_HEADER]: encodeURIComponent(url.pathname + url.search),
          ...(init?.body && { 'Content-Type': 'application/json' }) },
      });
      for (let attempt = 0; ; attempt++) {
        const response = await send();
        if (response.status !== 409 || response.headers.get('X-GT2-Refresh-Pending') !== '1' || attempt === 8) return response;
        // This response is emitted before any Google request, including for writes.
        void response.body?.cancel().catch(() => undefined);
        await new Promise<void>(resolve => window.setTimeout(resolve, 1000));
        init?.signal?.throwIfAborted();
      }
    };
    // ProofHttp keeps its pacing and deadline with a marker. Only the Worker has Google credentials.
    return { token: 'gt2-cookie-session', owner, expiresAt, transport };
  }
  let response = await request('refresh', signal, 'POST', info.csrf);
  if (response.status === 409) {
    await new Promise<void>(resolve => window.setTimeout(resolve, 1000));
    signal.throwIfAborted();
    response = await request('refresh', signal, 'POST', info.csrf);
  }
  if (response.status === 401) return undefined;
  if (!response.ok) throw new Error('Sesi sedang diverifikasi. Coba hubungkan kembali.');
  const grant = await response.json() as Partial<PersistentToken>;
  if (typeof grant.token !== 'string' || !/^[!-~]{1,4096}$/.test(grant.token) ||
      typeof grant.expiresAt !== 'number' || !Number.isSafeInteger(grant.expiresAt) || grant.expiresAt <= Date.now() ||
      typeof grant.owner !== 'string' || !/^[a-f0-9]{64}$/.test(grant.owner)) {
    throw new Error('Token sesi privat tidak sah.');
  }
  return { token: grant.token, expiresAt: grant.expiresAt, owner: grant.owner };
}

export async function beginPersistentAuth(signal: AbortSignal, receipt = '') {
  const info = await state(signal);
  const response = await request('start', signal, 'POST', info.csrf, commercial ? JSON.stringify({ receipt }) : undefined);
  if (!response.ok) throw new Error(commercial && response.status === 403
    ? 'Kode aktivasi tidak sah atau sudah kedaluwarsa.' : 'Izin Google belum bisa dimulai.');
  const { next } = await response.json() as { next?: unknown };
  if (typeof next !== 'string') throw new Error('Rute login tidak sah.');
  const target = new URL(next);
  if (target.origin !== 'https://accounts.google.com' || target.pathname !== '/o/oauth2/v2/auth' ||
      target.searchParams.get('redirect_uri') !== location.origin + '/auth/callback') {
    throw new Error('Rute login tidak sah.');
  }
  signal.throwIfAborted();
  location.assign(target.href);
}

export async function closePersistentAuth(signal: AbortSignal) {
  const info = await state(signal);
  if ((commercial || info.authenticated) && !(await request('logout', signal, 'POST', info.csrf)).ok) {
    throw new Error('Sesi server belum tertutup. Coba tutup sesi lagi.');
  }
}
