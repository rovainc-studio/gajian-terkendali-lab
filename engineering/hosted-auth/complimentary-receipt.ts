import { createHmac, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { activationSeconds, complimentaryApproval, complimentaryPrefix, complimentaryReceiptVersion,
  complimentaryReference, grantSeconds } from './complimentary-contract.ts';

type Grant = { purpose: 'activate'; email: string; approval: string } | { purpose: 'withdraw' };

export function complimentaryReceipt(key: string | undefined, reference: string, grant: Grant, now = Date.now()) {
  if (!key || !/^[A-Za-z0-9_-]{43}$/.test(key) || !complimentaryReference.test(reference)) {
    throw new Error('Kunci order atau referensi grant tidak valid.');
  }
  const issued = Math.floor(now / 1000);
  const base = { product: 'gt2', order: reference, source: 'complimentary', exp: issued + activationSeconds };
  if (grant.purpose === 'activate' && (grant.email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(grant.email) ||
      !complimentaryApproval.test(grant.approval))) throw new Error('Email owner atau referensi persetujuan tidak valid.');
  const receipt = grant.purpose === 'activate' ? {
    ...base, purpose: grant.purpose, email: grant.email.toLowerCase(), approval: grant.approval,
    issued, grant_exp: issued + grantSeconds,
  } : { ...base, purpose: grant.purpose, status: 'revoked' };
  const payload = complimentaryReceiptVersion + '.' + Buffer.from(JSON.stringify(receipt)).toString('base64url');
  return payload + '.' + createHmac('sha256', Buffer.from(key, 'base64url')).update(payload).digest('base64url');
}

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Gunakan terminal privat interaktif.');
  const command = process.argv[2];
  if (process.argv.length !== 3 || (command !== 'activate' && command !== 'revoke')) {
    throw new Error('Gunakan activate atau revoke.');
  }
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const reference = command === 'activate' ? complimentaryPrefix + randomUUID()
      : (await terminal.question('Referensi grant yang akan dicabut: ')).trim();
    const grant: Grant = command === 'activate' ? {
      purpose: 'activate',
      email: process.env.GT2_COMPLIMENTARY_OWNER_EMAIL?.trim() ?? '',
      approval: (await terminal.question('Referensi persetujuan owner yang dapat diaudit: ')).trim(),
    } : { purpose: 'withdraw' };
    const confirmed = await terminal.question('Persetujuan owner sudah diperiksa? Ketik YA: ');
    if (confirmed === 'YA') {
      const receipt = complimentaryReceipt(process.env.GT2_ORDER_KEY, reference, grant);
      console.log(reference);
      console.log(receipt);
    }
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
