import { createHmac } from 'node:crypto';
import { expect, it } from 'vitest';
import { complimentaryReceiptVersion } from '../../engineering/hosted-auth/complimentary-contract';
import { complimentaryReceipt } from '../../engineering/hosted-auth/complimentary-receipt';
import { verifyOrder } from '../../engineering/hosted-auth/entitlement';
import { lynkReceipt } from '../../engineering/hosted-auth/lynk-receipt';
import { customerFixture, fixtureEmail } from './customer-auth-fixture';
import { orderIdentity as baselineIdentity, verifyOrder as verifyBaseline } from './entitlement-509b84a-fixture';

const reference = 'complimentary.01234567-89ab-4def-a123-456789abcdef';
const ownerGrant = { purpose: 'activate', email: fixtureEmail, approval: 'fixture-owner-approval' } as const;
const key = Buffer.alloc(32, 27).toString('base64url');
const now = 1_797_000_000_000;

it.each([ownerGrant, { purpose: 'withdraw' }] as const)(
  'rejects complimentary $purpose at the deployed baseline with the same key and keeps the existing grant identity',
  async grant => {
    const receipt = complimentaryReceipt(key, reference, grant, now);
    await expect(verifyBaseline(receipt, key, now)).rejects.toMatchObject({ status: 403 });
    await expect(verifyOrder(receipt, key, now)).resolves.toMatchObject({
      purpose: grant.purpose, order: await baselineIdentity(reference), source: 'complimentary',
    });
  },
);

it('authenticates the envelope and refuses either payload under the other receipt version', async () => {
  const complimentary = complimentaryReceipt(key, reference, ownerGrant, now);
  const lynk = lynkReceipt(key, 'paid-fixture', 'activate', fixtureEmail, now);
  for (const [receipt, version] of [[complimentary, 'v1'], [lynk, complimentaryReceiptVersion]]) {
    const [, payload, mac] = receipt.split('.');
    const relabeled = version + '.' + payload;
    await expect(verifyOrder(relabeled + '.' + mac, key, now)).rejects.toMatchObject({ status: 403 });
    const signed = createHmac('sha256', Buffer.from(key, 'base64url')).update(relabeled).digest('base64url');
    await expect(verifyOrder(relabeled + '.' + signed, key, now)).rejects.toMatchObject({ status: 403 });
  }
});

it('keeps existing Lynk v1 receipts compatible and still requires paid proof at activation', async () => {
  const f = await customerFixture();
  const order = await baselineIdentity('lynk.paid-fixture');
  const activation = lynkReceipt(f.orderKey, 'paid-fixture', 'activate', fixtureEmail, f.now());
  const withdrawal = lynkReceipt(f.orderKey, 'paid-fixture', 'withdraw', 'refunded', f.now());
  await expect(verifyBaseline(activation, f.orderKey, f.now())).resolves.toMatchObject({ order, lynk: true });
  await expect(verifyOrder(activation, f.orderKey, f.now())).resolves.toMatchObject({ order, source: 'lynk' });
  await expect(verifyBaseline(withdrawal, f.orderKey, f.now())).resolves.toMatchObject({ order, status: 'refunded' });
  await expect(verifyOrder(withdrawal, f.orderKey, f.now())).resolves.toMatchObject({ order, status: 'refunded' });
  const start = () => f.handle(new Request(f.origin + '/auth/start', {
    method: 'POST', headers: { Origin: f.origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ receipt: activation }),
  }));
  expect((await start()).status).toBe(403);
  f.db.prepare('INSERT INTO gt2_lynk_payments (id) VALUES (?)').run(order);
  expect((await start()).status).toBe(200);
});
