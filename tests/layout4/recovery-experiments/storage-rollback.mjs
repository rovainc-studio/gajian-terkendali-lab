import assert from 'node:assert/strict';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, verify } from 'node:crypto';
import { cp, mkdir, mkdtemp, open, readFile, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

if (isMainThread) process.umask(0o077);
globalThis.fetch = () => { throw new Error('Fixture forbids network fetch'); };
const { createServer } = await import(pathToFileURL(createRequire(resolve('package.json')).resolve('vite')));
const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false } });
const [{ Layout4, MemoryDevice }, { RestProofWorkbook }, { readbackPlan, verifyReadback, verifyTrusted },
  { encode, encodeEqual }, { projection }, { RUN, OWNER, SheetsProvider },
  { clock, opening, expense, income, transfer }] = await Promise.all([
  '/engineering/layout4/client.ts', '/engineering/layout4/sheets-proof/workbook.ts',
  '/engineering/layout4/journal.ts', '/engineering/layout4/wire.ts', '/engineering/layout4/finance.ts',
  '/layout4-daily-rest/provider-fixture.ts', '/tests/layout4/fixtures.ts',
].map(path => server.ssrLoadModule(path)));

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const publicPem = key => key.export({ type: 'spki', format: 'pem' });
const privatePem = key => key.export({ type: 'pkcs8', format: 'pem' });
const fingerprint = key => digest(createPublicKey(key).export({ type: 'spki', format: 'der' }));
function seal(key, kind, fields) {
  const payload = JSON.stringify({ kind, ...fields });
  return JSON.stringify({ payload, sig: sign(null, Buffer.from(payload), key).toString('base64') });
}
function unseal(key, kind, raw) {
  const { payload, sig } = JSON.parse(raw);
  assert(verify(null, Buffer.from(payload), key, Buffer.from(sig, 'base64')), kind + ' signature rejected');
  const entry = JSON.parse(payload);
  assert.equal(entry.kind, kind);
  return entry;
}
async function save(path, raw) {
  const file = await open(path, 'wx', 0o600);
  try { await file.writeFile(raw); await file.sync(); } finally { await file.close(); }
  const dir = await open(resolve(path, '..'), 'r');
  try { await dir.sync(); } finally { await dir.close(); }
}
const read = path => readFile(path, 'utf8');
const ref = (proof, raw) => ({ version: proof.head.version, head: proof.digest, bytes: digest(raw) });
const keyId = pub => ({ generation: 1, fingerprint: fingerprint(pub) });
const totals = state => ({ cash: state.tracked, savings: state.accounts.find(row => row.id === 'save').amount,
  delta: state.difference });
const oracle = version => ({ cash: version === 4 ? '980370' : '980570', savings: '80250', delta: '0' });
const event = (scenario, data) => console.log(JSON.stringify({ scenario, ...data }));
const spend = (client, id, amount, fee = '0') => ({ ...client.stamp(id), kind: 'post',
  payload: { ...expense(amount), fee } });
const count = provider => provider.calls.filter(call => call.channel === 'writes').length;

function makeRpc() {
  let sequence = 0;
  const pending = new Map();
  parentPort.on('message', ({ id, value, error }) => {
    const { done, fail } = pending.get(id);
    pending.delete(id);
    if (error) fail(new Error(error));
    else done(value);
  });
  return (type, data) => new Promise((done, fail) => {
    const id = ++sequence;
    pending.set(id, { done, fail });
    parentPort.postMessage({ id, type, data });
  });
}

