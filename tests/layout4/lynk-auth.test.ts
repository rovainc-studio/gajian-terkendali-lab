import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import type { AdmissionBinding } from '../../engineering/hosted-auth/admission';
import { lynkReceipt } from '../../engineering/hosted-auth/lynk-receipt';
import type { LynkEnv } from '../../engineering/hosted-auth/lynk';
import { FLOW, SESSION } from '../../engineering/hosted-auth/security';
import { customerFixture, fixtureEmail, fixtureOrigin } from './customer-auth-fixture';

const orderId = 'fictional-order-123';
const config = {
  GT2_LYNK_MERCHANT_KEY: 'synthetic-merchant-key',
  GT2_LYNK_API_KEY: 'lynk_sk_synthetic',
  GT2_LYNK_BLOCK_ID: 'fixture-gt2',
  GT2_LYNK_MIN_IDR: '59000',
};
const signature = (amount: number, ref: string, message: string) =>
  createHash('sha256').update(String(amount) + ref + message + config.GT2_LYNK_MERCHANT_KEY).digest('hex');

function payload(totals: { grandTotal: number; customerPay?: number } = { grandTotal: 54600, customerPay: 59000 }) {
  return { event: 'payment.received', data: { message_id: 'fixture-msg-1', message_action: 'SUCCESS',
    message_data: { refId: orderId, totals,
      customer: { email: 'untrusted-webhook@example.com' }, items: [{ title: 'Ignored display name' }] } } };
}

async function fixture(admission?: { binding?: AdmissionBinding }, scenario = {
  reference: orderId, minimumIdr: '59000', unitPrice: 59000, orderTotal: 59000, buyerTotal: 59000,
}, testConfig: Pick<LynkEnv, 'GT2_LYNK_TEST_UNTIL'> = {}) {
  const order = { order_id: scenario.reference, status: 'PAID', currency: 'IDR',
    total: scenario.orderTotal, grand_total: scenario.buyerTotal,
    created_at: '2026-01-01T00:00:00Z', expires_at: '2026-01-02T00:00:00Z',
    payment: null, purchase_url: 'https://example.test/synthetic-purchase',
    items: [{ block_id: config.GT2_LYNK_BLOCK_ID as string | null, name: 'Fixture GT2 Early Access',
      product_type: 'digital', quantity: 1, price: scenario.unitPrice, variant: null }] };
  const lookup = vi.fn<typeof fetch>(async (input, init) => {
    expect(input).toBe('https://api.lynk.id/v1/orders/' + scenario.reference);
    expect(init).toMatchObject({ method: 'GET', redirect: 'error', cache: 'no-store' });
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer ' + config.GT2_LYNK_API_KEY);
    return Response.json({ request_id: 'fixture-request', status: 'success', code: 'ORDER_STATUS_OK', message: 'Order found', data: order });
  });
  const env = { ...config, GT2_LYNK_MIN_IDR: scenario.minimumIdr, ...testConfig };
  const f = await customerFixture(undefined, undefined, { env, fetch: lookup }, admission);
  function post(path: string, body: string, sig?: string, isolate = 0, origin = fixtureOrigin, contentType = 'application/json') {
    const headers = new Headers({ 'Content-Type': contentType });
    if (sig !== undefined) headers.set('X-Lynk-Signature', sig);
    if (path === '/auth/start') headers.set('Origin', fixtureOrigin);
    return f.handle(new Request(origin + path, { method: 'POST', headers, body }), isolate);
  }
  const webhook = (event = payload(), signed = signature(54600, orderId, event.data.message_id), isolate = 0) =>
    post('/auth/lynk/webhook', JSON.stringify(event), signed, isolate);
  const receipt = (email = fixtureEmail) => lynkReceipt(f.orderKey, orderId, 'activate', email, f.now());
  const start = (code = receipt()) => post('/auth/start', JSON.stringify({ receipt: code }));
  async function callback(response: Response) {
    expect(response.status).toBe(200);
    const authorization = f.authorize(new URL((await response.json()).next));
    const flowCookie = response.headers.getSetCookie().find(value => value.startsWith(FLOW + '='))!;
    return f.handle(new Request(authorization, { headers: { Cookie: flowCookie.split(';')[0] } }), 1);
  }
  const withdraw = (status: 'refunded' | 'revoked') => post('/auth/order-withdrawal', JSON.stringify({
    receipt: lynkReceipt(f.orderKey, orderId, 'withdraw', status, f.now()),
  }));
  const evidence = () => f.db.prepare('SELECT * FROM gt2_lynk_payments').all();
  return { ...f, post, webhook, start, callback, withdraw, receipt, evidence, order, lookup };
}

