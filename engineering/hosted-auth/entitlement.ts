import { AuthError, digest, encoder, fromBase64url, noncePattern } from './security';
import { emailPattern } from './customer-identity';
import type { SessionDatabase } from './store';
import { activationSeconds, complimentaryApproval, complimentaryPrefix, complimentaryReceiptVersion,
  complimentaryReference, grantSeconds } from './complimentary-contract';

type Complimentary = { source: 'complimentary'; approval: string; issued: number; expires: number };
type Activation = { purpose: 'activate'; order: string; email: string } & ({ source: 'lynk' } | Complimentary);
type Withdrawal = { purpose: 'withdraw'; order: string } &
  ({ source: 'order'; status: 'refunded' | 'revoked' } | { source: 'complimentary'; status: 'revoked' });
type SignedOrder = Activation | Withdrawal;

export const lynkOrderPrefix = 'lynk.';
export const orderIdentity = (reference: string) => digest('gt2-order:' + reference);

// The upstream adapter attests to payment and product after verifying its order source.
export async function verifyOrder(receipt: string, secret: string, now: number): Promise<SignedOrder> {
  if (!noncePattern.test(secret)) throw new AuthError(503);
  if (receipt.length > 2048) throw new AuthError(400);
  const [version, payload, mac, extra] = receipt.split('.');
  const complimentary = version === complimentaryReceiptVersion;
  if ((version !== 'v1' && !complimentary) || !payload || !mac || extra !== undefined ||
      !noncePattern.test(mac)) throw new AuthError(403);
  try {
    const key = await crypto.subtle.importKey('raw', fromBase64url(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify('HMAC', key, fromBase64url(mac), encoder.encode(version + '.' + payload));
    if (!valid) throw new AuthError(403);
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromBase64url(payload)));
    const seconds = Math.floor(now / 1000);
    if (value?.product !== 'gt2' || typeof value.order !== 'string' || !/^[\w.-]{1,128}$/.test(value.order) ||
        !Number.isSafeInteger(value.exp) || value.exp <= seconds || value.exp > seconds + 86400) throw new AuthError(403);
    if (complimentary !== value.order.startsWith(complimentaryPrefix) ||
        complimentary !== (value.source === 'complimentary') ||
        (complimentary && !complimentaryReference.test(value.order))) throw new AuthError(403);
    const order = await orderIdentity(value.order);
    if (value.purpose === 'activate' && typeof value.email === 'string' &&
        value.email.length <= 254 && emailPattern.test(value.email)) {
      const activation = { purpose: 'activate' as const, order, email: value.email.toLowerCase() };
      if (complimentary && typeof value.approval === 'string' && complimentaryApproval.test(value.approval) &&
          Number.isSafeInteger(value.issued) && value.issued > 0 && value.issued <= seconds &&
          value.exp <= value.issued + activationSeconds && Number.isSafeInteger(value.grant_exp) &&
          value.grant_exp >= value.exp && value.grant_exp <= value.issued + grantSeconds) {
        return { ...activation, source: 'complimentary', approval: value.approval,
          issued: value.issued * 1000, expires: value.grant_exp * 1000 };
      }
      if (!complimentary && value.order.startsWith(lynkOrderPrefix)) return { ...activation, source: 'lynk' };
    }
    if (value.purpose === 'withdraw' && (value.status === 'refunded' || value.status === 'revoked')) {
      if (!complimentary) return { purpose: 'withdraw', source: 'order', order, status: value.status };
      if (value.status === 'revoked') return { purpose: 'withdraw', source: 'complimentary', order, status: 'revoked' };
    }
  } catch {
    throw new AuthError(403);
  }
  throw new AuthError(403);
}

