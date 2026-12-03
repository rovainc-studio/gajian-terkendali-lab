import { Layout4, MemoryDevice } from '../engineering/layout4/client';
import { bootstrap } from '../engineering/layout4/journal';
import { RestProofWorkbook } from '../engineering/layout4/sheets-proof/workbook';
import type { Invitation } from '../engineering/layout4/sheets-proof/workbook';
import { CAP } from '../engineering/layout4/sheets-proof/protocol';
import { ProofHttp, ProofHttpError } from '../engineering/layout4/sheets-proof/http';
import { check, encode, encodeEqual, hash } from '../engineering/layout4/wire';
import type { Proof } from '../engineering/layout4/wire';
import { authorize, loadIdentity } from '../src/google/oauth';
import { opening, clock, expense } from '../tests/layout4/fixtures';

type Client = Layout4<RestProofWorkbook>;
type Ticket = Invitation & { deadline: number; approval: string };
const approval = import.meta.env.GT2_APPROVAL;
const clientId = import.meta.env.GT2_OAUTH_CLIENT_ID;
const approvedOwner = import.meta.env.GT2_APPROVED_OWNER;
const proofOrigin = 'http://localhost:5173';
const consent = document.querySelector<HTMLInputElement>('#confirmed')!;
const exchange = document.querySelector<HTMLTextAreaElement>('#exchange')!;
const output = document.querySelector<HTMLTextAreaElement>('#result')!;
const status = document.querySelector<HTMLElement>('#status')!;
const controls = Object.fromEntries([...document.querySelectorAll<HTMLButtonElement>('button')].map(button => [button.id, button]));
const abort = new AbortController();
const log: string[] = [];
let http: ProofHttp | undefined;
let workbook: RestProofWorkbook | undefined;
let client: Client | undefined;
let ticket: Ticket | undefined;
let role: 'A' | 'B';
let release: (() => void) | undefined;
let waitForRace = false;
let joined = false;
let identityReady = false;

window.addEventListener('pagehide', () => abort.abort(), { once: true });
document.querySelector<HTMLAnchorElement>('#approval')!.href = approval;

function record(message: string) {
  log.push(message);
  output.value = JSON.stringify({ approval, role, events: log, usage: http?.counts }, null, 2);
  status.textContent = message;
}

function launch(action: () => Promise<void>) {
  void action().catch(error => record(error instanceof Error ? error.message : 'Proof dihentikan.'));
}

function rendezvous() {
  if (!waitForRace) return Promise.resolve();
  waitForRace = false;
  return new Promise<void>(resolve => {
    release = resolve;
    controls.send.disabled = false;
    record('Kandidat dari head 0 siap. Tunggu kedua profil siap sebelum mengirim.');
  });
}

function readExchange(): Ticket {
  try {
    const value = JSON.parse(exchange.value) as Ticket;
    check(value && typeof value === 'object', 'Undangan atau bukti tidak sah.');
    return value;
  } catch {
    throw new Error('Undangan atau bukti tidak sah.');
  }
}

async function start(choice: 'A' | 'B') {
  check(location.origin === proofOrigin && consent.checked && identityReady && !joined, 'Origin atau konfirmasi scope proof belum sesuai.');
  const source = choice === 'B' ? readExchange() : undefined;
  const started = Date.now();
  check(!source || source.approval === approval && source.witness?.head?.version === 0 && Number.isSafeInteger(source.deadline) &&
    source.deadline > started && source.deadline <= started + CAP.minutes * 60_000, 'Undangan awal atau jendela run tidak cocok.');
  joined = true;
  controls.create.disabled = controls.join.disabled = true;
  role = choice;
  const session = await authorize(clientId, abort.signal);
  const claim = await fetch('/_layout4_sheets_proof/claim', { method: 'POST', cache: 'no-store', credentials: 'omit',
    signal: abort.signal, headers: { 'x-gt2-proof-role': choice, 'x-gt2-proof-start': String(started),
      ...(source ? { 'x-gt2-proof-invitation': hash(encode(source)) } : {}) } });
  check(claim.ok, 'Peran sudah diklaim atau undangan atau jendela uji tidak sah. Jangan mulai ulang.');
  const { deadline, key } = await claim.json() as { deadline: number; key?: string };
  check(Number.isSafeInteger(deadline) && deadline > Date.now() && (!source || source.deadline === deadline), 'Jendela uji tidak cocok.');
  http = new ProofHttp(session, deadline, abort.signal, (...args) => fetch(...args));
  if (source) {
    ticket = source;
    workbook = await RestProofWorkbook.join(source, http.send, approvedOwner, rendezvous);
  } else {
    const initial = await RestProofWorkbook.create(crypto.randomUUID(), opening, http.send, approvedOwner, rendezvous);
    workbook = initial.workbook;
    ticket = { ...initial.invitation, deadline, approval };
  }
  check(encodeEqual(bootstrap(workbook.binding, opening).proof, ticket.witness), 'Witness awal berbeda dari fixture independen.');
  client = new Layout4(workbook, new MemoryDevice(), clock);
  await client.pair(ticket.witness);
  if (role === 'A') {
    check(key, 'Klaim pembuat belum pasti.');
    const bound = await fetch('/_layout4_sheets_proof/bind', { method: 'POST', cache: 'no-store', credentials: 'omit',
      signal: abort.signal, headers: { 'x-gt2-proof-role': role, 'x-gt2-proof-key': key, 'x-gt2-proof-invitation': hash(encode(ticket)) } });
    check(bound.status === 204, 'Undangan tidak terikat pada run. Hentikan dan jangan buat ulang.');
  }
  exchange.value = role === 'A' ? JSON.stringify(ticket) : '';
  controls.arm.disabled = false;
  record('Head 0 dan Rp980.000 terverifikasi. Profil A membagikan undangan awal ke profil B secara langsung.');
}