it('allows the unsigned Test URL only as a no-op and rejects invalid or oversized notifications before lookup', async () => {
  const f = await fixture();
  expect(await (await f.post('/auth/lynk/webhook', '{"event":"test_event"}')).json()).toEqual({ result: 'test' });
  expect((await f.post('/auth/lynk/webhook', '{"event":"test_event"}', '0'.repeat(64))).status).toBe(400);
  expect((await f.post('/auth/lynk/webhook', JSON.stringify(payload()))).status).toBe(403);
  expect((await f.webhook(payload(), '0'.repeat(64))).status).toBe(403);
  const signed = signature(54600, orderId, 'fixture-msg-1');
  const event = payload();
  event.data.message_data.refId = 'other-order';
  expect((await f.webhook(event, signed)).status).toBe(403);
  expect((await f.post('/auth/lynk/webhook', ' '.repeat(65537))).status).toBe(400);
  expect((await f.post('/auth/lynk/webhook', '{}', signed, 0, 'https://other.pages.dev')).status).toBe(403);
  expect(f.lookup).not.toHaveBeenCalled();
  expect(f.evidence()).toEqual([]);
});

it('evaluates Test URL JSON and media type separately from payment fields', async () => {
  const f = await fixture({});
  const path = '/auth/lynk/webhook';
  expect((await f.post(path, '{"event":"test_event"}')).status).toBe(200);
  expect((await f.post(path, '{"event":"test_event"}', undefined, 0, fixtureOrigin, 'text/plain')).status).toBe(400);
  expect((await f.post(path, '{"event":')).status).toBe(400);
  expect((await f.post(path, '{"event":"test_event"}', '0'.repeat(64))).status).toBe(400);
  expect(f.metrics).toEqual({ selects: 0, mutations: 0, changedRows: 0 });
  expect(f.lookup).not.toHaveBeenCalled();
});

it('admits only signed payment events and rejects a missing or exhausted gate before D1 or merchant lookup', async () => {
  const missing = await fixture({});
  expect((await missing.webhook()).status).toBe(503);
  expect(missing.metrics).toEqual({ selects: 0, mutations: 0, changedRows: 0 });
  expect(missing.lookup).not.toHaveBeenCalled();

  const permit = vi.fn(async (request: Request) => {
    expect(new URL(request.url).pathname).toBe('/lynk-ingress');
    expect(request.body).toBeNull();
    return new Response(null, { status: permit.mock.calls.length === 1 ? 204 : 429 });
  });
  const f = await fixture({ binding: { getByName: () => ({ fetch: permit }) } });
  expect((await f.post('/auth/lynk/webhook', '{"event":"test_event"}')).status).toBe(200);
  expect((await f.webhook(payload(), 'invalid')).status).toBe(403);
  expect(permit).not.toHaveBeenCalled();
  expect(f.metrics).toEqual({ selects: 0, mutations: 0, changedRows: 0 });
  expect((await f.webhook()).status).toBe(200);
  const saved = { ...f.metrics };
  expect((await f.webhook(payload(), undefined, 1)).status).toBe(429);
  expect(f.metrics).toEqual(saved);
  expect(f.lookup).toHaveBeenCalledTimes(1);
  expect(f.evidence()).toHaveLength(1);
});

it('requires provider PAID status and verifies block, currency, paid amount and minimum through the API', async () => {
  const f = await fixture();
  const event = payload();
  event.event = 'payment.expired';
  expect(await (await f.webhook(event)).json()).toEqual({ result: 'ignored' });
  expect(f.lookup).not.toHaveBeenCalled();
  f.order.status = 'PENDING';
  expect((await f.webhook()).status).toBe(503);
  f.order.status = 'PAID';
  f.order.items[0].block_id = 'wrong-product';
  expect(await (await f.webhook()).json()).toEqual({ result: 'ignored' });
  f.order.items[0].block_id = config.GT2_LYNK_BLOCK_ID;
  f.order.currency = 'USD';
  expect((await f.webhook()).status).toBe(403);
  f.order.currency = 'IDR';
  f.order.total = 58000;
  expect((await f.webhook()).status).toBe(403);
  f.order.total = 59000;
  event.event = 'payment.received';
  expect((await f.webhook({ ...event, data: { ...event.data, message_data: {
    ...event.data.message_data, totals: { grandTotal: 54600, customerPay: 0 },
  } } })).status).toBe(400);
  event.data.message_data.totals.customerPay = 58999;
  expect((await f.webhook(event)).status).toBe(403);
  f.order.items[0].quantity = 2;
  expect((await f.webhook()).status).toBe(403);
  expect(f.evidence()).toEqual([]);
});

