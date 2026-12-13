import { createHmac } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

export function lynkReceipt(key: string | undefined, reference: string, purpose: string, value: string, now = Date.now()) {
  if (!key || !/^[A-Za-z0-9_-]{43}$/.test(key) || !/^[A-Za-z0-9_-]{1,64}$/.test(reference)) {
    throw new Error('GT2_ORDER_KEY atau referensi pesanan tidak valid.');
  }
  const receipt = { product: 'gt2', order: 'lynk.' + reference, exp: Math.floor(now / 1000) + 3600 };
  if (purpose === 'activate' && typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(value)) {
    Object.assign(receipt, { purpose, email: value.toLowerCase() });
  } else if (purpose === 'withdraw' && ['refunded', 'revoked'].includes(value)) {
    Object.assign(receipt, { purpose, status: value });
  } else {
    throw new Error('Alamat pembeli atau status pencabutan tidak valid.');
  }
  const payload = 'v1.' + Buffer.from(JSON.stringify(receipt)).toString('base64url');
  return payload + '.' + createHmac('sha256', Buffer.from(key, 'base64url')).update(payload).digest('base64url');
}

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Gunakan terminal privat interaktif.');
  const purpose = process.argv[2];
  if (!['activate', 'withdraw'].includes(purpose) || process.argv.length !== 3) {
    throw new Error('Gunakan activate atau withdraw.');
  }
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const reference = (await terminal.question('ID pesanan dari detail dashboard Lynk.id: ')).trim();
    const value = (await terminal.question(purpose === 'activate'
      ? 'Email pembeli dari detail pesanan yang sama: ' : 'Status terkonfirmasi (refunded/revoked): ')).trim();
    const confirmed = await terminal.question('Sudah diperiksa di dashboard dan siap mengeluarkan kode? Ketik YA: ');
    if (confirmed === 'YA') console.log(lynkReceipt(process.env.GT2_ORDER_KEY, reference, purpose, value));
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