function draft(id: string, amount: string) {
  check(client, 'Belum ada sesi dummy.');
  return { ...client.stamp(id), kind: 'post' as const, payload: expense(amount) };
}

async function arm() {
  controls.arm.disabled = true;
  check(client && workbook && http && client.witness().head.version === 0, 'Kandidat balapan wajib dari head 0.');
  await workbook.recheckOwner();
  waitForRace = true;
  const id = 'dummy-race-' + role.toLowerCase();
  try {
    const result = await client.commit(draft(id, role === 'A' ? '1100' : '1300'));
    check(result.proof.head.version === 1 && result.projection.difference === '0', 'Pemenang berbeda dari hasil yang diharapkan.');
    controls.complete.disabled = false;
    record('Balapan: batch ini diterima dan diverifikasi sebagai head 1.');
  } catch (error) {
    if (error instanceof ProofHttpError && [400, 409].includes(error.status) && client.device.read().state?.pending) {
      controls.verify.disabled = false;
      record('Balapan: provider menolak batch (HTTP ' + error.status + '). Tunggu bukti akhir profil pemenang.');
    } else throw error;
  }
}

async function complete() {
  controls.complete.disabled = true;
  check(client && workbook && http && ticket, 'Belum ada sesi dummy pemenang.');
  const winnerExpense = role === 'A' ? 1100 : 1300;
  await workbook.recheckOwner();
  const requests = http.counts;
  const rejected = await workbook.proveAtomicRejection();
  record('Batch guard ganda ditolak dengan HTTP ' + rejected + ' dan sel sentinel tetap kosong.');
  for (const fault of ['before', 'after'] as const) {
    const before = requests.writes;
    try {
      await client.commit(draft('dummy-' + fault, '200'), fault);
      throw new Error('Simulasi tidak menghentikan commit.');
    } catch (error) {
      check(error instanceof Error && error.message.startsWith('Simulasi ') && client.device.read().state?.pending,
        'Hasil simulasi tidak pasti atau pending tidak tersedia.');
    }
    check(requests.writes === before + Number(fault === 'after'), 'Jumlah kirim simulasi tidak cocok.');
    await client.retry();
    check(requests.writes === before + 1, 'Retry menggandakan penulisan.');
    record(fault === 'before' ? 'Pending sebelum kirim dikirim satu kali setelah pemeriksaan.' : 'Batch yang sudah diterima dipulihkan tanpa penulisan kedua.');
  }
  const before = requests.writes;
  try {
    await client.commit(draft('dummy-race-' + role.toLowerCase(), '999'));
    throw new Error('Operasi duplikat diterima.');
  } catch (error) {
    check(error instanceof Error && error.message.includes('sudah dipakai') && requests.writes === before,
      'Penolakan operasi duplikat tidak terbukti.');
  }
  const result = await client.open();
  const expected = 980000 - winnerExpense - 400 - 69;
  check(result.difference === '0' && result.tracked === String(expected) && result.count === 3 &&
    result.accounts.find(row => row.id === 'save')?.amount === '80000' && client.witness().head.version === 3,
  'Oracle kas dummy berbeda. Hentikan proof.');
  await client.exportArchive();
  exchange.value = JSON.stringify({ approval, run: ticket.run, witness: client.witness() });
  record('Arsip terverifikasi. Oracle Rp' + expected + ' dengan selisih Rp0. Bagikan bukti akhir ke profil lainnya.');
}

async function verifyWinner() {
  controls.verify.disabled = true;
  check(http && ticket && workbook, 'Belum ada sesi dummy.');
  const received = readExchange() as { approval?: string; run?: string; witness?: Proof };
  const { witness } = received;
  check(received.approval === approval && received.run === ticket.run && witness?.head?.version === 3, 'Bukti terpisah profil lain tidak cocok.');
  await workbook.recheckOwner();
  const verifier = new Layout4(workbook, new MemoryDevice(), clock);
  const result = await verifier.pair(witness);
  const expected = role === 'A' ? '978231' : '978431';
  check(result.difference === '0' && result.tracked === expected && result.count === 3, 'Bukti pemenang berbeda dari oracle profil lain.');
  record('Profil kedua memverifikasi head 3 dari witness terpisah. Kandidat kalah tidak dikirim ulang.');
}

consent.onchange = () => {
  controls.identity.disabled = !consent.checked || identityReady || joined;
  controls.create.disabled = controls.join.disabled = !consent.checked || !identityReady || joined;
};
controls.identity.onclick = () => launch(async () => {
  check(location.origin === proofOrigin && consent.checked && !joined, 'Origin atau konfirmasi scope proof belum sesuai.');
  controls.identity.disabled = true;
  await loadIdentity();
  identityReady = true;
  controls.create.disabled = controls.join.disabled = !consent.checked;
  record('Google Identity siap. Pilih peran profil yang telah disepakati.');
});

controls.create.onclick = () => launch(() => start('A'));
controls.join.onclick = () => launch(() => start('B'));
controls.arm.onclick = () => launch(arm);
controls.send.onclick = () => { controls.send.disabled = true; release?.(); };
controls.complete.onclick = () => launch(complete);
controls.verify.onclick = () => launch(verifyWinner);
