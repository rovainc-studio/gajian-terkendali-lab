import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { dkimSign } from 'mailauth';
import { expect, it } from 'vitest';
import { entitlements, orderIdentity, verifyOrder } from '../../engineering/hosted-auth/entitlement';
import { fulfillLynkRequest, verifyLynkMerchantMail } from '../../engineering/hosted-auth/lynk-fulfillment';
import { sqliteAuth } from './auth-sqlite';

const now = Math.floor(Date.now() / 1000) * 1000;
const merchant = 'merchant@example.test';
const buyer = 'buyer@example.test';
const reference = '11223344556677889900112233445566';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const txt = 'v=DKIM1; k=rsa; p=' + publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const dns = async () => [[txt]];
const signedFields = 'from:to:subject:date:mime-version:content-type:content-transfer-encoding';

async function signedMail({ recipient = merchant, ambiguous = false, partial = false } = {}) {
  const html = '<div><span>Order from Test</span><span>' + buyer + '</span></div>' +
    '<div><h3>TRANSACTION DETAIL</h3><p>TRX ID: ' + reference + '</p></div>' +
    (ambiguous ? '<p>TRX ID: ' + reference + '</p>' : '');
  const mime = [
    'From: Lynk.id <notification@lynk.id>', 'To: ' + recipient, 'Subject: Sales notification',
    'Date: ' + new Date(now).toUTCString(), 'MIME-Version: 1.0', 'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: 7bit', '', html, '',
  ].join('\r\n');
  const result = await dkimSign(mime, {
    signTime: new Date(now), headerList: signedFields,
    signatureData: [{ signingDomain: 'lynk.id', selector: 'test', privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      ...(partial && { maxBodyLength: 10 }) }],
  });
  expect(result.errors).toHaveLength(0);
  return result.signatures + mime;
}

it('authenticates the complete signed notification and binds its TRX ID to its buyer', async () => {
  const signed = await signedMail();
  const verify = (raw: string) => verifyLynkMerchantMail(Buffer.from(raw), merchant, now - 1000, now, now, dns);
  await expect(verify(signed)).resolves.toEqual({ reference, buyer });
  for (const altered of [
    signed.replace(buyer, 'other@example.test'),
    signed.replace(reference, 'a'.repeat(32)),
    signed.slice(signed.indexOf('From:')).replace('From:', 'Authentication-Results: mx.google.com; dkim=pass\r\nFrom:'),
    await signedMail({ recipient: 'other-merchant@example.test' }),
    await signedMail({ ambiguous: true }),
    await signedMail({ partial: true }),
  ]) await expect(verify(altered)).rejects.toMatchObject({ status: 400 });
  await expect(verifyLynkMerchantMail(Buffer.from(signed), merchant, now + 1000, now + 2000, now, dns))
    .rejects.toMatchObject({ status: 400 });
});

