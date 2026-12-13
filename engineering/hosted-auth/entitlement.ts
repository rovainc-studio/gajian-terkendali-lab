import { AuthError, digest, encoder, fromBase64url, noncePattern } from './security';
import { emailPattern } from './customer-identity';
import type { SessionDatabase } from './store';

type Activation = { purpose: 'activate'; order: string; email: string; lynk: boolean };
type Withdrawal = { purpose: 'withdraw'; order: string; status: 'refunded' | 'revoked' };
type SignedOrder = Activation | Withdrawal;

export const lynkOrderPrefix = 'lynk.';
export const orderIdentity = (reference: string) => digest('gt2-order:' + reference);

// The upstream adapter attests to payment and product after verifying its order source.
export async function verifyOrder(receipt: string, secret: string, now: number): Promise<SignedOrder> {
  if (!noncePattern.test(secret)) throw new AuthError(503);
  if (receipt.length > 2048) throw new AuthError(400);
  const [version, payload, mac, extra] = receipt.split('.');
  if (version !== 'v1' || !payload || !mac || extra !== undefined || !noncePattern.test(mac)) throw new AuthError(403);
  try {
    const key = await crypto.subtle.importKey('raw', fromBase64url(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify('HMAC', key, fromBase64url(mac), encoder.encode(version + '.' + payload));
    if (!valid) throw new AuthError(403);
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromBase64url(payload)));
    const seconds = Math.floor(now / 1000);
    if (value?.product !== 'gt2' || typeof value.order !== 'string' || !/^[\w.-]{1,128}$/.test(value.order) ||
        !Number.isSafeInteger(value.exp) || value.exp <= seconds || value.exp > seconds + 86400) throw new AuthError(403);
    const order = await orderIdentity(value.order);
    if (value.purpose === 'activate' && typeof value.email === 'string' &&
        value.email.length <= 254 && emailPattern.test(value.email)) {
      return { purpose: 'activate', order, email: value.email.toLowerCase(), lynk: value.order.startsWith(lynkOrderPrefix) };
    }
    if (value.purpose === 'withdraw' && (value.status === 'refunded' || value.status === 'revoked')) {
      return { purpose: 'withdraw', order, status: value.status };
    }
  } catch {
    throw new AuthError(403);
  }
  throw new AuthError(403);
}

export function entitlements(binding: SessionDatabase) {
  const db = binding.withSession('first-primary');
  return {
    active(identity: string) {
      return db.prepare("SELECT 1 AS paid FROM gt2_orders WHERE identity = ? AND status = 'paid' LIMIT 1")
        .bind(identity).first();
    },
    authorize(sessionId: string, identity: string, now: number) {
      return db.prepare(`SELECT 1 AS authorized FROM gt2_auth_sessions WHERE id = ? AND identity = ? AND expires > ?
        AND EXISTS (SELECT 1 FROM gt2_orders WHERE identity = ? AND status = 'paid')`)
        .bind(sessionId, identity, now, identity).first();
    },
    lynkPaid(order: string) {
      return db.prepare('SELECT 1 FROM gt2_lynk_payments WHERE id = ?').bind(order).first();
    },
    async bind(order: string, identity: string, lynk: boolean) {
      // Same order and subject can recover after an interrupted callback. Terminal rows never reopen.
      return db.prepare(`INSERT INTO gt2_orders (id, identity, status)
        SELECT ?, ?, 'paid' WHERE ? = 0 OR EXISTS (SELECT 1 FROM gt2_lynk_payments WHERE id = ?)
        ON CONFLICT(id) DO UPDATE SET status = 'paid'
        WHERE gt2_orders.identity = excluded.identity AND gt2_orders.status = 'paid'
        RETURNING id`).bind(order, identity, Number(lynk), order).first();
    },
    async withdraw(order: string, status: Withdrawal['status']) {
      const result = await db.prepare(`INSERT INTO gt2_orders (id, identity, status) VALUES (?, NULL, ?)
        ON CONFLICT(id) DO UPDATE SET status = excluded.status WHERE gt2_orders.status = 'paid'`)
        .bind(order, status).run();
      if (!result.success) throw new AuthError(503);
    },
    async reserveWorkbook(identity: string, purpose: string, sessionId: string, now: number) {
      // The durable marker survives lost Google responses and a new session/device.
      return db.prepare(`INSERT INTO gt2_workbook_attempts (identity, purpose)
        SELECT ?, ? WHERE EXISTS (SELECT 1 FROM gt2_orders WHERE identity = ? AND status = 'paid')
          AND EXISTS (SELECT 1 FROM gt2_auth_sessions WHERE id = ? AND identity = ? AND expires > ?)
        ON CONFLICT DO NOTHING RETURNING purpose`).bind(identity, purpose, identity, sessionId, identity, now).first();
    },
  };
}
