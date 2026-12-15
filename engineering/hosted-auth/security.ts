export const ORIGIN = 'https://gt2-connected-alpha.pages.dev';
export const ISSUER = 'https://gt2-native-alpha-pages.cloudflareaccess.com';
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const SESSION = '__Host-gt2-session';
export const FLOW = '__Host-gt2-flow';
export const SESSION_SECONDS = 1800;
export const FLOW_SECONDS = 300;

export class AuthError extends Error {
  constructor(readonly status: 400 | 401 | 403 | 409 | 429 | 503) { super('Sesi GT2 tidak tersedia.'); }
}

export const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
export const noncePattern = /^[A-Za-z0-9_-]{43}$/;
export const nonce = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

export function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function fromBase64url(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new AuthError(401);
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

export async function digest(value: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}

export async function hostedOwner(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode('gt2-hosted-alpha:' + value)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function equalNonce(expected: string, observed: string | null): boolean {
  if (!observed || !noncePattern.test(expected) || !noncePattern.test(observed)) return false;
  let difference = 0;
  for (let index = 0; index < 43; index++) difference |= expected.charCodeAt(index) ^ observed.charCodeAt(index);
  return difference === 0;
}

export function cookie(name: string, value: string, seconds: number): string {
  return name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + seconds;
}

export function readCookie(request: Request, name: string, pattern = noncePattern): string | undefined {
  const values = (request.headers.get('cookie') ?? '').split(';').map(part => part.trim())
    .filter(part => part.startsWith(name + '='));
  if (values.length > 1) throw new AuthError(403);
  const value = values[0]?.slice(name.length + 1);
  return value && pattern.test(value) ? value : undefined;
}

export async function encryptionKey(raw: string): Promise<CryptoKey> {
  if (!noncePattern.test(raw)) throw new AuthError(503);
  return crypto.subtle.importKey('raw', fromBase64url(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function seal(key: CryptoKey, value: string, context: readonly (number | string)[]): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv,
    additionalData: encoder.encode(JSON.stringify(context)) }, key, encoder.encode(value));
  return '1.' + base64url(iv) + '.' + base64url(new Uint8Array(encrypted));
}

export async function unseal(key: CryptoKey, raw: string, context: readonly (number | string)[]): Promise<string> {
  const [version, iv, encrypted, extra] = raw.split('.');
  if (version !== '1' || !iv || !encrypted || extra !== undefined || raw.length > 16384) throw new AuthError(401);
  try {
    return decoder.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64url(iv),
      additionalData: encoder.encode(JSON.stringify(context)) }, key, fromBase64url(encrypted)));
  } catch {
    throw new AuthError(401);
  }
}

/** Fixed endpoint callers opt in to bounded network requests without redirects. */
export async function jsonResponse(fetcher: typeof fetch, url: string, init?: RequestInit, maxBytes = 65_536): Promise<unknown> {
  const response = await fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new AuthError(response.status === 400 || response.status === 401 ? 401 : 503);
  }
  const reader = response.body.getReader();
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const parts: string[] = [];
  let length = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > maxBytes) throw new AuthError(503);
      parts.push(utf8.decode(chunk.value, { stream: true }));
    }
    return JSON.parse(parts.join('') + utf8.decode()) as unknown;
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