it('replays the complete official Postman payment body without customerPay', async () => {
  // Source: https://documenter.getpostman.com/view/3211564/2sB2cVf2Kp — identity and reference values are synthetic.
  const raw = readFileSync(new URL('./lynk-postman-payment-received.json', import.meta.url), 'utf8');
  const { data } = JSON.parse(raw);
  const { refId, totals } = data.message_data;
  expect(totals).not.toHaveProperty('customerPay');
  const f = await fixture(undefined, {
    reference: refId, minimumIdr: '25000', unitPrice: 25000, orderTotal: 75000, buyerTotal: 75000,
  });
  const signed = signature(totals.grandTotal, refId, data.message_id);
  const send = (header: string) => f.post('/auth/lynk/webhook', raw, header);
  // The example's seller proceeds are Rp72.000, while the synthetic order bills Rp75.000.
  expect((await send(signature(75000, refId, data.message_id))).status).toBe(403);
  expect(f.lookup).not.toHaveBeenCalled();
  f.order.grand_total = 0;
  expect((await send(signed)).status).toBe(403);
  expect(f.evidence()).toEqual([]);
  f.order.grand_total = 75000;
  const result = await send(signed);
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ result: 'verified' });
  expect(f.lookup).toHaveBeenCalledTimes(2);
  expect(f.evidence()).toHaveLength(1);
});

it('acknowledges the Postman simulation only on the separate, time-limited route', async () => {
  const raw = readFileSync(new URL('./lynk-postman-payment-received.json', import.meta.url), 'utf8');
  const event = JSON.parse(raw);
  const { refId, totals } = event.data.message_data;
  const dummy = 'synthetic-test-header';
  const path = '/auth/lynk/test-url';
  const deadline = (seconds: number) => String(Math.floor(Date.now() / 1000) + seconds);
  const off = await fixture();
  expect((await off.post(path, raw, dummy)).status).toBe(404);

  const farFuture = await fixture(undefined, undefined, { GT2_LYNK_TEST_UNTIL: deadline(7200) });
  expect((await farFuture.post(path, raw, dummy)).status).toBe(404);

  const f = await fixture(undefined, {
    reference: refId, minimumIdr: '25000', unitPrice: 25000, orderTotal: 75000, buyerTotal: 75000,
  }, { GT2_LYNK_TEST_UNTIL: deadline(300) });
  const signed = signature(totals.grandTotal, refId, event.data.message_id);
  for (const header of [dummy, '0'.repeat(64), signed]) {
    const result = await f.post(path, raw, header);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ result: 'test' });
  }
  expect((await f.post(path, raw)).status).toBe(400);
  expect((await f.post(path, '{', dummy)).status).toBe(400);
  expect((await f.post(path, '{"event":"payment.received"}', dummy)).status).toBe(400);
  expect((await f.post(path + '/', raw, dummy)).status).toBe(404);
  expect((await f.post(path, raw, dummy, 0, 'https://other.pages.dev')).status).toBe(403);
  expect((await f.post('/auth/lynk/webhook', raw, dummy)).status).toBe(403);
  expect((await f.post('/auth/lynk/webhook', raw, '0'.repeat(64))).status).toBe(403);
  expect(f.lookup).not.toHaveBeenCalled();
  expect(f.metrics).toEqual({ selects: 0, mutations: 0, changedRows: 0 });

  const payment = await f.post('/auth/lynk/webhook', raw, signed);
  expect(payment.status).toBe(200);
  expect(await payment.json()).toEqual({ result: 'verified' });
  expect(f.lookup).toHaveBeenCalledTimes(1);
  expect(f.evidence()).toHaveLength(1);
  f.advance(301_000);
  expect((await f.post(path, raw, dummy)).status).toBe(404);
});

