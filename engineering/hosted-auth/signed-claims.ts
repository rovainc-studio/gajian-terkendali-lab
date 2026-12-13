import { AuthError, encoder, fromBase64url, jsonResponse } from './security';

type SignedKey = JsonWebKey & { kid?: string };
const parse = (value: string) => JSON.parse(new TextDecoder().decode(fromBase64url(value)));

export function signedClaims(jwks: string, fetcher: typeof fetch, now: () => number) {
  let cached: { expires: number; keys: SignedKey[] } | undefined;

  async function keys() {
    if (cached && cached.expires > now()) return cached.keys;
    const response = await jsonResponse(fetcher, jwks) as { keys?: unknown };
    if (!Array.isArray(response?.keys) || response.keys.length === 0 || response.keys.length > 32) throw new AuthError(503);
    cached = { expires: now() + 60_000, keys: response.keys as SignedKey[] };
    return cached.keys;
  }

  return async (assertion: unknown) => {
    if (typeof assertion !== 'string' || !assertion || assertion.length > 8192) throw new AuthError(401);
    const [head, payload, signature, extra] = assertion.split('.');
    if (!head || !payload || !signature || extra !== undefined) throw new AuthError(401);
    try {
      const header = parse(head);
      if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !/^[\w-]{1,128}$/.test(header.kid)) {
        throw new AuthError(401);
      }
      const candidates = (await keys()).filter(jwk => jwk?.kid === header.kid && jwk.kty === 'RSA' &&
        (jwk.alg === undefined || jwk.alg === 'RS256') && (jwk.use === undefined || jwk.use === 'sig'));
      if (candidates.length !== 1) throw new AuthError(401);
      const key = await crypto.subtle.importKey('jwk', candidates[0], { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false, ['verify']);
      const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromBase64url(signature), encoder.encode(head + '.' + payload));
      if (!valid) throw new AuthError(401);
      return parse(payload);
    } catch (error) {
      if (error instanceof AuthError) throw error;
      throw new AuthError(401);
    }
  };
}
