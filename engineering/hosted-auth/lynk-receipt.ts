import { createHash, createHmac } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

const receiptSeconds = 3600;

function orderKey(key: string | undefined, reference: string) {
  if (!key || !/^[A-Za-z0-9_-]{43}$/.test(key) || !/^[A-Za-z0-9_-]{1,64}$/.test(reference)) {
    throw new Error('GT2_ORDER_KEY atau referensi pesanan tidak valid.');
  }
  return Buffer.from(key, 'base64url');
}

const validEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(value);

const orderHash = (reference: string) => createHash('sha256').update('gt2-order:lynk.' + reference).digest('base64url');

export function lynkProductAttestationSql(reference: string, block: string, evidenceHash: string,
  unitPrice: number, sellerTotal: number, buyerTotal: number) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(reference) || !/^[A-Za-z0-9_-]{1,64}$/.test(block) ||
      !/^[0-9a-f]{64}$/.test(evidenceHash) ||
      ![unitPrice, sellerTotal, buyerTotal].every(amount => Number.isSafeInteger(amount) && amount >= 0) ||
      buyerTotal < sellerTotal) throw new Error('Referensi, block ID, hash bukti, atau nominal tidak valid.');
  const id = orderHash(reference);
  return `INSERT INTO gt2_lynk_product_attestations
    (id, block_id, evidence_hash, unit_price, seller_total, buyer_total, expires)
    SELECT '${id}', '${block}', '${evidenceHash}', ${unitPrice}, ${sellerTotal}, ${buyerTotal}, unixepoch() + 86400
    WHERE NOT EXISTS (SELECT 1 FROM gt2_lynk_payments WHERE id = '${id}')
      AND NOT EXISTS (SELECT 1 FROM gt2_orders WHERE id = '${id}')
    ON CONFLICT(id) DO UPDATE SET block_id = excluded.block_id, evidence_hash = excluded.evidence_hash,
      unit_price = excluded.unit_price, seller_total = excluded.seller_total,
      buyer_total = excluded.buyer_total, expires = excluded.expires
    WHERE gt2_lynk_product_attestations.expires <= unixepoch()
    RETURNING id;`;
}

export function lynkReceipt(key: string | undefined, reference: string, purpose: string, value: string, now = Date.now()) {
  const signer = orderKey(key, reference);
  const receipt = { product: 'gt2', order: 'lynk.' + reference, exp: Math.floor(now / 1000) + receiptSeconds };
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
    SELECT '${id}', '${tag}', unixepoch() + ${receiptSeconds}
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
          expires <= seconds || expires > seconds + receiptSeconds) {
        throw new Error('Konfirmasi penerbitan dari D1 tidak cocok atau telah kedaluwarsa.');
      }
      return lynkReceipt(key, reference, 'activate', recipient, (expires - receiptSeconds) * 1000);
    },
  };
}

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Gunakan terminal privat interaktif.');
  const action = process.argv[2];
  if ((action !== 'activate' && action !== 'resend' && action !== 'withdraw' && action !== 'attest-product') ||
      process.argv.length !== 3) {
    throw new Error('Gunakan activate, resend, withdraw, atau attest-product.');
  }
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const reference = (await terminal.question('ID pesanan dari detail dashboard Lynk.id: ')).trim();
    if (action === 'attest-product') {
      const block = (await terminal.question('Block ID dari bukti merchant untuk item order yang sama: ')).trim();
      const hash = (await terminal.question('SHA-256 bukti merchant yang mempertautkan item dengan block ID: ')).trim().toLowerCase();
      const amounts = (await terminal.question('Harga item, total, grand_total dari Order API (tiga integer rupiah dipisah spasi): ')).trim();
      if (!/^\d+ +\d+ +\d+$/.test(amounts)) throw new Error('Masukkan tiga nominal asli, misalnya 49000 0 0.');
      const [unitPrice, sellerTotal, buyerTotal] = amounts.split(/ +/).map(Number);
      const confirmed = await terminal.question('Bukti resmi Lynk menghubungkan item order yang sama ke block GT2. Ketik YA: ');
      if (confirmed === 'YA') console.log(lynkProductAttestationSql(reference, block, hash, unitPrice, sellerTotal, buyerTotal));
      return;
    }
    const value = (await terminal.question(action === 'withdraw' ? 'Status terkonfirmasi (refunded/revoked): '
      : 'Email pembeli dari detail pesanan yang sama: ')).trim();
    const confirmed = await terminal.question('Sudah diperiksa di dashboard dan siap memproses pesanan ini? Ketik YA: ');
    if (confirmed !== 'YA') return;
    const key = process.env.GT2_ORDER_KEY;
    if (action === 'withdraw') {
      console.log(lynkReceipt(key, reference, action, value));
      return;
    }
    const issuance = lynkIssuance(key, reference, value, action);
    console.log('Jalankan SQL berikut di D1 Customer Alpha, lalu salin nilai kolom confirmation.\n' + issuance.sql);
    const result = await terminal.question('Konfirmasi D1 (kosong jika kueri tidak mengembalikan baris): ');
    if (!result.trim()) throw new Error('D1 tidak mengonfirmasi penerbitan.');
    console.log(issuance.sign(result.trim()));
  } finally {
    terminal.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
