import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import { mkdtemp, mkdir, open, readFile, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';

const repo = process.cwd();
const req = createRequire(resolve(repo, 'package.json'));
const { createServer } = await import(pathToFileURL(req.resolve('vite')));
const digest = s => createHash('sha256').update(s).digest('hex');
const modules = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false } });
const load = path => modules.ssrLoadModule(path);
const [{ Layout4, MemoryDevice }, { RestProofWorkbook }, { readbackPlan, verifyReadback, verifyTrusted },
  { encode, encodeEqual }, { projection }, { RUN, OWNER, SheetsProvider }, { clock, opening, expense, income, transfer }] =
  await Promise.all([
    load('/engineering/layout4/client.ts'), load('/engineering/layout4/sheets-proof/workbook.ts'),
    load('/engineering/layout4/journal.ts'), load('/engineering/layout4/wire.ts'), load('/engineering/layout4/finance.ts'),
    load('/layout4-daily-rest/provider-fixture.ts'), load('/tests/layout4/fixtures.ts'),
  ]);

const withExpense = (client, id, amount, fee = '0') => ({
  ...client.stamp(id), kind: 'post', payload: { ...expense(amount), fee },
});
const writeCount = provider => provider.calls.filter(call => call.channel === 'writes').length;
const savings = result => result.accounts.find(row => row.id === 'save').amount;
function totals(result, expected) {
  assert.equal(result.tracked, expected);
  assert.equal(savings(result), '80250');
  assert.equal(result.difference, '0');
}
function event(label, data) { console.log(JSON.stringify({ label, ...data })); }

async function writer() {
  const waiting = new Map();
  let next = 0;
  parentPort.on('message', ({ sequence, response, error }) => {
    const complete = waiting.get(sequence);
    waiting.delete(sequence);
    if (error) complete.reject(new Error(error));
    else complete.resolve(response);
  });
  const rpc = (action, payload) => new Promise((resolve, reject) => {
    const sequence = ++next;
    waiting.set(sequence, { resolve, reject });
    parentPort.postMessage({ sequence, action, payload });
  });
  const initial = await RestProofWorkbook.create(RUN, opening, call => rpc('fixture', call), OWNER);
  const { witness, ...target } = initial.invitation;
  const book = initial.workbook;
  let escrowNext = false;
  const channel = {
    binding: book.binding,
    read: plan => book.read(plan),
    preflight: (plan, raw) => book.preflight(plan, raw),
    exportRaw: () => book.exportRaw(),
    async atomic(raw, fault) {
      if (escrowNext) await rpc('escrow', raw);
      await book.atomic(raw, fault);
    },
  };
  const a = new Layout4(channel, new MemoryDevice(), clock);
  await a.pair(witness);
  await a.commit({ ...a.stamp('lab-income'), kind: 'post', payload: income('1000') });
  await a.commit(withExpense(a, 'lab-expense', '400', '20'));
  await a.commit({ ...a.stamp('lab-transfer'), kind: 'post', payload: { ...transfer('250'), fee: '10' } });
  const head3 = await a.currentWitness();
  totals(await a.open(), '980570');
  await rpc('checkpoint3', { target, head3 });
  escrowNext = true;
  const head4 = await a.commit(withExpense(a, 'lab-gap-expense', '200'));
  assert.equal(head4.proof.head.version, 4);
  totals(head4.projection, '980370');
  parentPort.postMessage({ action: 'confirmed', payload: {
    version: head4.proof.head.version, digest: head4.proof.digest, cash: head4.projection.tracked,
    savings: savings(head4.projection), delta: head4.projection.difference,
  } });
}

