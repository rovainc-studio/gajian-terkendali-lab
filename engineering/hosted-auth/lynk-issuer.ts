import { createHash, createHmac } from 'node:crypto';

const activationSeconds = 24 * 60 * 60;
const withdrawalSeconds = 60 * 60;

function orderKey(key: string | undefined, reference: string) {
  if (!key || !/^[A-Za-z0-9_-]{43}$/.test(key) || !/^[A-Za-z0-9_-]{1,64}$/.test(reference)) {
    throw new Error('GT2_ORDER_KEY atau referensi pesanan tidak valid.');
  }
  return Buffer.from(key, 'base64url');
}

const validEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(value);

const orderHash = (reference: string) => createHash('sha256').update('gt2-order:lynk.' + reference).digest('base64url');

export function lynkReceipt(key: string | undefined, reference: string, purpose: string, value: string, now = Date.now()) {
  const signer = orderKey(key, reference);
  const lifetime = purpose === 'activate' ? activationSeconds : withdrawalSeconds;
  const receipt = { product: 'gt2', order: 'lynk.' + reference, exp: Math.floor(now / 1000) + lifetime };
  if (purpose === 'activate' && validEmail(value)) {
    Object.assign(receipt, { purpose, email: value.toLowerCase() });
  } else if (purpose === 'withdraw' && ['refunded', 'revoked'].includes(value)) {
    Object.assign(receipt, { purpose, status: value });
  } else {
    throw new Error('Alamat pembeli atau status pencabutan tidak valid.');
  }
  const payload = 'v1.' + Buffer.from(JSON.stringify(receipt)).toString('base64url');
  return payload + '.' + createHmac('sha256', signer).update(payload).digest('base64url');
}

export function lynkIssuance(key: string | undefined, reference: string, email: string, action: 'activate' | 'resend') {
  const signer = orderKey(key, reference);
  if (!validEmail(email)) throw new Error('Alamat pembeli tidak valid.');
  const recipient = email.toLowerCase();
  const id = orderHash(reference);
  const tag = createHmac('sha256', signer).update(`gt2-lynk-issuance:${id}:${recipient}`).digest('base64url');
  const resend = action === 'resend';
  // All interpolated values are base64url digests or fixed expressions. Expiry uses the database clock.
  const sql = `INSERT INTO gt2_lynk_issuance (id, recipient_tag, expires)
    SELECT '${id}', '${tag}', unixepoch() + ${activationSeconds}
    WHERE EXISTS (SELECT 1 FROM gt2_lynk_payments WHERE id = '${id}')
      AND NOT EXISTS (SELECT 1 FROM gt2_orders WHERE id = '${id}')
      ${resend ? `AND EXISTS (SELECT 1 FROM gt2_lynk_issuance WHERE id = '${id}')` : ''}
    ON CONFLICT(id) DO UPDATE SET expires = ${resend
      ? 'CASE WHEN gt2_lynk_issuance.expires <= unixepoch() THEN excluded.expires ELSE gt2_lynk_issuance.expires END'
      : 'gt2_lynk_issuance.expires'}
    WHERE gt2_lynk_issuance.recipient_tag = excluded.recipient_tag${resend ? '' : ' AND gt2_lynk_issuance.expires > unixepoch()'}
    RETURNING id || '.' || recipient_tag || '.' || expires AS confirmation;`;
  return {
    sql,
    sign(confirmation: string, now = Date.now()) {
      const [confirmedId, confirmedTag, expiry, extra] = confirmation.split('.');
      const seconds = Math.floor(now / 1000);
      const expires = Number(expiry);
      if (confirmedId !== id || confirmedTag !== tag || !/^\d{10}$/.test(expiry ?? '') || extra !== undefined ||
          expires <= seconds || expires > seconds + activationSeconds) {
        throw new Error('Konfirmasi penerbitan dari D1 tidak cocok atau telah kedaluwarsa.');
      }
      return lynkReceipt(key, reference, 'activate', recipient, (expires - activationSeconds) * 1000);
    },
  };
}
