import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const scope = 'https://www.googleapis.com/auth/drive.file';
export const flowSeconds = 5 * 60;
export const sessionSeconds = 30 * 60;
export const nonce = () => randomBytes(32).toString('base64url');
export const challengeFor = value => createHash('sha256').update(value).digest('base64url');
const isNonce = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

export class SessionFailure extends Error {
  constructor(status) {
    super('Sesi fixture ditolak.');
    this.status = status;
  }
}

function sameNonce(left, right) {
  return isNonce(left) && isNonce(right) && timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

export function createSessions({ provider, accessOwner, now = Date.now, records = new Map(), key = randomBytes(32) }) {
  const flows = new Map();
  const authenticatedData = (id, session) =>
    Buffer.from(JSON.stringify(['gt2-fixture-session-v1', id, session.owner, session.expiresAt]));

  function seal(refreshToken, id, session) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(authenticatedData(id, session));
    const ciphertext = Buffer.concat([cipher.update(refreshToken, 'utf8'), cipher.final()]);
    return { version: 1, iv, tag: cipher.getAuthTag(), ciphertext };
  }

  function unseal(id, session) {
    const { version, iv, tag, ciphertext } = session.encrypted;
    if (version !== 1) throw new SessionFailure(401);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(authenticatedData(id, session));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  function discardExpired(store) {
    for (const [id, value] of store) if (value.expiresAt <= now()) store.delete(id);
  }

  async function revoke(token) {
    try {
      await provider.revoke(token);
    } catch {
      // Local removal takes effect even if the fixture rejects revocation.
    }
  }

  function current(cookie) {
    if (!isNonce(cookie)) return;
    const id = challengeFor(cookie);
    const record = records.get(id);
    if (!record) return;
    if (record.expiresAt <= now() || record.owner !== accessOwner) {
      records.delete(id);
      return;
    }
    return { id, record };
  }

  function authorized(cookie, csrf) {
    const value = current(cookie);
    if (!value) throw new SessionFailure(401);
    if (!sameNonce(csrf, value.record.csrf)) throw new SessionFailure(403);
    return value;
  }

  return {
    start(previousCookie) {
      discardExpired(flows);
      if (flows.size >= 128) throw new SessionFailure(429);
      const flowCookie = nonce();
      const verifier = nonce();
      const state = nonce();
      flows.set(challengeFor(flowCookie), { verifier, state, previous: current(previousCookie)?.id,
        expiresAt: now() + flowSeconds * 1000 });
      return { flowCookie, state, challenge: challengeFor(verifier) };
    },

    async complete(flowCookie, state, code, previousCookie) {
      discardExpired(flows);
      const id = isNonce(flowCookie) ? challengeFor(flowCookie) : undefined;
      const flow = flows.get(id);
      if (!flow || !sameNonce(flow.state, state) || !isNonce(code) ||
          flow.previous !== current(previousCookie)?.id) throw new SessionFailure(403);
      flows.delete(id);
      const grant = await provider.exchange({ code, state, verifier: flow.verifier });
      if (grant.owner !== accessOwner || grant.scope !== scope || !isNonce(grant.refreshToken)) {
        if (isNonce(grant.refreshToken)) await revoke(grant.refreshToken);
        throw new SessionFailure(403);
      }
      if (flow.expiresAt <= now() || flow.previous !== current(previousCookie)?.id) {
        await revoke(grant.refreshToken);
        throw new SessionFailure(401);
      }
      discardExpired(records);
      const previous = current(previousCookie);
      if (records.size >= 128 && !previous) {
        await revoke(grant.refreshToken);
        throw new SessionFailure(429);
      }
      const cookie = nonce();
      const sessionId = challengeFor(cookie);
      const record = { owner: accessOwner, expiresAt: now() + sessionSeconds * 1000, csrf: nonce() };
      record.encrypted = seal(grant.refreshToken, sessionId, record);
      if (previous) {
        records.delete(previous.id);
        try {
          void revoke(unseal(previous.id, previous.record));
        } catch {
          // The old session was already removed.
        }
      }
      records.set(sessionId, record);
      return cookie;
    },

    state(cookie) {
      const session = current(cookie)?.record;
      return session ? { authenticated: true, csrf: session.csrf, expiresAt: session.expiresAt }
        : { authenticated: false };
    },

    async refresh(cookie, csrf) {
      const { id, record } = authorized(cookie, csrf);
      if (!record.refreshing) {
        record.refreshing = (async () => {
          const previous = unseal(id, record);
          const grant = await provider.refresh(previous);
          const next = grant.refreshToken ?? previous;
          if (current(cookie)?.record !== record || grant.owner !== record.owner || grant.scope !== scope ||
              !isNonce(next) || !isNonce(grant.accessToken) || !Number.isSafeInteger(grant.expiresAt) || grant.expiresAt <= now()) {
            if (isNonce(next)) await revoke(next);
            if (next !== previous) await revoke(previous);
            throw new SessionFailure(401);
          }
          if (next !== previous) record.encrypted = seal(next, id, record);
          return { accessToken: grant.accessToken, expiresAt: Math.min(record.expiresAt, grant.expiresAt) };
        })().catch(() => {
          records.delete(id);
          throw new SessionFailure(401);
        }).finally(() => { delete record.refreshing; });
      }
      return record.refreshing;
    },

    async logout(cookie, csrf, pendingFlow) {
      const { id, record } = authorized(cookie, csrf);
      records.delete(id);
      if (isNonce(pendingFlow)) flows.delete(challengeFor(pendingFlow));
      try {
        await revoke(unseal(id, record));
      } catch {
        // A corrupted envelope cannot keep a local session alive.
      }
    },
  };
}