async function save(directory, name, value) {
  const file = await open(join(directory, name), 'wx', 0o600);
  try { await file.writeFile(value, 'utf8'); await file.sync(); } finally { await file.close(); }
  const handle = await open(directory, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

async function main() {
  const root = await mkdtemp(join(tmpdir(), 'gt2-head4-'));
  let a;
  try {
    const kit = join(root, 'kit');
    const vault = join(root, 'candidate');
    const publication = join(root, 'published');
    for (const dir of [kit, vault, publication]) await mkdir(dir, { mode: 0o700 });
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    await save(kit, 'pinned.pem', publicKey.export({ type: 'spki', format: 'pem' }));
    const wrap = (kind, data) => {
      const payload = JSON.stringify({ kind, ...data });
      return JSON.stringify({ payload, signature: sign(null, Buffer.from(payload), privateKey).toString('base64') });
    };
    async function unwrap(raw, kind) {
      const { payload, signature } = JSON.parse(raw);
      assert(verify(null, Buffer.from(payload), await readFile(join(kit, 'pinned.pem')), Buffer.from(signature, 'base64')),
        'Envelope signature invalid');
      const item = JSON.parse(payload);
      assert.equal(item.kind, kind);
      return item;
    }

    const fixture = new SheetsProvider();
    let mark3, staged, acknowledged4 = false;
    a = new Worker(new URL(import.meta.url));
    const confirmed = await new Promise((done, fail) => {
      a.once('error', fail);
      a.once('exit', code => fail(new Error('Writer exited before confirming: ' + code)));
      a.on('message', async ({ sequence, action, payload }) => {
        try {
          if (action === 'confirmed') { done(payload); return; }
          let response;
          if (action === 'fixture') {
            const isFourthMutation = payload.channel === 'writes' && writeCount(fixture) === 4;
            if (isFourthMutation) {
              assert(staged, 'Escrow must acknowledge disk sync before write 4');
              const actual = JSON.parse(payload.body);
              assert.equal(actual.requests.at(-1).createDeveloperMetadata.developerMetadata.metadataId, 5);
            }
            response = await fixture.send(payload);
            if (isFourthMutation) acknowledged4 = true;
          } else if (action === 'checkpoint3') {
            assert.equal(writeCount(fixture), 4);
            assert.equal(payload.head3.head.version, 3);
            const rawTarget = JSON.stringify(payload.target);
            await save(kit, 'identity.json', rawTarget);
            mark3 = { targetHash: digest(rawTarget), proof: payload.head3 };
            await save(publication, 'head3.json', wrap('published', mark3));
          } else if (action === 'escrow') {
            assert.equal(writeCount(fixture), 4);
            const batch = JSON.parse(payload);
            assert.equal(batch.proof.head.version, 4);
            assert.equal(batch.previous, mark3.proof.digest);
            assert(encodeEqual(batch.proof.binding, mark3.proof.binding));
            staged = wrap('candidate', { targetHash: mark3.targetHash, prior: mark3.proof.digest,
              author: 'fixture-writer-A', raw: payload });
            await save(vault, 'candidate.json', staged);
            event('Candidate persisted before write', { published: 3, candidate: 4, sheetsWrites: 4, rawSha256: digest(payload) });
          } else throw new Error('Unexpected writer message');
          a.postMessage({ sequence, response });
        } catch (error) { fail(error); }
      });
    });
    assert(acknowledged4);
    assert.equal(writeCount(fixture), 5);
    assert.equal(confirmed.version, 4);
    await a.terminate();
    a = undefined;
    assert.deepEqual(await readdir(publication), ['head3.json']);
    event('A terminated after verified readback, before publication', { ...confirmed, published: 3, sheetsWrites: 5 });

    const kitTarget = await readFile(join(kit, 'identity.json'), 'utf8');
    const target = JSON.parse(kitTarget);
    const trusted = await unwrap(await readFile(join(publication, 'head3.json'), 'utf8'), 'published');
    assert.equal(trusted.targetHash, digest(kitTarget));
    verifyTrusted(trusted.proof.binding, trusted.proof);
    let blockedWriteAttempts = 0;
    let providerReads = 0;
    async function readOnly(call, provider) {
      const route = new URL(call.url).pathname;
      const allowedDrive = call.channel === 'drive' && call.body === undefined &&
        (route === '/drive/v3/about' || route === '/drive/v3/files/' + target.fileId || route === '/drive/v3/files/' + target.fileId + '/permissions');
      const allowedSheets = call.channel === 'reads' && route === '/v4/spreadsheets/' + target.fileId + ':getByDataFilter';
      if (!allowedDrive && !allowedSheets) { blockedWriteAttempts++; throw new Error('Recovery rejects non-read operation'); }
      providerReads++;
      return provider.send(call);
    }

    async function recover(provider, loadCandidate, publishInto) {
      const item = await unwrap(await loadCandidate(), 'candidate');
      assert.equal(item.targetHash, trusted.targetHash, 'Candidate targets another workbook');
      assert.equal(item.prior, trusted.proof.digest, 'Candidate does not bind to published head 3');
      assert.equal(item.author, 'fixture-writer-A');
      const batch = JSON.parse(item.raw);
      assert.equal(item.raw, encode(batch), 'Candidate bytes are not canonical');
      assert.equal(batch.previous, trusted.proof.digest);
      assert.equal(batch.proof.head.version, trusted.proof.head.version + 1);
      assert.equal(JSON.parse(batch.record).intent.expectedVersion, trusted.proof.head.version);
      verifyTrusted(trusted.proof.binding, batch.proof);
      const book = await RestProofWorkbook.join({ ...target, witness: trusted.proof }, call => readOnly(call, provider), OWNER);
      assert(encodeEqual(book.binding, trusted.proof.binding));
      const state = verifyReadback(book.binding, batch, await book.read(readbackPlan(batch)));
      const result = projection(state);
      totals(result, '980370');
      const entry = { targetHash: trusted.targetHash, previous: trusted.proof.digest, proof: batch.proof };
      let published = true;
      try { await save(publishInto, 'head4.json', wrap('published', entry)); }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const existing = await unwrap(await readFile(join(publishInto, 'head4.json'), 'utf8'), 'published');
        assert(encodeEqual({ kind: 'published', ...entry }, existing), 'Conflicting published witness');
        published = false;
      }
      return { proof: batch.proof, result, published };
    }

    const fromVault = () => readFile(join(vault, 'candidate.json'), 'utf8');
    const before = writeCount(fixture);
    const checked = await recover(fixture, fromVault, publication);
    assert.equal(checked.proof.digest, confirmed.digest);
    assert(checked.published);
    const repeated = await recover(fixture, fromVault, publication);
    assert(!repeated.published);
    assert.deepEqual((await readdir(publication)).sort(), ['head3.json', 'head4.json']);
    const issued = await unwrap(await readFile(join(publication, 'head4.json'), 'utf8'), 'published');
    const pairBook = await RestProofWorkbook.join({ ...target, witness: issued.proof }, call => readOnly(call, fixture), OWNER);
    const replacement = new Layout4(pairBook, new MemoryDevice(), clock);
    totals(await replacement.pair(issued.proof), '980370');
    assert.equal(replacement.witness().head.version, 4);
    assert.equal(writeCount(fixture), before);
    event('Recovery + idempotent replay + normal pairing', { published: 4, publicationsOf4: 1,
      identity: 'matched', cash: checked.result.tracked, savings: savings(checked.result), delta: checked.result.difference,
      writes: [before, writeCount(fixture)], providerReads });

    async function cloneAt(writeLimit) {
      const copy = new SheetsProvider();
      let writes = 0;
      for (const call of fixture.calls) {
        if (call.channel === 'drive' && call.body !== undefined) await copy.send(call);
        if (call.channel === 'writes' && writes++ < writeLimit) await copy.send(call);
      }
      return copy;
    }
    async function negative(name, provider, readCandidate, reason) {
      const dest = join(root, 'negative-' + name);
      await mkdir(dest, { mode: 0o700 });
      const before = writeCount(provider);
      const reads = providerReads;
      await assert.rejects(recover(provider, readCandidate, dest), reason);
      assert.deepEqual(await readdir(dest), []);
      assert.equal(writeCount(provider), before);
      event(name, { published4: false, writes: [before, writeCount(provider)], providerReads: providerReads - reads });
    }

    await negative('head3-only-candidate-missing', fixture, () => readFile(join(vault, 'missing.json'), 'utf8'), { code: 'ENOENT' });
    const edited = JSON.parse(staged);
    edited.payload = edited.payload.replace('lab-gap-expense', 'replacement-id');
    assert.notEqual(edited.payload, JSON.parse(staged).payload);
    await negative('candidate-tampered', fixture, async () => JSON.stringify(edited), /signature invalid/);
    const right = await unwrap(staged, 'candidate');
    const foreign = wrap('candidate', { ...right, targetHash: digest('different workbook') });
    await negative('signed-candidate-other-workbook', fixture, async () => foreign, /another workbook/);

    const old = await cloneAt(4);
    await negative('workbook-still-head3-or-rolled-back', old, fromVault, /Head atau guard/);
    const rival = await cloneAt(4);
    const rivalBook = await RestProofWorkbook.join({ ...target, witness: trusted.proof }, rival.send, OWNER);
    const rivalClient = new Layout4(rivalBook, new MemoryDevice(), clock);
    await rivalClient.pair(trusted.proof);
    const divergent = await rivalClient.commit(withExpense(rivalClient, 'fixture-rival-head4', '250'));
    assert.equal(divergent.proof.head.version, 4);
    assert.notEqual(divergent.proof.digest, checked.proof.digest);
    await negative('workbook-different-head4', rival, fromVault, /Head atau guard/);
    const brokenReceipt = await cloneAt(5);
    brokenReceipt.tamper('record/4', { userEnteredValue: { stringValue: 'changed fixture receipt' } });
    await negative('record-corrupt-with-head4-retained', brokenReceipt, fromVault, /Jurnal aktif|Sel|Baca balik/i);
    assert.equal(blockedWriteAttempts, 0);
    event('PASS fixture-only', { blockedWriteAttempts, googleNetworkCalls: 0, productFilesChanged: 0 });
  } finally {
    await a?.terminate();
    await rm(root, { recursive: true, force: true });
  }
}

try {
  if (isMainThread) await main();
  else await writer();
} finally {
  await modules.close();
}
