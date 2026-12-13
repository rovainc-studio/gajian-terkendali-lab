import { AuthError, base64url, digest, encoder, equalNonce } from './security';
import { signedClaims } from './signed-claims';

export const emailPattern = /^[^\s@]+@[^\s@]+$/;

export function customerIdentity(clientId: string, fetcher: typeof fetch, now: () => number) {
  const verify = signedClaims('https://www.googleapis.com/oauth2/v3/certs', fetcher, now);
  return async (idToken: unknown, expectedNonce: string, accessToken: string) => {
    const claims = await verify(idToken);
    const seconds = Math.floor(now() / 1000);
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(claims?.iss) ||
        claims.aud !== clientId || (claims.azp !== undefined && claims.azp !== clientId) ||
        !Number.isSafeInteger(claims.exp) || claims.exp <= seconds ||
        !Number.isSafeInteger(claims.iat) || claims.iat > seconds + 60 || claims.iat < seconds - 600 ||
        (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > seconds)) ||
        typeof claims.nonce !== 'string' || !equalNonce(expectedNonce, claims.nonce) ||
        typeof claims.sub !== 'string' || !/^[\w-]{1,255}$/.test(claims.sub) ||
        claims.email_verified !== true || typeof claims.email !== 'string' ||
        claims.email.length > 254 || !emailPattern.test(claims.email)) throw new AuthError(401);
    if (claims.at_hash !== undefined) {
      const hash = await crypto.subtle.digest('SHA-256', encoder.encode(accessToken));
      if (claims.at_hash !== base64url(new Uint8Array(hash, 0, 16))) throw new AuthError(401);
    }
    const email = claims.email.toLowerCase();
    // Google is authoritative for Gmail and verified Workspace addresses.
    const authoritativeEmail = email.endsWith('@gmail.com') || (typeof claims.hd === 'string' && claims.hd.length > 0);
    return { id: await digest('gt2-google-oidc:' + claims.sub), email, authoritativeEmail };
  };
}
