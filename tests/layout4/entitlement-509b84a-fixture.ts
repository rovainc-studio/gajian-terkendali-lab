// Receipt verifier from 509b84ac300520a6adfd905624a918c7b0232680.
// Only import paths differ from the baseline.
import { AuthError, digest, encoder, fromBase64url, noncePattern } from '../../engineering/hosted-auth/security';
import { emailPattern } from '../../engineering/hosted-auth/customer-identity';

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
