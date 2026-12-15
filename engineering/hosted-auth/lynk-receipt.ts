import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

import { lynkIssuance, lynkReceipt } from './lynk-issuer.ts';
export { lynkIssuance, lynkReceipt } from './lynk-issuer.ts';

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Gunakan terminal privat interaktif.');
  const action = process.argv[2];
  if ((action !== 'activate' && action !== 'resend' && action !== 'withdraw') ||
      process.argv.length !== 3) {
    throw new Error('Gunakan activate, resend, atau withdraw.');
  }
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const reference = (await terminal.question('ID pesanan dari detail dashboard Lynk.id: ')).trim();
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
