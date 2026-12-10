import { AuthError, ORIGIN, SCOPE, jsonResponse } from './security';

const CALLBACK = ORIGIN + '/auth/callback';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
type Grant = { token: string; expiresAt: number; refresh?: string };

export function googleOAuth(clientId: string, clientSecret: string, fetcher: typeof fetch = fetch, now = Date.now) {
  async function token(fields: Record<string, string>, requireRefresh: boolean): Promise<Grant> {
    const response = await jsonResponse(fetcher, TOKEN_URL, { method: 'POST',
      body: new URLSearchParams({ ...fields, client_id: clientId, client_secret: clientSecret }) }) as {
      access_token?: unknown; token_type?: unknown; expires_in?: unknown; scope?: unknown; refresh_token?: unknown;
    };
    const refresh = response?.refresh_token;
    if (typeof response?.access_token !== 'string' || !/^[!-~]{1,4096}$/.test(response.access_token) ||
        typeof response.token_type !== 'string' || response.token_type.toLowerCase() !== 'bearer' ||
        typeof response.expires_in !== 'number' || !Number.isSafeInteger(response.expires_in) || response.expires_in < 30 ||
        (requireRefresh ? response.scope !== SCOPE : response.scope !== undefined && response.scope !== SCOPE) ||
        ((requireRefresh || refresh !== undefined) && (typeof refresh !== 'string' || !/^[!-~]{1,4096}$/.test(refresh)))) {
      throw new AuthError(401);
    }
    return {
      token: response.access_token,
      expiresAt: now() + (Math.min(response.expires_in, 3600) - 15) * 1000,
      refresh: typeof refresh === 'string' ? refresh : undefined,
    };
  }

  return {
    authorize(state: string, challenge: string) {
      const destination = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      destination.search = new URLSearchParams({
        client_id: clientId, redirect_uri: CALLBACK, response_type: 'code', scope: SCOPE,
        access_type: 'offline', prompt: 'consent select_account', state, code_challenge: challenge, code_challenge_method: 'S256',
      }).toString();
      return destination.href;
    },
    async exchange(code: string, verifier: string) {
      const grant = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: CALLBACK }, true);
      const about = await jsonResponse(fetcher, 'https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)',
        { headers: { Authorization: 'Bearer ' + grant.token } }) as { user?: { permissionId?: unknown; emailAddress?: unknown } };
      if (typeof about?.user?.permissionId !== 'string' || !about.user.permissionId || about.user.permissionId.length > 256 ||
          typeof about.user.emailAddress !== 'string') throw new AuthError(403);
      return { refresh: grant.refresh!, email: about.user.emailAddress.toLowerCase(), owner: about.user.permissionId };
    },
    refresh(refresh: string) {
      return token({ grant_type: 'refresh_token', refresh_token: refresh }, false);
    },
  };
}