it('allows resend after lookup failure and deduplicates concurrent delivery and later message IDs', async () => {
  const f = await fixture();
  f.lookup.mockResolvedValueOnce(new Response('private failure', { status: 429 }));
  const failed = await f.webhook();
  expect(failed.status).toBe(503);
  expect(await failed.text()).not.toContain('private failure');
  expect(f.evidence()).toEqual([]);
  const replies = await Promise.all([f.webhook(), f.webhook(payload(), undefined, 1)]);
  expect(replies.map(reply => reply.status)).toEqual([200, 200]);
  expect(await Promise.all(replies.map(reply => reply.json()))).toEqual([{ result: 'verified' }, { result: 'verified' }]);
  expect(f.evidence()).toEqual([{ id: expect.stringMatching(/^[\w-]{43}$/) }]);
  expect(f.db.prepare('SELECT * FROM gt2_orders').all()).toEqual([]);
  f.lookup.mockClear();
  const replay = payload();
  replay.data.message_id = 'fixture-msg-resend';
  expect((await f.webhook(replay)).status).toBe(200);
  expect(f.lookup).not.toHaveBeenCalled();
});

it('records exactly one proof for Rp49.000 with a matching Order API block across webhook retries', async () => {
  const f = await fixture(undefined, {
    reference: orderId, minimumIdr: '49000', unitPrice: 49000, orderTotal: 49000, buyerTotal: 49000,
  });
  const event = payload({ grandTotal: 46500, customerPay: 49000 });
  const send = (isolate: number) => f.webhook(event, signature(46500, orderId, event.data.message_id), isolate);
  const first = await send(0);
  expect(first.status).toBe(200);
  expect(await first.json()).toEqual({ result: 'verified' });
  event.data.message_id = 'fixture-msg-49000-resent';
  const replay = await send(1);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual({ result: 'verified' });
  expect(f.lookup).toHaveBeenCalledTimes(1);
  expect(f.metrics.mutations).toBe(1);
  expect(f.evidence()).toHaveLength(1);
  expect(f.db.prepare('SELECT * FROM gt2_orders').all()).toEqual([]);
});

it('leaves no paid proof or entitlement for a full voucher and never infers the block from its display name', async () => {
  const f = await fixture(undefined, {
    reference: orderId, minimumIdr: '49000', unitPrice: 49000, orderTotal: 0, buyerTotal: 0,
  });
  const sign = signature(0, orderId, 'fixture-msg-1');
  expect((await f.webhook(payload({ grandTotal: 0, customerPay: 0 }), sign)).status).toBe(400);
  expect(f.lookup).not.toHaveBeenCalled();
  expect((await f.webhook(payload({ grandTotal: 0 }), sign)).status).toBe(403);
  f.order.items[0].block_id = null;
  const result = await f.webhook(payload({ grandTotal: 0 }), sign);
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ result: 'ignored' });
  expect(f.evidence()).toEqual([]);
  expect(f.db.prepare('SELECT * FROM gt2_orders').all()).toEqual([]);
});

it('binds a verified order to the owner-attested buyer and keeps withdrawal terminal across delivery replay', async () => {
  const f = await fixture();
  expect((await f.start()).status).toBe(403);
  expect((await f.webhook()).status).toBe(200);
  expect((await f.callback(await f.start(f.receipt('untrusted-webhook@example.com')))).headers.get('Location')).toBe('/?auth=license');
  const session = await f.callback(await f.start());
  expect(session.headers.get('Location')).toBe('/');
  const cookie = session.headers.getSetCookie().find(value => value.startsWith(SESSION + '='))!.split(';')[0];
  expect((await f.withdraw('refunded')).status).toBe(200);
  expect((await f.webhook()).status).toBe(200);
  const state = await f.handle(new Request(fixtureOrigin + '/auth/state', { headers: { Cookie: cookie } }));
  expect(await state.json()).toMatchObject({ authenticated: false });
  expect((await f.callback(await f.start())).headers.get('Location')).toBe('/?auth=license');
  expect(f.db.prepare('SELECT status FROM gt2_orders').all()).toEqual([{ status: 'refunded' }]);
});

it('keeps a pre-activation revocation terminal even when the paid event arrives later', async () => {
  const f = await fixture();
  expect((await f.withdraw('revoked')).status).toBe(200);
  expect((await f.webhook()).status).toBe(200);
  expect((await f.callback(await f.start())).headers.get('Location')).toBe('/?auth=license');
  expect(f.db.prepare('SELECT status FROM gt2_orders').all()).toEqual([{ status: 'revoked' }]);
});
