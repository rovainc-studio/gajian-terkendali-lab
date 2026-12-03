import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const repo = process.cwd();
const require = createRequire(resolve(repo, 'package.json'));
const browserRequire = createRequire(resolve(process.env.GT_BROWSER_TOOLS, 'package.json'));
const { chromium } = browserRequire('playwright-core');
const { preview, createServer } = await import(pathToFileURL(require.resolve('vite')));
const root = await mkdtemp(join(tmpdir(), 'gt2-witness-'));
const ledger = join(root, 'private-witness');
const recovery = join(root, 'recovery-kit');
await Promise.all([mkdir(ledger, { mode: 0o700 }), mkdir(recovery, { mode: 0o700 })]);
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const hash = value => createHash('sha256').update(value).digest('hex');
const origin = 'http://localhost:5173';
const providerPath = '/_layout4_connected/fixture';
let server, moduleServer, browser;
const calls = [], outside = [], errors = [];
const writes = () => calls.filter(call => call.channel === 'writes').length;
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const status = (page, label) => page.getByRole('status').filter({ hasText: label }).waitFor();
const report = page => page.getByRole('region', { name: 'Laporan terverifikasi' });
const version = (page, head) => report(page).getByText('Sampai 1 Desember 2026 · versi ' + head, { exact: true }).waitFor();
const assertNoWrite = (before, label) => {
  const after = writes();
  assert.equal(after, before, label);
  console.log(label + ' | Sheets writes ' + before + ' -> ' + after);
};
const proofFile = version => String(version).padStart(4, '0') + '.json';

async function pinIdentity(raw) {
  await writeFile(join(recovery, 'identity.json'), raw, { mode: 0o600, flag: 'wx' });
  await writeFile(join(recovery, 'public-key.pem'), publicKey.export({ type: 'spki', format: 'pem' }), { mode: 0o600, flag: 'wx' });
}

async function latestFile(directory) {
  const files = (await readdir(directory)).filter(name => /^[0-9]{4}\.json$/.test(name)).sort();
  assert(files.length > 0, 'No authenticated witness available');
  return files.at(-1);
}

async function readWitness(directory = ledger, rawTarget) {
  const target = rawTarget ?? await readFile(join(recovery, 'identity.json'), 'utf8');
  const pinnedKey = await readFile(join(recovery, 'public-key.pem'), 'utf8');
  const name = await latestFile(directory);
  const envelope = JSON.parse(await readFile(join(directory, name), 'utf8'));
  assert(verify(null, Buffer.from(envelope.payload), pinnedKey, Buffer.from(envelope.signature, 'base64')), 'Invalid witness signature');
  const { targetDigest, proof } = JSON.parse(envelope.payload);
  assert.equal(targetDigest, hash(target), 'Witness belongs to another target');
  assert.equal(name, proofFile(proof.head.version));
  return proof;
}

function seal(proof, rawTarget, previousWitnessDigest = null) {
  const payload = JSON.stringify({ targetDigest: hash(rawTarget), previousWitnessDigest, proof });
  return JSON.stringify({ payload, signature: sign(null, Buffer.from(payload), privateKey).toString('base64') });
}

async function publish(proof, directory = ledger) {
  const rawTarget = await readFile(join(recovery, 'identity.json'), 'utf8');
  const target = JSON.parse(rawTarget);
  assert.equal(proof.binding.fileId, 'dummy-file-' + hash(target.fileId));
  assert.equal(proof.binding.datasetId, 'dummy-sheets-' + target.run);
  const files = await readdir(directory);
  let previousWitnessDigest = null;
  if (files.length) {
    const latest = await readWitness(directory);
    assert.equal(proof.head.version, latest.head.version + 1, 'Witness publication must be monotonic');
    previousWitnessDigest = latest.digest;
  } else assert.equal(proof.head.version, 0);
  await writeFile(join(directory, proofFile(proof.head.version)), seal(proof, rawTarget, previousWitnessDigest), { mode: 0o600, flag: 'wx' });
}

async function context() {
  const ctx = await browser.newContext();
  await ctx.route('**/*', route => {
    const req = route.request();
    if (new URL(req.url()).origin !== origin) {
      outside.push(req.url());
      return route.abort();
    }
    if (new URL(req.url()).pathname === providerPath) calls.push(req.postDataJSON());
    return route.continue();
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  const response = await page.goto(origin);
  assert.match(response.headers()['content-security-policy'], /connect-src 'self';/);
  await page.getByLabel('Saya menggunakan data fiktif dalam lingkup uji').check();
  await page.getByLabel('Simpan checkpoint dan pending dummy di browser ini').check();
  await click(page, 'Siapkan koneksi');
  await status(page, /Sesi siap/);
  return { ctx, page };
}

async function submit(page, kind, amount, fee = '0') {
  await page.getByLabel('Jenis transaksi', { exact: true }).selectOption(kind);
  await page.getByLabel('Rekening asal', { exact: true }).selectOption('ops');
  if (kind === 'transfer') await page.getByLabel('Rekening tujuan', { exact: true }).selectOption('save');
  await page.getByLabel('Nominal (Rp)', { exact: true }).fill(amount);
  if (kind !== 'income') await page.getByLabel('Biaya (Rp)', { exact: true }).fill(fee);
  await click(page, 'Simpan transaksi');
}

async function capture(page, expected) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(page, 'Unduh bukti terpisah')]);
  const proof = JSON.parse(await readFile(await file.path(), 'utf8'));
  assert.equal(proof.head.version, expected);
  return proof;
}

