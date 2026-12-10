import type { GoogleSession } from '../src/google/oauth';

type State = { authenticated: false } | { authenticated: true; csrf: string };
export type PersistentToken = GoogleSession & { owner: string };
const nonce = /^[A-Za-z0-9_-]{43}$/;

function request(path: string, signal: AbortSignal, method = 'GET', csrf?: string) {
  return fetch('/auth/' + path, { method, signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    headers: csrf ? { 'X-GT2-CSRF': csrf } : undefined });
}

async function state(signal: AbortSignal): Promise<State> {
  const response = await request('state', signal);
  if (!response.ok) throw new Error('Sesi privat belum bisa diperiksa.');
  const info = await response.json() as Partial<{ authenticated: boolean; csrf: string }>;
  if (info.authenticated === false) return { authenticated: false };
  if (info.authenticated !== true || typeof info.csrf !== 'string' || !nonce.test(info.csrf)) {
    throw new Error('Status sesi privat tidak sah.');
  }
  return { authenticated: true, csrf: info.csrf };
}

export async function restorePersistentAuth(signal: AbortSignal): Promise<PersistentToken | undefined> {
  const info = await state(signal);
  if (!info.authenticated) return undefined;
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

export async function beginPersistentAuth(signal: AbortSignal) {
  const info = await state(signal);
  const response = await request('start', signal, 'POST', info.authenticated ? info.csrf : undefined);
  if (!response.ok) throw new Error('Izin Google belum bisa dimulai.');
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
  if (info.authenticated && !(await request('logout', signal, 'POST', info.csrf)).ok) {
    throw new Error('Sesi server belum tertutup. Coba tutup sesi lagi.');
  }
}