it('waits for proof, reuses the issued key, and refuses a terminal entitlement', async () => {
  const { db, binding } = sqliteAuth();
  db.exec(readFileSync(new URL('../../engineering/hosted-auth/lynk-issuance-schema.sql', import.meta.url), 'utf8'));
  db.function('unixepoch', () => now / 1000);
  const orderKey = Buffer.alloc(32, 11).toString('base64url');
  const token = Buffer.alloc(32, 7).toString('base64url');
  const env = { GT2_AUTH_DB: binding, GT2_ORDER_KEY: orderKey, GT2_FULFILLMENT_TOKEN: token,
    GT2_FULFILLMENT_MERCHANT: merchant, GT2_FULFILLMENT_CUTOFF_MS: String(now - 1000) };
  const raw = Buffer.from(await signedMail()).toString('base64url');
  const request = (bearer = token, payload: object = { raw, receivedAt: now }) => new Request('https://customer.example.test/auth/lynk/fulfillment', {
    method: 'POST', headers: { Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  await expect(fulfillLynkRequest(request('bad'), env, () => now, dns)).rejects.toMatchObject({ status: 403 });
  const withoutDb = { ...env, GT2_AUTH_DB: { withSession: () => { throw new Error('Probe accessed D1'); } } };
  await expect(fulfillLynkRequest(request(token, { mode: 'probe' }), withoutDb, () => now, dns)).resolves.toEqual({ result: 'probe-ok' });
  await expect(fulfillLynkRequest(request('bad', { mode: 'probe' }), withoutDb, () => now, dns)).rejects.toMatchObject({ status: 403 });
  await expect(fulfillLynkRequest(request(token, { raw, receivedAt: now, acceptanceReference: 'a'.repeat(32) }), withoutDb, () => now, dns))
    .rejects.toMatchObject({ status: 400 });
  await expect(fulfillLynkRequest(request(), env, () => now, dns)).resolves.toEqual({ result: 'awaiting-proof' });
  const id = await orderIdentity('lynk.' + reference);
  db.prepare('INSERT INTO gt2_lynk_payments (id) VALUES (?)').run(id);
  const result = await fulfillLynkRequest(request(token, { raw, receivedAt: now, acceptanceReference: reference }), env, () => now, dns);
  expect(result).toMatchObject({ result: 'ready', buyer, order: id, expiresAt: now + 86_400_000 });
  if (!result.receipt) throw new Error('Receipt required');
  await expect(verifyOrder(result.receipt, orderKey, now)).resolves.toMatchObject({ email: buyer, order: id });
  await expect(fulfillLynkRequest(request(), env, () => now, dns)).resolves.toEqual(result);
  expect(db.prepare('SELECT count(*) AS total FROM gt2_lynk_issuance').get()).toMatchObject({ total: 1 });
  await entitlements(binding).withdraw(id, 'revoked');
  await expect(fulfillLynkRequest(request(), env, () => now, dns)).resolves.toEqual({ result: 'held' });
});

it('counts quota without sending, skips historic mail, and holds ambiguous sends on replay', () => {
  const file = readFileSync(new URL('../../engineering/lynk-fulfillment-apps-script/Code.gs', import.meta.url), 'utf8');
  const order = Buffer.alloc(32, 19).toString('base64url');
  const recipient = buyer;
  const receipt = 'v1.fixture.' + Buffer.alloc(32, 2).toString('base64url');
  const values = new Map(Object.entries({
    GT2_FULFILLMENT_ENABLED: 'true',
    GT2_FULFILLMENT_CUTOFF_MS: String(now - 1000),
    GT2_FULFILLMENT_TOKEN: Buffer.alloc(32, 4).toString('base64url'),
    GT2_ACCESS_CLIENT_ID: 'synthetic-access-id',
    GT2_ACCESS_CLIENT_SECRET: 'synthetic-access-secret',
  }));
  let sends = 0;
  let sentMessage: { name: string; body: string; htmlBody: string } | undefined;
  let requests = 0;
  const script = runInNewContext(file + '\n({ gt2CheckMailQuota, gt2FulfillNewOrders });', {
    console: { log() {}, warn() {} },
    MailApp: { getRemainingDailyQuota: () => 1, sendEmail: (message: typeof sentMessage) => {
      sentMessage = message;
      sends += 1;
      throw new Error('unknown delivery outcome');
    } },
    Utilities: { formatDate: () => '16/12/2026 pukul 20.54 WIB' },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => Object.fromEntries(values), getProperty: (key: string) => values.get(key),
      setProperty: (key: string, value: string) => values.set(key, value), deleteProperty: (key: string) => values.delete(key),
    }) },
    Gmail: { Users: { Messages: {
      list: () => ({ messages: [{ id: 'dead1234' }, { id: 'beef1234' }, { id: 'cafe1234' }] }),
    } } },
    ScriptApp: { getOAuthToken: () => 'synthetic-google-token' },
    UrlFetchApp: { fetch: (url: string, options: { headers: Record<string, string> }) => {
      if (url.startsWith('https://gmail.googleapis.com/')) {
        expect(options.headers.Authorization).toBe('Bearer synthetic-google-token');
        const id = new URL(url).pathname.split('/').at(-1);
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify({
          id, internalDate: id === 'dead1234' ? now - 2000 : now, raw: 'fixture',
        }) };
      }
      expect(options.headers.Authorization).not.toContain('synthetic-google-token');
      requests += 1;
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({
        result: 'ready', order, buyer: recipient, receipt, expiresAt: now + 86_400_000,
      }) };
    } },
  });
  expect(script.gt2CheckMailQuota()).toBe(1);
  expect(sends).toBe(0);
  script.gt2FulfillNewOrders();
  expect(sends).toBe(1);
  expect(sentMessage?.name).toBe('Gajian Terkendali');
  expect(sentMessage?.body).toContain(receipt);
  expect(sentMessage?.body).toContain('16/12/2026 pukul 20.54 WIB');
  expect(sentMessage?.htmlBody).toContain('href="https://gt2-customer-alpha.pages.dev/"');
  expect(sentMessage?.htmlBody).toContain(receipt);
  expect(sentMessage?.htmlBody).not.toContain('<img');
  expect(requests).toBe(1);
  expect(values.get('gt2.mail.' + order)).toMatch(/:reserved$/);
  script.gt2FulfillNewOrders();
  expect(sends).toBe(1);
  expect(requests).toBe(3);
  expect(values.get('gt2.mail.' + order)).toMatch(/:reserved$/);
});