async function writer(rpc) {
  const signing = createPrivateKey(await read(workerData.signingPath));
  const initial = await RestProofWorkbook.create(RUN, opening, call => rpc('workbook', call), OWNER);
  const { witness, ...target } = initial.invitation;
  const identity = JSON.stringify(target);
  const key = keyId(publicPem(createPublicKey(signing)));
  const targetHash = digest(identity);
  const candidate = raw => seal(signing, 'candidate', {
    target: targetHash, key, prior: JSON.parse(raw).previous, raw,
  });
  const publication = proof => seal(signing, 'publication', { target: targetHash, key, proof });
  const book = initial.workbook;
  let capture;
  const client = new Layout4({
    binding: book.binding, read: plan => book.read(plan),
    preflight: (plan, raw) => book.preflight(plan, raw), exportRaw: () => book.exportRaw(),
    async atomic(raw, fault) {
      if (capture) await rpc(capture, candidate(raw));
      await book.atomic(raw, fault);
    },
  }, new MemoryDevice(), clock);
  await client.pair(witness);
  await client.commit({ ...client.stamp('lab-income'), kind: 'post', payload: income('1000') });
  const head2 = await client.commit(spend(client, 'lab-expense', '400', '20'));
  capture = 'candidate3';
  const head3 = await client.commit({ ...client.stamp('lab-transfer'), kind: 'post',
    payload: { ...transfer('250'), fee: '10' } });
  assert.deepEqual(totals(head3.projection), oracle(3));
  await rpc('atHead3', { identity, published: publication(head3.proof), priorPublished: publication(head2.proof) });
  capture = 'candidate4';
  const head4 = await client.commit(spend(client, 'lab-gap-expense', '200'));
  assert.deepEqual(totals(head4.projection), oracle(4));
  await rpc('writerConfirmed', { head: head4.proof.digest, totals: totals(head4.projection) });
}

async function chooseReplica(paths, name, check, rejected) {
  for (const location of paths) {
    try {
      const raw = await read(join(location.dir, name));
      return { item: check(raw), source: location.name };
    } catch (error) {
      rejected.push({ name, source: location.name, error: (error.code === 'ENOENT' ? error.code : error.message).split('\n')[0] });
    }
  }
  throw new Error('No current replica for ' + name);
}

async function recover(rpc) {
  const { paths, keyPath, ledgerPin, hostPath } = workerData;
  const evidence = { rejected: [], oldSignatureValid: false, batchVerified: false, published: false };
  let nonce;
  function confirmed(raw) {
    const state = unseal(ledgerPin, 'ledger-response', raw);
    assert.equal(state.nonce, nonce, 'Ledger response nonce mismatch');
    assert(Number.isSafeInteger(state.seq) && state.seq > 0);
    return state;
  }
  try {
    nonce = randomUUID();
    const ledger = confirmed(await rpc('latest', nonce));
    evidence.ledger = { seq: ledger.seq, key: ledger.key, candidate: ledger.candidate, published: ledger.published };
    const kit = await chooseReplica(paths.kit, 'kit.json', raw => {
      const item = JSON.parse(raw);
      assert.equal(digest(item.identity), ledger.target, 'Workbook kit does not match ledger');
      assert.deepEqual(keyId(item.pin), ledger.key, 'Signing pin does not match ledger');
      return item;
    }, evidence.rejected);
    const target = JSON.parse(kit.item.identity);
    const decode = (kind, raw, expected) => {
      const item = unseal(kit.item.pin, kind, raw);
      assert.equal(item.target, ledger.target);
      assert.deepEqual(item.key, ledger.key);
      const proof = kind === 'candidate' ? JSON.parse(item.raw).proof : item.proof;
      assert(encodeEqual(ref(proof, raw), expected), 'Signed replica does not match current ledger reference');
      verifyTrusted(proof.binding, proof);
      return item;
    };
    const published = await chooseReplica(paths.publication, 'publication.json',
      raw => decode('publication', raw, ledger.published), evidence.rejected);
    evidence.oldSignatureValid = true;
    evidence.verifiedPublication = published.item.proof.head.version;
    evidence.publicationSource = published.source;
    // Verify the currently referenced candidate even in the old matching-workbook control.
    const candidate = await chooseReplica(paths.candidate, 'candidate.json',
      raw => decode('candidate', raw, ledger.candidate), evidence.rejected);
    evidence.candidateSource = candidate.source;
    evidence.kitSource = kit.source;
    const prior = published.item.proof;
    const batch = JSON.parse(candidate.item.raw);
    assert.equal(candidate.item.raw, encode(batch), 'Candidate bytes are not canonical');
    assert.equal(candidate.item.prior, batch.previous);
    let proof = prior;
    const readOnly = call => rpc('workbook', call);
    if (ledger.candidate.version === ledger.published.version + 1) {
      assert.equal(batch.previous, prior.digest);
      assert.equal(JSON.parse(batch.record).intent.expectedVersion, prior.head.version);
      const book = await RestProofWorkbook.join({ ...target, witness: prior }, readOnly, OWNER);
      assert(encodeEqual(book.binding, batch.proof.binding));
      const result = projection(verifyReadback(book.binding, batch, await book.read(readbackPlan(batch))));
      evidence.batchVerified = true;
      evidence.batchTotals = totals(result);
      assert.deepEqual(evidence.batchTotals, oracle(4));
      await save(hostPath, JSON.stringify({ proof: batch.proof, totals: evidence.batchTotals }));
      const privateKey = createPrivateKey(await read(keyPath));
      assert.equal(fingerprint(privateKey), ledger.key.fingerprint, 'Recovery signing key fingerprint mismatch');
      const raw = seal(privateKey, 'publication', { target: ledger.target, key: ledger.key, proof: batch.proof });
      nonce = randomUUID();
      const receipt = confirmed(await rpc('publish', { expectedSeq: ledger.seq, nonce, raw }));
      assert.deepEqual(receipt.published, ref(batch.proof, raw));
      proof = decode('publication', raw, receipt.published).proof;
      evidence.published = receipt.appended;
    } else {
      assert.equal(ledger.candidate.version, ledger.published.version);
      assert(encodeEqual(batch.proof, prior), 'Candidate does not match published head');
      // Verify the exact referenced batch on repeat too. An older, coordinated snapshot can also pass.
      const book = await RestProofWorkbook.join({ ...target, witness: prior }, readOnly, OWNER);
      assert(encodeEqual(book.binding, batch.proof.binding));
      verifyReadback(book.binding, batch, await book.read(readbackPlan(batch)));
      evidence.batchVerified = true;
    }
    const pairBook = await RestProofWorkbook.join({ ...target, witness: proof }, readOnly, OWNER);
    const client = new Layout4(pairBook, new MemoryDevice(), clock);
    evidence.pairTotals = totals(await client.pair(proof));
    evidence.paired = client.witness().head.version;
    assert.deepEqual(evidence.pairTotals, oracle(evidence.paired));
    await rpc('recoveryResult', evidence);
  } catch (error) {
    await rpc('recoveryResult', { ...evidence, error: (error.code === 'ENOENT' ? error.code : error.message).split('\n')[0] });
  }
}