export function entitlements(binding: SessionDatabase, complimentaryOwner?: string) {
  const db = binding.withSession('first-primary');
  const access = (identity: string, now: number) => {
    const paid = "EXISTS (SELECT 1 FROM gt2_orders WHERE identity = ? AND status = 'paid')";
    return complimentaryOwner ? {
      sql: `(${paid} OR EXISTS (SELECT 1 FROM gt2_complimentary_grants
        WHERE identity = ? AND owner = ? AND expires > ? AND revoked_at IS NULL))`,
      args: [identity, identity, complimentaryOwner, now],
    } : { sql: paid, args: [identity] };
  };
  return {
    active(identity: string, now: number) {
      const grant = access(identity, now);
      return db.prepare(`SELECT 1 WHERE ${grant.sql}`).bind(...grant.args).first();
    },
    authorize(sessionId: string, identity: string, now: number) {
      const grant = access(identity, now);
      return db.prepare(`SELECT 1 AS authorized FROM gt2_auth_sessions WHERE id = ? AND identity = ? AND expires > ?
        AND ${grant.sql}`).bind(sessionId, identity, now, ...grant.args).first();
    },
    lynkPaid(order: string) {
      return db.prepare('SELECT 1 FROM gt2_lynk_payments WHERE id = ?').bind(order).first();
    },
    async bind(order: string, identity: string) {
      // Same order and subject can recover after an interrupted callback. Terminal rows never reopen.
      return db.prepare(`INSERT INTO gt2_orders (id, identity, status)
        SELECT ?, ?, 'paid' WHERE EXISTS (SELECT 1 FROM gt2_lynk_payments WHERE id = ?)
        ON CONFLICT(id) DO UPDATE SET status = 'paid'
        WHERE gt2_orders.identity = excluded.identity AND gt2_orders.status = 'paid'
        RETURNING id`).bind(order, identity, order).first();
    },
    bindComplimentary(grant: Activation & Complimentary, identity: string, now: number) {
      if (!complimentaryOwner || grant.expires <= now) throw new AuthError(403);
      return db.prepare(`INSERT INTO gt2_complimentary_grants (id, identity, owner, approval, issued, expires)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET identity = excluded.identity
        WHERE gt2_complimentary_grants.identity = excluded.identity AND gt2_complimentary_grants.owner = excluded.owner
          AND gt2_complimentary_grants.approval = excluded.approval AND gt2_complimentary_grants.issued = excluded.issued
          AND gt2_complimentary_grants.expires = excluded.expires AND gt2_complimentary_grants.revoked_at IS NULL
        RETURNING id`).bind(grant.order, identity, complimentaryOwner, grant.approval, grant.issued, grant.expires).first();
    },
    async revokeComplimentary(order: string, now: number) {
      const result = await db.prepare(`INSERT INTO gt2_complimentary_grants (id, revoked_at) VALUES (?, ?)
        ON CONFLICT(id) DO UPDATE SET revoked_at = excluded.revoked_at
        WHERE gt2_complimentary_grants.revoked_at IS NULL`).bind(order, now).run();
      if (!result.success) throw new AuthError(503);
    },
    async withdraw(order: string, status: Withdrawal['status']) {
      const result = await db.prepare(`INSERT INTO gt2_orders (id, identity, status) VALUES (?, NULL, ?)
        ON CONFLICT(id) DO UPDATE SET status = excluded.status WHERE gt2_orders.status = 'paid'`)
        .bind(order, status).run();
      if (!result.success) throw new AuthError(503);
    },
    async reserveWorkbook(identity: string, purpose: string, sessionId: string, now: number) {
      const grant = access(identity, now);
      // The durable marker survives lost Google responses and a new session/device.
      return db.prepare(`INSERT INTO gt2_workbook_attempts (identity, purpose)
        SELECT ?, ? WHERE ${grant.sql}
          AND EXISTS (SELECT 1 FROM gt2_auth_sessions WHERE id = ? AND identity = ? AND expires > ?)
        ON CONFLICT DO NOTHING RETURNING purpose`).bind(identity, purpose, ...grant.args, sessionId, identity, now).first();
    },
  };
}
