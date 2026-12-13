import { AuthError, ISSUER } from './security';
import { signedClaims } from './signed-claims';

export type AccessIdentity = Readonly<{ subject: string; email: string }>;

export function accessVerifier(fetcher: typeof fetch = fetch, now = Date.now) {
  const verify = signedClaims(ISSUER + '/cdn-cgi/access/certs', fetcher, now);
  return async (assertion: string | null, audience: string): Promise<AccessIdentity | { service: true }> => {
    const claims = await verify(assertion);
    const seconds = Math.floor(now() / 1000);
    const aud = Array.isArray(claims?.aud) ? claims.aud : [claims?.aud];
    if (claims?.iss !== ISSUER || !aud.includes(audience) ||
        !Number.isSafeInteger(claims.exp) || claims.exp <= seconds ||
        (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > seconds))) {
      throw new AuthError(401);
    }
    if (typeof claims.common_name === 'string' && /^[\w.-]{1,256}$/.test(claims.common_name) && !claims.email) {
      return { service: true };
    }
    if (typeof claims.sub !== 'string' || !/^[\w-]{1,128}$/.test(claims.sub) ||
        typeof claims.email !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(claims.email) || claims.email.length > 254) {
      throw new AuthError(401);
    }
    return { subject: claims.sub, email: claims.email.toLowerCase() };
  };
}
