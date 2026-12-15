import { AuthError, ORIGIN, SCOPE, jsonResponse } from './security';

const OIDC_SCOPES = new Set([SCOPE, 'openid', 'email', 'https://www.googleapis.com/auth/userinfo.email']);
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
type Grant = { token: string; expiresAt: number; refresh?: string };

export function googleOAuth(clientId: string, clientSecret: string, fetcher: typeof fetch = fetch, now = Date.now, origin = ORIGIN, oidc = false) {
  const callback = origin + '/auth/callback';
  async function token(fields: Record<string, string>, requireRefresh: boolean): Promise<Grant & { idToken: unknown }> {
    const response = await jsonResponse(fetcher, TOKEN_URL, { method: 'POST',
      body: new URLSearchParams({ ...fields, client_id: clientId, client_secret: clientSecret }) }) as {
      access_token?: unknown; token_type?: unknown; expires_in?: unknown; scope?: unknown; refresh_token?: unknown; id_token?: unknown;
    };
    const refresh = response?.refresh_token;
    const scopes = typeof response?.scope === 'string' ? response.scope.split(' ') : [];
    const validScope = oidc
      ? scopes.includes(SCOPE) && scopes.every(scope => OIDC_SCOPES.has(scope))
      : response?.scope === SCOPE;
    if (typeof response?.access_token !== 'string' || !/^[!-~]{1,4096}$/.test(response.access_token) ||
        typeof response.token_type !== 'string' || response.token_type.toLowerCase() !== 'bearer' ||
        typeof response.expires_in !== 'number' || !Number.isSafeInteger(response.expires_in) || response.expires_in < 30 ||
        (requireRefresh ? !validScope : response.scope !== undefined && !validScope) ||
        ((requireRefresh || refresh !== undefined) && (typeof refresh !== 'string' || !/^[!-~]{1,4096}$/.test(refresh)))) {
      throw new AuthError(401);
    }
    return {
      token: response.access_token,
      expiresAt: now() + (Math.min(response.expires_in, 3600) - 15) * 1000,
      refresh: typeof refresh === 'string' ? refresh : undefined,
      idToken: response.id_token,
    };
  }

  function exchangeCode(code: string, verifier: string) {
    return token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: callback }, true);
  }

  return {
    authorize(state: string, challenge: string, loginNonce?: string) {
      const destination = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      destination.search = new URLSearchParams({
        client_id: clientId, redirect_uri: callback, response_type: 'code', scope: oidc ? 'openid email ' + SCOPE : SCOPE,
        ...(loginNonce ? { nonce: loginNonce } : {}),
        access_type: 'offline', prompt: 'consent select_account', state, code_challenge: challenge, code_challenge_method: 'S256',
      }).toString();
      return destination.href;
    },
    exchangeCode,
    async exchange(code: string, verifier: string) {
      const grant = await exchangeCode(code, verifier);
      return { ...await driveIdentity(grant.token, fetcher), refresh: grant.refresh! };
    },
    refresh(refresh: string) {
      return token({ grant_type: 'refresh_token', refresh_token: refresh }, false);
    },
  };
}

export async function driveIdentity(token: string, fetcher: typeof fetch) {
  const about = await jsonResponse(fetcher, 'https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)',
    { headers: { Authorization: 'Bearer ' + token } }) as { user?: { permissionId?: unknown; emailAddress?: unknown } };
  if (typeof about?.user?.permissionId !== 'string' || !about.user.permissionId || about.user.permissionId.length > 256 ||
      typeof about.user.emailAddress !== 'string') throw new AuthError(403);
  return { email: about.user.emailAddress.toLowerCase(), owner: about.user.permissionId };
}
