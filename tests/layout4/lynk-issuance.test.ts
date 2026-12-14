import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { entitlements, orderIdentity, verifyOrder } from '../../engineering/hosted-auth/entitlement';
import { lynkIssuance } from '../../engineering/hosted-auth/lynk-receipt';
import { sqliteAuth } from './auth-sqlite';

const key = Buffer.alloc(32, 17).toString('base64url');
const reference = 'fixture-paid-order';
const buyer = 'buyer@example.com';

async function fixture() {
  const { db, binding } = sqliteAuth();
  const schema = readFileSync(new URL('../../engineering/hosted-auth/lynk-issuance-schema.sql', import.meta.url), 'utf8');
  db.exec(schema);
  db.exec(schema);
  let seconds = Math.floor(Date.now() / 1000);
  db.function('unixepoch', () => seconds);
  const id = await orderIdentity('lynk.' + reference);
  const request = (email = buyer, action: 'activate' | 'resend' = 'activate') => lynkIssuance(key, reference, email, action);
  const confirm = (issuance: ReturnType<typeof lynkIssuance>) => db.prepare(issuance.sql).get()?.confirmation as string | undefined;
  const markPaid = () => db.prepare('INSERT INTO gt2_lynk_payments (id) VALUES (?)').run(id);
  return { db, id, licenses: entitlements(binding), request, confirm, markPaid,
    now: () => seconds * 1000, advance: (elapsed: number) => { seconds += elapsed; } };
}

it('requires paid proof and returns one deterministic key for the same attested merchant email', async () => {
  const f = await fixture();
  const issue = f.request();
  expect(issue.sql).not.toContain(buyer);
  expect(f.confirm(issue)).toBeUndefined();
  expect(f.confirm(f.request(buyer, 'resend'))).toBeUndefined();
  expect(f.db.prepare('SELECT count(*) AS total FROM gt2_lynk_issuance').get()).toEqual({ total: 0 });

  f.markPaid();
  expect(f.confirm(f.request(buyer, 'resend'))).toBeUndefined();
  const claim = f.confirm(issue)!;
  expect(claim).toBeTypeOf('string');
  expect(f.confirm(f.request('BUYER@example.com'))).toBe(claim);
  expect(f.confirm(f.request(buyer, 'resend'))).toBe(claim);
  expect(f.confirm(f.request('different@example.com'))).toBeUndefined();
  expect(f.confirm(f.request('different@example.com', 'resend'))).toBeUndefined();
  expect(() => f.request('different@example.com').sign(claim)).toThrow();
  expect(() => lynkIssuance(key, 'another-order', buyer, 'activate').sign(claim)).toThrow();
  expect(f.request().sign(claim)).toBe(issue.sign(claim));
  expect(await verifyOrder(issue.sign(claim), key, Date.now())).toEqual({ purpose: 'activate', order: f.id, email: buyer, source: 'lynk' });
  expect(f.db.prepare('SELECT count(*) AS total FROM gt2_lynk_issuance').get()).toEqual({ total: 1 });
  expect(f.db.prepare('SELECT count(*) AS total FROM gt2_orders').get()).toEqual({ total: 0 });
});

it('renews an expired key only for its original recipient, with one existing entitlement after activation', async () => {
  const f = await fixture();
  f.markPaid();
  const issue = f.request();
  const original = f.confirm(issue)!;
  const originalCode = issue.sign(original, f.now());
  const originalExpiry = Number(original.split('.')[2]);
  expect(() => issue.sign(original, originalExpiry * 1000)).toThrow();
  await expect(verifyOrder(originalCode, key, originalExpiry * 1000)).rejects.toMatchObject({ status: 403 });
  f.advance(3600);

  expect(f.confirm(issue)).toBeUndefined();
  expect(f.confirm(f.request('different@example.com', 'resend'))).toBeUndefined();
  const resend = f.request(buyer, 'resend');
  const renewed = f.confirm(resend)!;
  const code = resend.sign(renewed, f.now());
  expect(code).not.toBe(originalCode);
  expect(f.confirm(resend)).toBe(renewed);
  expect(await verifyOrder(code, key, f.now())).toMatchObject({ order: f.id, email: buyer });

  expect(await f.licenses.bind(f.id, 'fixture-google-sub')).toMatchObject({ id: f.id });
  expect(await f.licenses.bind(f.id, 'fixture-other-google-sub')).toBeNull();
  expect(f.confirm(resend)).toBeUndefined();
  expect(f.db.prepare('SELECT count(*) AS total FROM gt2_orders').get()).toEqual({ total: 1 });
});

it('does not issue or resend for refunded or revoked orders even when a proof persists', async () => {
  for (const status of ['refunded', 'revoked'] as const) {
    const f = await fixture();
    f.markPaid();
    expect(f.confirm(f.request())).toBeTypeOf('string');
    await f.licenses.withdraw(f.id, status);
    expect(f.confirm(f.request())).toBeUndefined();
    expect(f.confirm(f.request(buyer, 'resend'))).toBeUndefined();
    expect(await f.licenses.bind(f.id, 'fixture-google-sub')).toBeNull();
  }
});
