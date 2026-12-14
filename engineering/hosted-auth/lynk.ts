import { admit } from './admission';
import type { AdmissionBinding } from './admission';
import { parseBody, readCustomerBody } from './customer-google';
import { entitlements, lynkOrderPrefix, orderIdentity } from './entitlement';
import { AuthError, encoder, jsonResponse } from './security';
import type { SessionDatabase } from './store';

export type LynkEnv = {
  GT2_LYNK_MERCHANT_KEY?: string;
  GT2_LYNK_API_KEY?: string;
  GT2_LYNK_BLOCK_ID?: string;
  GT2_LYNK_TEST_UNTIL?: string;
};

type Order = {
  order_id?: string;
  status?: string;
  currency?: string;
  total?: number;
  grand_total?: number;
  items?: { block_id?: string | null; quantity?: number; product_type?: string; price?: number; variant?: string | null }[];
};

const integer = (value: unknown): value is number => Number.isSafeInteger(value);
const orderIdPattern = /^[A-Za-z0-9_-]{1,64}$/;
const signaturePattern = /^[a-f0-9]{64}$/;

export async function acknowledgeLynkTest(request: Request, until: string | undefined, now: number) {
  const remaining = Number(until) * 1000 - now;
  if (!until || !/^[0-9]{10}$/.test(until) || remaining <= 0 || remaining > 10 * 60_000) return;
  if (!request.headers.get('X-Lynk-Signature')) throw new AuthError(400);

  const event = parseBody(await readCustomerBody(request, 65_536));
  const data = event?.data;
  const body = data?.message_data;
  // The dedicated test route recognizes the Postman envelope. The header value is never used as payment evidence.
  if (event?.event !== 'payment.received' || data?.message_action !== 'SUCCESS' || data?.message_code !== '0' ||
      typeof data.message_id !== 'string' || !data.message_id || typeof body?.refId !== 'string' || !body.refId ||
      !body.customer || typeof body.customer !== 'object' || Array.isArray(body.customer) ||
      !Array.isArray(body.items) || body.items.length === 0 ||
      !integer(body.totals?.grandTotal)) throw new AuthError(400);
  return 'test' as const;
}

async function verifiedEvent(request: Request, merchantKey: string | undefined) {
  const signature = request.headers.get('X-Lynk-Signature');
  if (signature !== null && !signaturePattern.test(signature)) throw new AuthError(403);
  const text = await readCustomerBody(request, 65_536);
  let event;
  try {
    event = JSON.parse(text);
  } catch {
    throw new AuthError(400);
  }

  // The provider's reachability probe is unsigned and has no side effects.
  if (event?.event === 'test_event' && signature === null) return 'test' as const;
  if (!merchantKey) throw new AuthError(503);
  if (!signature) throw new AuthError(403);
  const messageId = event?.data?.message_id;
  const { refId, totals } = event?.data?.message_data ?? {};
  const grandTotal = totals?.grandTotal;
  if (typeof refId !== 'string' || !orderIdPattern.test(refId) ||
      typeof messageId !== 'string' || !/^[!-~]{1,256}$/.test(messageId) ||
      !integer(grandTotal)) throw new AuthError(400);

  // Lynk signs the decimal rupiah amount, reference and message ID, then appends the Merchant Key.
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',
    encoder.encode(String(grandTotal) + refId + messageId + merchantKey)));
  let difference = 0;
  for (let i = 0; i < hash.length; i++) difference |= hash[i] ^ Number.parseInt(signature.slice(i * 2, i * 2 + 2), 16);
  if (difference !== 0) throw new AuthError(403);

  if (event.event === 'payment.expired') return 'ignored' as const;
  const customerPay = totals.customerPay;
  if (event.event !== 'payment.received' || event.data.message_action !== 'SUCCESS' ||
      (customerPay !== undefined && (!integer(customerPay) || customerPay < 0))) throw new AuthError(400);
  return { refId, customerPay };
}

export async function acceptLynkWebhook(request: Request, env: LynkEnv & { GT2_AUTH_DB: SessionDatabase; GT2_ADMISSION?: AdmissionBinding }, fetcher: typeof fetch) {
  const event = await verifiedEvent(request, env.GT2_LYNK_MERCHANT_KEY);
  if (typeof event === 'string') return event;

  const { GT2_LYNK_API_KEY: apiKey, GT2_LYNK_BLOCK_ID: blockId } = env;
  if (!apiKey || !/^lynk_sk_[A-Za-z0-9_-]+$/.test(apiKey) || !blockId) throw new AuthError(503);

  await admit(env.GT2_ADMISSION, 'lynk-ingress');
  const id = await orderIdentity(lynkOrderPrefix + event.refId);
  const db = env.GT2_AUTH_DB.withSession('first-primary');
  // The stable order reference deduplicates provider retries even if their message IDs differ.
  const licenses = entitlements(env.GT2_AUTH_DB);
  if (await licenses.lynkPaid(id)) return 'verified';

  let result;
  try {
    result = await jsonResponse(fetcher, 'https://api.lynk.id/v1/orders/' + event.refId, {
      method: 'GET', headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' }, cache: 'no-store',
    }) as { status?: string; code?: string; data?: Order };
  } catch {
    // A non-200 lets the operator resend after an upstream or credential failure.
    throw new AuthError(503);
  }
  const order = result?.data;
  if (result?.status !== 'success' || result.code !== 'ORDER_STATUS_OK' || order?.order_id !== event.refId ||
      order.status !== 'PAID' || !Array.isArray(order.items)) throw new AuthError(503);

  const item = order.items[0];
  const manual = order.items.length === 1 && item?.block_id === null;
  if (!manual && !order.items.some(candidate => candidate?.block_id === blockId)) return 'ignored';
  // Item price is independent of the order totals after discounts. A PAID order can total zero.
  if (order.items.length !== 1 || item.product_type !== 'digital' || item.quantity !== 1 || item.variant !== null ||
      order.currency !== 'IDR' || !integer(item.price) || item.price < 0 ||
      !integer(order.total) || order.total < 0 || !integer(order.grand_total) ||
      order.grand_total < order.total ||
      (event.customerPay !== undefined && order.grand_total !== event.customerPay)) throw new AuthError(403);

  if (manual) {
    // The operator can attest product identity only. The signed delivery and live merchant lookup above
    // still establish payment. A conflicting non-null block is never eligible for this branch.
    const stored = await db.prepare(`INSERT INTO gt2_lynk_payments (id)
      SELECT id FROM gt2_lynk_product_attestations
      WHERE id = ? AND block_id = ? AND unit_price = ? AND seller_total = ? AND buyer_total = ?
        AND expires > unixepoch()
        AND NOT EXISTS (SELECT 1 FROM gt2_orders WHERE id = ?)
      ON CONFLICT DO NOTHING`).bind(id, blockId, item.price, order.total, order.grand_total, id).run();
    if (!stored.success) throw new AuthError(503);
    if (stored.meta.changes === 1 || await licenses.lynkPaid(id)) return 'verified';
    return 'ignored';
  }

  // Persist only a namespaced order hash. Webhook email and product fields are outside the signature.
  const stored = await db.prepare('INSERT INTO gt2_lynk_payments (id) VALUES (?) ON CONFLICT DO NOTHING').bind(id).run();
  if (!stored.success) throw new AuthError(503);
  return 'verified';
}