async function present(page, target, proof) {
  await page.getByLabel('Identitas workbook dummy', { exact: true }).fill(target);
  if (proof !== undefined) {
    await page.getByLabel('Bukti head tepercaya dari sumber terpisah', { exact: true }).fill(JSON.stringify(proof));
    await page.getByLabel('Saya memeriksa sumber dan versi bukti').check();
  }
}

async function totals(page, cash, savings) {
  for (const [key, value] of [['Saldo tercatat', cash], ['Dana simpanan', savings], ['Selisih', 'Rp0']]) {
    await report(page).getByText(key, { exact: true }).locator('..').getByText(value, { exact: true }).waitFor();
  }
}

async function assertLocked(page) {
  assert.equal(await page.getByRole('button', { name: 'Simpan transaksi', exact: true }).count(), 0);
}

try {
  server = await preview({ configFile: resolve(repo, 'vite.layout4-connected.config.ts'), mode: 'production' });
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const a = await context();
  await click(a.page, 'Buat satu workbook dummy');
  await version(a.page, 0);
  const target = await a.page.getByLabel(/Identitas workbook dummy untuk dipindahkan/).inputValue();
  await pinIdentity(target);
  await publish(await capture(a.page, 0));
  await submit(a.page, 'income', '1000');
  await version(a.page, 1);
  await publish(await capture(a.page, 1));
  await submit(a.page, 'expense', '400', '20');
  await version(a.page, 2);
  const head2 = await capture(a.page, 2);
  await publish(head2);

  let ack = false, pause = true;
  let reached, release;
  const held = new Promise(resolve => { reached = resolve; });
  const resume = new Promise(resolve => { release = resolve; });
  a.page.on('response', response => {
    if (new URL(response.url()).pathname !== providerPath) return;
    if (response.request().postDataJSON().channel === 'writes') ack = response.status() === 200;
  });
  const intercept = async route => {
    const data = route.request().postDataJSON();
    if (data.channel === 'reads' && ack && pause) {
      pause = false;
      reached();
      await resume;
      await route.fallback();
    } else await route.fallback();
  };
  await a.page.route('**' + providerPath, intercept);
  await submit(a.page, 'transfer', '250', '10');
  await Promise.race([held, new Promise((_, fail) => setTimeout(() => fail(new Error('Readback never reached')), 10000).unref())]);
  try {
    assert(ack);
    assert.equal((await readWitness()).head.version, 2);
    assert(await a.page.getByRole('button', { name: 'Unduh bukti terpisah', exact: true }).isDisabled());
    console.log('ACK HTTP 200, readback held | witness still head 2 | export disabled');
  } finally { release(); }
  await version(a.page, 3);
  await totals(a.page, 'Rp980.570', 'Rp80.250');
  const head3 = await capture(a.page, 3);
  await publish(head3);
  await assert.rejects(publish(head2), /monotonic/);
  console.log('Head 3 published only after verified readback + export; source rejected republishing head 2');
  assert.equal(writes(), 4);
  await browser.close();

  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  const b = await context();
  const independentTarget = await readFile(join(recovery, 'identity.json'), 'utf8');
  const latest = await readWitness();
  await present(b.page, independentTarget, latest);
  const recoveryWrites = writes();
  await click(b.page, 'Buka checkpoint tersimpan');
  await status(b.page, /Checkpoint hilang/);
  await assertLocked(b.page);
  await click(b.page, 'Pasangkan dengan bukti');
  await version(b.page, 3);
  await totals(b.page, 'Rp980.570', 'Rp80.250');
  const pairedTarget = await b.page.getByLabel(/Identitas workbook dummy untuk dipindahkan/).inputValue();
  assert.deepEqual(JSON.parse(pairedTarget), JSON.parse(independentTarget));
  assert.deepEqual(await capture(b.page, 3), latest);
  assertNoWrite(recoveryWrites, 'A browser closed; clean B paired exact target and head 3, cash Rp980.570, savings Rp80.250, delta Rp0');

  async function rejectInUi(label, proof, expected) {
    const { ctx, page } = await context();
    const before = writes();
    try {
      await present(page, independentTarget, proof);
      await click(page, 'Pasangkan dengan bukti');
      await status(page, expected);
      await assertLocked(page);
      assertNoWrite(before, label);
    } finally { await ctx.close(); }
  }

  await rejectInUi('Stale head 2 rejected at workbook head 3', head2, /Head atau guard/);
  const fake = structuredClone(head3);
  fake.head.state = 'f'.repeat(64);
  const corrupt = join(root, 'corrupt');
  await mkdir(corrupt, { mode: 0o700 });
  const corrupted = JSON.parse(await readFile(join(ledger, proofFile(3)), 'utf8'));
  const payload = JSON.parse(corrupted.payload);
  payload.proof = fake;
  corrupted.payload = JSON.stringify(payload);
  await writeFile(join(corrupt, proofFile(3)), JSON.stringify(corrupted), { mode: 0o600 });
  await assert.rejects(readWitness(corrupt), /Invalid witness signature/);
  await rejectInUi('Tampered proof rejected by signature; direct paste also rejected', fake, /Bukti head|tidak sah/);

  const other = join(root, 'other');
  await mkdir(other, { mode: 0o700 });
  const otherTarget = JSON.stringify({ ...JSON.parse(independentTarget), fileId: 'dummy-other-workbook' });
  const { proofFor } = await (moduleServer = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false } }))
    .ssrLoadModule('/engineering/layout4/wire.ts');
  const otherProof = proofFor({ ...head3.binding, fileId: 'dummy-file-' + hash('dummy-other-workbook') }, head3.head);
  await writeFile(join(other, proofFile(3)), seal(otherProof, otherTarget), { mode: 0o600 });
  await assert.rejects(readWitness(other), /another target/);
  await rejectInUi('Proof for other target rejected by source and direct paste', otherProof, /Bukti head|tidak sah/);

  const empty = join(root, 'empty');
  await mkdir(empty, { mode: 0o700 });
  await assert.rejects(readWitness(empty), /No authenticated witness/);
  await assert.rejects(readWitness(join(root, 'unavailable')), { code: 'ENOENT' });
  const c = await context();
  const beforeMissing = writes();
  await present(c.page, independentTarget, undefined);
  assert(await c.page.getByRole('button', { name: 'Pasangkan dengan bukti', exact: true }).isDisabled());
  await assertLocked(c.page);
  assertNoWrite(beforeMissing, 'Missing or unavailable source prevents pairing and transaction access');
  await c.ctx.close();

  await submit(b.page, 'expense', '200');
  await version(b.page, 4);
  await totals(b.page, 'Rp980.370', 'Rp80.250');
  assert.equal(writes(), 5);
  assert.equal((await readWitness()).head.version, 3);
  await b.ctx.close();
  await rejectInUi('Writer lost after verified head 4 before publishing; source head 3 refuses pairing', await readWitness(), /Head atau guard/);
  assert.deepEqual(outside, []);
  assert.deepEqual(errors, []);

  const { start, post, expense, binding, clock } = await moduleServer.ssrLoadModule('/tests/layout4/fixtures.ts');
  const { Layout4, MemoryDevice, restoreLayout4 } = await moduleServer.ssrLoadModule('/engineering/layout4/client.ts');
  const source = await start();
  await source.commit(post(source, 'rollback-old', expense('100')));
  const first = await source.currentWitness();
  const oldArchive = await source.exportArchive();
  await source.commit(post(source, 'rollback-new', expense('200')));
  const second = await source.currentWitness();
  const rolledBack = await restoreLayout4(binding, oldArchive, first, clock);
  let rollbackWrites = 0;
  const readOnly = {
    binding, read: plan => rolledBack.workbook.read(plan),
    atomic: () => { rollbackWrites++; throw new Error('Pairing attempted a write'); },
    exportRaw: () => rolledBack.workbook.exportRaw(),
  };
  const fullLedger = join(root, 'rollback-control-full');
  const rolledLedger = join(root, 'rollback-control-old');
  await Promise.all([mkdir(fullLedger, { mode: 0o700 }), mkdir(rolledLedger, { mode: 0o700 })]);
  const rollbackTarget = JSON.stringify(binding);
  for (const directory of [fullLedger, rolledLedger]) {
    await writeFile(join(directory, proofFile(1)), seal(first, rollbackTarget), { mode: 0o600 });
  }
  await writeFile(join(fullLedger, proofFile(2)), seal(second, rollbackTarget, first.digest), { mode: 0o600 });
  const newest = await readWitness(fullLedger, rollbackTarget);
  const replayed = await readWitness(rolledLedger, rollbackTarget);
  await assert.rejects(new Layout4(readOnly, new MemoryDevice(), clock).pair(newest), /Head atau guard/);
  const paired = await new Layout4(readOnly, new MemoryDevice(), clock).pair(replayed);
  assert.equal(paired.tracked, '979877');
  assert.equal(paired.difference, '0');
  assert.equal((await source.open()).tracked, '979654');
  assert.equal(rollbackWrites, 0);
  console.log('Rollback control | newer trusted head 2 rejects old workbook; old workbook + old valid witness accepts head 1, Rp979.877 vs newer Rp979.654 | writes 0 -> 0');
  console.log('PASS | Connected fixture only; outbound requests 0; sheets fixture writes 5 total (1 provisioning + 4 transactions)');
} finally {
  await browser?.close();
  await moduleServer?.close();
  if (server) await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
  await rm(root, { recursive: true, force: true });
}
