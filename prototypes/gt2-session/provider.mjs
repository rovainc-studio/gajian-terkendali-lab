import { SessionFailure, challengeFor, nonce, scope } from './session.mjs';

export const fixtureOwner = 'fixture-owner-a';
export const otherOwner = 'fixture-owner-b';

export function createFixtureProvider(now = Date.now) {
  const codes = new Map();
  const grants = new Map();
  return {
    approve({ state, challenge, owner }) {
      for (const [key, entry] of codes) if (entry.expiresAt <= now()) codes.delete(key);
      if (codes.size >= 128) throw new SessionFailure(429);
      if (owner !== fixtureOwner && owner !== otherOwner) throw new SessionFailure(403);
      const code = nonce();
      codes.set(challengeFor(code), { state, challenge, owner, expiresAt: now() + 60000 });
      return code;
    },

    async exchange({ code, state, verifier }) {
      const id = challengeFor(code);
      const entry = codes.get(id);
      codes.delete(id);
      if (!entry || entry.expiresAt <= now() || entry.state !== state || entry.challenge !== challengeFor(verifier)) {
        throw new SessionFailure(403);
      }
      for (const [key, grant] of grants) if (grant.expiresAt <= now()) grants.delete(key);
      if (grants.size >= 128) throw new SessionFailure(429);
      const refreshToken = nonce();
      grants.set(challengeFor(refreshToken), { owner: entry.owner, expiresAt: now() + 30 * 60000 });
      return { owner: entry.owner, scope, refreshToken };
    },

    async refresh(token) {
      const grant = grants.get(challengeFor(token));
      if (!grant || grant.expiresAt <= now()) throw new SessionFailure(401);
      return { owner: grant.owner, scope, accessToken: nonce(), expiresAt: now() + 60000 };
    },

    async revoke(token) {
      grants.delete(challengeFor(token));
    },
  };
}
