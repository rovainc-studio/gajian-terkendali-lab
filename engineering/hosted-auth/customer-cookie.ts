import { AuthError, base64url, encoder, fromBase64url, nonce, noncePattern, readCookie } from './security';

const signedPattern = /^v1\.[A-Za-z0-9_-]{43}\.[1-9]\d{0,15}\.[A-Za-z0-9_-]{43}$/;
const context = (origin: string, name: string, payload: string, state: string) =>
  encoder.encode(JSON.stringify(['gt2-customer-admission-cookie-v1', origin, name, payload, state]));

async function signingKey(secret: string, usage: KeyUsage) {
  if (!noncePattern.test(secret)) throw new AuthError(503);
  return crypto.subtle.importKey('raw', fromBase64url(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

export async function issueCustomerCookie(secret: string, origin: string, name: string, expires: number, state = '') {
  const payload = 'v1.' + nonce() + '.' + expires;
  const key = await signingKey(secret, 'sign');
  const tag = await crypto.subtle.sign('HMAC', key, context(origin, name, payload, state));
  return payload + '.' + base64url(new Uint8Array(tag));
}

export async function customerCookie(request: Request, name: string, secret: string, origin: string, now: number, state = '') {
  const value = readCookie(request, name, /[\s\S]+/);
  if (!value) return undefined;
  if (noncePattern.test(value)) return { value, legacy: true };
  if (!signedPattern.test(value)) throw new AuthError(403);
  const [version, id, expires, tag] = value.split('.');
  if (!Number.isSafeInteger(Number(expires))) throw new AuthError(403);
  const bytes = fromBase64url(tag);
  const key = await signingKey(secret, 'verify');
  if (base64url(bytes) !== tag || !await crypto.subtle.verify('HMAC', key, bytes,
    context(origin, name, [version, id, expires].join('.'), state))) throw new AuthError(403);
  return Number(expires) > now ? { value, legacy: false } : undefined;
}
