import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const origin = process.env.GT2_CUSTOMER_ORIGIN ?? 'https://gt2-commercial-fixture.pages.dev';
const artifact = new URL('../dist-layout4-hosted-commercial/', import.meta.url);
let unexpectedCalls = 0;
globalThis.fetch = () => { unexpectedCalls++; throw new Error('Unexpected network in offline smoke'); };
const { default: worker } = await import(new URL('_worker.js', artifact));
const post = (base, path, payload) => new Request(base + path, { method: 'POST',
  headers: { Origin: base, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1' },
  body: JSON.stringify(payload) });
let opened = false;
const db = { withSession() { opened = true; throw new Error('Admission must precede D1'); } };
const env = { GT2_AUTH_KEY: 'a'.repeat(43), GT2_AUTH_DB: db };
const start = () => post(origin, '/auth/start', { receipt: '' });
assert.equal((await worker.fetch(start(), env)).status, 503);
assert.equal((await worker.fetch(start(), {
  ...env, GT2_ADMISSION: { getByName: () => ({ fetch: () => new Response(null, { status: 429 }) }) },
})).status, 429);
const proxy = () => new Request(origin + '/auth/google/drive/v3/about?fields=user(permissionId,emailAddress)', {
  headers: { Cookie: '__Host-gt2-session=' + 'b'.repeat(43), 'X-GT2-CSRF': 'c'.repeat(43) },
});
assert.equal((await worker.fetch(proxy(), env)).status, 503);
assert.equal((await worker.fetch(proxy(), {
  ...env, GT2_ADMISSION: { getByName: () => ({ fetch: request => {
    assert.equal(new URL(request.url).pathname, '/proxy-ingress');
    assert.equal(request.body, null);
    return new Response(null, { status: 429 });
  } }) },
})).status, 429);
assert.equal(opened, false);
const test = (base) => post(base, '/auth/lynk/webhook', { event: 'test_event' });
const probe = await worker.fetch(test(origin), {});
assert.equal(probe.status, 200);
assert.deepEqual(await probe.json(), { result: 'test' });
assert.equal(probe.headers.has('set-cookie'), false);
assert.equal((await worker.fetch(test(origin.replace('https://', 'https://alias.')), {})).status, 403);
assert.deepEqual(JSON.parse(await readFile(new URL('_routes.json', artifact), 'utf8')), {
  version: 1, include: ['/auth/*'], exclude: [],
});
assert.doesNotMatch(await readFile(new URL('_worker.js', artifact), 'utf8'), /from ["']node:/);
assert.equal(unexpectedCalls, 0);
console.log('Offline commercial Worker smoke passed');