function accessLedger(path, operation) {
  const store = new DatabaseSync(path, { readOnly: operation === undefined, enableForeignKeyConstraints: true });
  try {
    if (!operation) return JSON.parse(store.prepare('SELECT state FROM ledger ORDER BY seq DESC LIMIT 1').get().state);
    store.exec('PRAGMA synchronous = FULL; BEGIN IMMEDIATE');
    const insert = state => store.prepare('INSERT INTO ledger (seq, state) VALUES (?, ?)').run(state.seq, JSON.stringify(state));
    const latest = () => JSON.parse(store.prepare('SELECT state FROM ledger ORDER BY seq DESC LIMIT 1').get().state);
    const value = operation(store, insert, latest);
    store.exec('COMMIT');
    return value;
  } finally { store.close(); }
}

async function worker(data, handler) {
  const child = new Worker(new URL(import.meta.url), { workerData: data });
  try {
    return await new Promise((done, fail) => {
      child.once('error', fail);
      child.once('exit', code => fail(new Error('Host exited before result: ' + code)));
      child.on('message', async ({ id, type, data: request }) => {
        try {
          const reply = await handler(type, request);
          if (reply?.stopHost) { done(reply.value); return; }
          child.postMessage({ id, value: reply });
        } catch (error) {
          if (type === 'workbook' || type === 'latest' || type === 'publish') {
            child.postMessage({ id, error: error.message });
          } else fail(error);
        }
      });
    });
  } finally { await child.terminate(); }
}

async function main() {
  const root = await mkdtemp(join(tmpdir(), 'gt2-recovery-domains-'));
  const dir = name => join(root, name);
  const primary = dir('ordinary-primary');
  const copies = { kit: dir('kit-backup'), candidate: dir('candidate-backup'), publication: dir('publication-backup') };
  const keyBackup = dir('signer-backup');
  const writerHome = dir('writer-host');
  const authority = dir('monotonic-service');
  const older = dir('older-ordinary-snapshot');
  const olderCopies = { kit: dir('older-kit-backup'), candidate: dir('older-candidate-backup'),
    publication: dir('older-publication-backup') };
  const olderKeyBackup = dir('older-key-backup');
  const ledgerPath = join(authority, 'current.db');
  const olderLedgerPath = join(authority, 'snapshot-at-3.db');
  const fixture = new SheetsProvider();
  const storeNames = { kit: 'kit.json', candidate: 'candidate.json', publication: 'publication.json' };
  const stopped = value => ({ stopHost: true, value });
  let workbook3, stalePublication2, commitCount = 0;
  try {
    for (const path of [primary, ...Object.values(copies), keyBackup, writerHome, authority, older, ...Object.values(olderCopies), olderKeyBackup]) {
      await mkdir(path, { mode: 0o700 });
    }
    const fixtureSigner = () => privatePem(generateKeyPairSync('ed25519').privateKey);
    const keyPath = join(keyBackup, 'signer.pem');
    await save(keyPath, fixtureSigner());
    const signerPin = publicPem(createPublicKey(await read(keyPath)));
    const writerKeyPath = join(writerHome, 'signer.pem');
    await cp(keyPath, writerKeyPath, { errorOnExist: true, force: false });
    const ledgerKey = generateKeyPairSync('ed25519');
    const ledgerPin = publicPem(ledgerKey.publicKey);
    const rogueLedgerKey = generateKeyPairSync('ed25519').privateKey;
    const put = async (type, value) => {
      for (const where of [primary, copies[type]]) {
        const path = join(where, storeNames[type]);
        await rm(path, { force: true });
        await save(path, value);
      }
    };
    const snapshot = new SheetsProvider();
    let candidate3;
    const confirmed = await worker({ role: 'writer', signingPath: writerKeyPath }, async (action, value) => {
      if (action === 'workbook') {
        if (value.channel === 'writes' && count(fixture) === 4) {
          assert.equal(accessLedger(ledgerPath).candidate.version, 4, 'Candidate must be logged before write');
          assert.equal(accessLedger(ledgerPath).published.version, 3);
          assert.equal(digest(await read(join(copies.candidate, storeNames.candidate))),
            accessLedger(ledgerPath).candidate.bytes);
        }
        return fixture.send(value);
      }
      if (action === 'candidate3') {
        candidate3 = value;
        await put('candidate', value);
      } else if (action === 'atHead3') {
        assert.equal(count(fixture), 4);
        await put('kit', JSON.stringify({ identity: value.identity, pin: signerPin }));
        await put('publication', value.published);
        stalePublication2 = value.priorPublished;
        const oldBatch = JSON.parse(unseal(signerPin, 'candidate', candidate3).raw);
        const proof3 = unseal(signerPin, 'publication', value.published).proof;
        assert(encodeEqual(oldBatch.proof, proof3));
        accessLedger(ledgerPath, (db, insert) => {
          db.exec('CREATE TABLE ledger (seq INTEGER PRIMARY KEY, state TEXT NOT NULL)');
          insert({ seq: 1, target: digest(value.identity), key: keyId(signerPin),
            candidate: ref(oldBatch.proof, candidate3), published: ref(proof3, value.published),
            authoritativeProof: value.published });
        });
        await cp(ledgerPath, olderLedgerPath, { errorOnExist: true, force: false });
        await cp(primary, older, { recursive: true });
        for (const type of Object.keys(copies)) await cp(copies[type], olderCopies[type], { recursive: true });
        await cp(keyPath, join(olderKeyBackup, 'signer.pem'), { errorOnExist: true, force: false });
        // Copy the already-applied fixture snapshot directly. No request gets replayed.
        Object.assign(snapshot, { cells: structuredClone(fixture.cells), guards: structuredClone(fixture.guards),
          created: true, seeded: true });
        snapshot.calls.push(...fixture.calls);
        workbook3 = snapshot;
      } else if (action === 'candidate4') {
        assert.equal(count(fixture), 4);
        const item = unseal(signerPin, 'candidate', value);
        const batch = JSON.parse(item.raw);
        await put('candidate', value);
        accessLedger(ledgerPath, (_db, insert, latest) => {
          const state = latest();
          assert.equal(batch.proof.head.version, state.published.version + 1);
          assert.equal(item.prior, state.published.head);
          assert.equal(item.target, state.target);
          assert.deepEqual(item.key, state.key);
          insert({ ...state, seq: state.seq + 1, candidate: ref(batch.proof, value) });
        });
        const { seq, candidate, published } = accessLedger(ledgerPath);
        event('candidate4-durable-before-write', { seq, candidate, published, fixtureWrites: count(fixture) });
      } else if (action === 'writerConfirmed') {
        assert.equal(value.head, accessLedger(ledgerPath).candidate.head);
        return stopped(value);
      } else throw new Error('Unexpected writer action ' + action);
    });
    await rm(writerHome, { recursive: true });
    await assert.rejects(read(writerKeyPath), { code: 'ENOENT' });
    let live = accessLedger(ledgerPath);
    assert.equal(count(fixture), 5);
    assert.equal(live.published.version, 3);
    event('writer-host-terminated-and-disk-deleted', { ...confirmed, seq: live.seq,
      publishedHead: live.published.version, fixtureWrites: count(fixture) });

    const locations = (first = primary, backup = copies) => Object.fromEntries(
      Object.keys(storeNames).map(type => [type, [{ dir: first, name: 'primary' }, { dir: backup[type], name: 'backup' }]]));
    const blank = dir('absent-primary');
    const staleProof = dir('stale-signed-proof');
    const staleProofBackup = dir('stale-signed-proof-backup');
    const wrongKey = join(dir('wrong-key'), 'signer.pem');
    await mkdir(staleProof);
    await mkdir(staleProofBackup);
    await mkdir(resolve(wrongKey, '..'));
    await save(join(staleProof, 'publication.json'), stalePublication2);
    await save(join(staleProofBackup, 'publication.json'), stalePublication2);
    await save(wrongKey, fixtureSigner());
    assert.notEqual(fingerprint(createPrivateKey(await read(wrongKey))), live.key.fingerprint);
    const corruptLedger = join(authority, 'corrupt.db');
    await save(corruptLedger, 'corrupt fixture ledger');

    async function scenario(name, options = {}) {
      const { db = ledgerPath, provider = fixture, paths = locations(), signer = keyPath,
        replyKey = ledgerKey.privateKey, replayNonce, dropAck = false, check } = options;
      let writesAttempted = 0, reads = 0;
      const before = count(provider);
      const initialCommits = commitCount;
      const host = await mkdtemp(join(root, 'recovery-host-'));
      const hostPath = join(host, 'local-state');
      let outcome;
      try {
        outcome = await worker({ role: 'recovery', paths, keyPath: signer, ledgerPin, hostPath }, async (action, value) => {
          if (action === 'latest') {
            const state = accessLedger(db);
            assert.equal(state.authoritativeProof && digest(state.authoritativeProof), state.published.bytes);
            return seal(replyKey, 'ledger-response', { ...state, nonce: replayNonce ?? value });
          }
          if (action === 'workbook') {
            const route = new URL(value.url).pathname;
            const path = '/drive/v3/files/' + fixture.identity.id;
            const driveRead = value.channel === 'drive' && value.body === undefined &&
              ['/drive/v3/about', path, path + '/permissions'].includes(route);
            const sheetsRead = value.channel === 'reads' &&
              route === '/v4/spreadsheets/' + fixture.identity.id + ':getByDataFilter';
            if (!driveRead && !sheetsRead) { writesAttempted++; throw new Error('Recovery transport rejects non-read'); }
            reads++;
            return provider.send(value);
          }
          if (action === 'publish') {
            assert.equal(db, ledgerPath, 'Rollback scenario may never append');
            const receipt = accessLedger(db, (_db, insert, latest) => {
              const state = latest();
              const item = unseal(signerPin, 'publication', value.raw);
              verifyTrusted(item.proof.binding, item.proof);
              assert.equal(item.target, state.target);
              assert.deepEqual(item.key, state.key);
              assert.equal(item.proof.digest, state.candidate.head);
              assert.equal(item.proof.head.version, state.candidate.version);
              const published = ref(item.proof, value.raw);
              if (encodeEqual(published, state.published)) return { ...state, appended: false };
              assert.equal(value.expectedSeq, state.seq, 'Stale publication CAS');
              assert.equal(published.version, state.published.version + 1);
              const next = { ...state, seq: state.seq + 1, published, authoritativeProof: value.raw };
              insert(next);
              return { ...next, appended: true };
            });
            if (receipt.appended) commitCount++;
            if (dropAck) {
              const verifiedLocally = JSON.parse(await read(hostPath));
              assert.equal(verifiedLocally.proof.digest, receipt.published.head);
              return stopped({ ackLost: true, committedHead: receipt.published.version,
                verifiedBeforeCommit: verifiedLocally.totals });
            }
            return seal(replyKey, 'ledger-response', { ...receipt, nonce: value.nonce });
          }
          if (action === 'recoveryResult') return stopped(value);
          throw new Error('Unexpected recovery action ' + action);
        });
      } finally {
        await rm(host, { recursive: true });
      }
      await assert.rejects(read(hostPath), { code: 'ENOENT' });
      const totals = { ...outcome, reads, writes: [before, count(provider)], writesAttempted,
        publications: commitCount - initialCommits, recoveryHostDeleted: true };
      assert.equal(count(provider), before);
      assert.equal(writesAttempted, 0);
      event(name, totals);
      check(totals);
    }

    const fails = (pattern, expected = {}) => actual => {
      assert.match(actual.error ?? '', pattern);
      assert.equal(actual.paired, undefined);
      assert.equal(actual.publications, 0);
      for (const [name, value] of Object.entries(expected)) assert.deepEqual(actual[name], value);
    };
    await scenario('candidate-replicas-rolled-back-signed', {
      paths: { ...locations(), candidate: locations(older, olderCopies).candidate },
      check: actual => {
        fails(/No current replica for candidate/, { verifiedPublication: 3, reads: 0 })(actual);
        assert.equal(actual.rejected.length, 2);
        assert(actual.rejected.every(x => /current ledger reference/.test(x.error)));
      },
    });
    await scenario('proof-replicas-rolled-back-signed-to-head2', {
      paths: { ...locations(), publication: locations(staleProof, { ...copies, publication: staleProofBackup }).publication },
      check: actual => {
        fails(/No current replica for publication/, { reads: 0 })(actual);
        assert.equal(actual.rejected.length, 2);
        assert(actual.rejected.every(x => /current ledger reference/.test(x.error)));
      },
    });
    await rm(keyPath);
    await assert.rejects(read(keyPath), { code: 'ENOENT' });
    await scenario('private-key-lost-old-proof-still-verifiable', {
      check: fails(/ENOENT/, { oldSignatureValid: true, verifiedPublication: 3, batchVerified: true, batchTotals: oracle(4), reads: 4 }),
    });
    // Restore access for the subsequent positive test from a separate offline snapshot.
    await cp(join(olderKeyBackup, 'signer.pem'), keyPath, { errorOnExist: true, force: false });
    await scenario('private-key-replaced-old-proof-still-verifiable', {
      signer: wrongKey,
      check: fails(/fingerprint mismatch/, { oldSignatureValid: true, verifiedPublication: 3, batchVerified: true, reads: 4 }),
    });
    await scenario('monotonic-store-missing', {
      db: join(blank, 'absent.db'), check: fails(/unable to open/i, { reads: 0, oldSignatureValid: false }),
    });
    await scenario('monotonic-store-corrupt', {
      db: corruptLedger, check: fails(/not a database/i, { reads: 0, oldSignatureValid: false }),
    });
    await scenario('monotonic-response-from-unpinned-key', {
      replyKey: rogueLedgerKey, check: fails(/ledger-response signature rejected/, { reads: 0, oldSignatureValid: false }),
    });
    await scenario('authentic-ledger-response-replayed', {
      replayNonce: randomUUID(), check: fails(/nonce mismatch/, { reads: 0, oldSignatureValid: false }),
    });
    await scenario('all-ordinary-copies-and-workbook-old-current-ledger', {
      paths: locations(older, olderCopies), provider: workbook3,
      check: fails(/No current replica for candidate/, { reads: 0, verifiedPublication: 3 }),
    });

    await rm(primary, { recursive: true });
    await scenario('primary-lost-recovered-from-separate-copies-and-key', {
      dropAck: true,
      check: actual => {
        assert.equal(actual.ackLost, true);
        assert.equal(actual.committedHead, 4);
        assert.equal(actual.publications, 1);
        assert.equal(actual.reads, 4);
        assert.deepEqual(actual.verifiedBeforeCommit, oracle(4));
      },
    });

    // The ledger's atomic commit holds the authenticated witness. A new worker
    // can pair after lost acknowledgment even before the normal replicas catch up.
    live = accessLedger(ledgerPath);
    assert.equal(live.published.version, 4);
    await cp(older, primary, { recursive: true, errorOnExist: true, force: false });
    const currentProof = dir('authority-publication-export');
    await mkdir(currentProof);
    await save(join(currentProof, 'publication.json'), live.authoritativeProof);
    const recoveredPaths = locations();
    recoveredPaths.publication.push({ dir: currentProof, name: 'authority' });
    await scenario('primary-rolled-back-after-commit-pair-without-private-key', {
      paths: recoveredPaths, signer: join(blank, 'no-key.pem'),
      check: actual => {
        assert.equal(actual.error, undefined);
        assert.equal(actual.paired, 4);
        assert.deepEqual(actual.pairTotals, oracle(4));
        assert.equal(actual.candidateSource, 'backup');
        assert.equal(actual.publicationSource, 'authority');
        assert.equal(actual.rejected.length, 3);
        assert.equal(actual.publications, 0);
      },
    });
    await put('publication', live.authoritativeProof);
    await scenario('repeat-pair-after-repair-publication-remains-once', {
      check: actual => {
        assert.equal(actual.error, undefined);
        assert.equal(actual.paired, 4);
        assert.deepEqual(actual.pairTotals, oracle(4));
        assert.equal(actual.publications, 0);
      },
    });
    assert.deepEqual(accessLedger(ledgerPath).published, live.published);

    // Replace every visible copy with the coherent head 3 snapshot, including
    // the service's DB behind its same pinned public key. The oracle remains
    // outside the inputs available to the recovery worker.
    await scenario('coordinated-rollback-including-ledger-and-workbook-undetectable', {
      db: olderLedgerPath, provider: workbook3, signer: join(olderKeyBackup, 'signer.pem'),
      paths: locations(older, olderCopies),
      check: actual => {
        assert.equal(actual.error, undefined);
        assert.equal(actual.ledger.seq, 1);
        assert.equal(actual.paired, 3);
        assert.deepEqual(actual.pairTotals, oracle(3));
        assert.notEqual(actual.ledger.published.head, live.published.head);
        assert.equal(actual.publications, 0);
      },
    });
    const audit = new DatabaseSync(ledgerPath, { readOnly: true });
    try {
      const versions = audit.prepare('SELECT state FROM ledger ORDER BY seq').all().map(({ state }) => {
        const entry = JSON.parse(state);
        return [entry.seq, entry.candidate.version, entry.published.version];
      });
      assert.deepEqual(versions, [[1, 3, 3], [2, 4, 3], [3, 4, 4]]);
      event('ledger-transition-audit', { order: ['seq', 'candidate', 'publication'], versions });
    } finally { audit.close(); }
    assert.equal(commitCount, 1);
    assert.equal(count(fixture), 5);
    assert.equal(count(workbook3), 4);
    event('PASS fixture-only', { authorization: 'local fixture', networkCalls: 0, totalHead4Publications: commitCount,
      liveLedgerSeq: live.seq, liveWorkbookFixtureWrites: count(fixture), recoveryWorkbookWrites: 0 });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

try {
  if (isMainThread) await main();
  else if (workerData.role === 'writer') await writer(makeRpc());
  else await recover(makeRpc());
} finally {
  await server.close();
}
