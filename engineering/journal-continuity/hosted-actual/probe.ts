import { hostedConnection, hostedVersionCap } from '../../../layout4-connected/hosted-session';
import { appProperties } from '../../layout4/sheets-proof/protocol';
import { authorize, loadIdentity } from '../../../src/google/oauth';
import { income } from '../../../tests/layout4/fixtures';
import { readArchive } from '../../layout4/client';
import type { State } from '../../layout4/finance';
import { activeEntries, historyCsv } from '../../../layout4-daily/history-export';
import { check, decode, encodeEqual } from '../../layout4/wire';

const setup = import.meta.env.GT2_HOSTED_BOOTSTRAP_FIXTURE as { run: string; accountHash: string; clientId: string };
const go = document.querySelector<HTMLButtonElement>('#start')!;
const result = document.querySelector<HTMLPreElement>('#result')!;
const original = fetch.bind(window);
const runGuard = new AbortController();
const rootMarker = appProperties(setup.run, 'hosted-alpha');
const parameters = new URLSearchParams(location.search);
const stage = parameters.get('stage');
const role = parameters.get('role');
const guardRun = stage === 'guard';
const race = stage === 'race' || guardRun;
const rollback = stage === 'rollback';
const verifyOnly = stage === 'verify' || rollback;
const raceIntent = 'uji-hosted-koreksi-serentak';
const guardIntent = 'uji-hosted-utang-guard-volume';
const successorRun = stage === 'successor' || verifyOnly || race;
const deadline = Date.now() + 15 * 60_000;
let root: string | undefined;
let control: string | undefined;
let successor: string | undefined;
const raceId = 'uji-hosted-lanjutan-rp1';
let creates = 0, writes = 0, reads = 0, drive = 0, forbiddenWrites = 0;

window.fetch = async (input, init) => {
  const url = new URL(String(input), location.href);
  if (!['https://www.googleapis.com', 'https://sheets.googleapis.com'].includes(url.origin)) return original(input, init);
  check(Date.now() < deadline, 'Jendela provider habis.');
  const method = init?.method ?? 'GET';
  const path = url.pathname;
  if (url.hostname === 'sheets.googleapis.com') {
    const identity = path.split('/').at(-1)?.split(':')[0];
    check(identity && [root, control, successor].includes(identity), 'Alamat Sheets bukan fixture terikat.');
    if (path.endsWith(':batchUpdate')) {
      check(!verifyOnly && !(race && role === 'legacy'), 'Pengawas sesi baca-saja memblokir seluruh batch tulis.');
      const changes = JSON.parse(String(init?.body)).requests;
      if (!successorRun) {
        check(identity === root && changes.length === 1 &&
          changes[0]?.addNamedRange?.namedRange?.namedRangeId?.startsWith('GT2RolloverBootstrap_'),
        'Batch jurnal diblokir oleh pengawas.');
      } else if (identity === control) {
        check(!race, 'Race memakai kontrol yang sudah aktif.');
        const slot = changes[0]?.createDeveloperMetadata?.developerMetadata;
        check(changes.length === 1 && slot?.metadataKey === 'gt2VolumeHandoff' &&
          [1, 2, 3].includes(slot.metadataId), 'Batch kontrol di luar fixture.');
      } else if (identity === successor) {
        const slot = changes[2]?.createDeveloperMetadata?.developerMetadata;
        check(changes.length === 3 && slot?.metadataKey === 'gt2VolumeGuard' &&
          (slot.metadataId === 1 && changes[0]?.updateSheetProperties ||
            slot.metadataId === 2 && String(init?.body).includes(raceId) ||
            race && role === 'active' && slot.metadataId === 3 && String(init?.body).includes(raceIntent) ||
            guardRun && slot.metadataId === 4 && /^[1-9]\d*$/.test(slot.metadataValue) && String(init?.body).includes(guardIntent)),
        'Batch volume di luar transaksi uji.');
      } else {
        forbiddenWrites++;
        throw Error('Workbook induk hanya boleh dibaca.');
      }
      check(++writes <= (race ? 1 : successorRun ? 7 : 3), 'Plafon batch kontrol dan volume tercapai.');
    } else check(++reads <= (successorRun ? 205 : 155), 'Plafon baca Sheets tercapai.');
    return original(input, init);
  }

  check(++drive <= (guardRun ? 145 : successorRun ? 115 : 55), 'Plafon Drive tercapai.');
  if (path === '/drive/v3/about') {
    check(method === 'GET', 'Metode identitas berbeda.');
    return original(input, init);
  }
  if (path === '/drive/v3/files' && method === 'GET') {
    const query = url.searchParams.get('q') ?? '';
    const rootSearch = Object.entries(rootMarker).every(([key, value]) => query.includes("key='" + key + "' and value='" + value + "'"));
    const volumeSearch = successorRun && root && query.includes("key='gt2VolumeRoot' and value='" + root + "'");
    check(rootSearch || volumeSearch || (root && query.includes("key='gt2ControlRoot' and value='" + root + "'")), 'Pencarian bukan fixture yang disetujui.');
    const response = await original(input, init);
    if (response.ok) {
      const body = await response.clone().json();
      check(!body.incompleteSearch && !body.nextPageToken && Array.isArray(body.files) && body.files.length <= 1,
        'Discovery tidak lengkap atau ganda.');
      const id = body.files[0]?.id;
      if (rootSearch) {
        check(typeof id === 'string' && (!root || root === id), 'Workbook induk fixture berbeda.');
        root = id;
      } else if (id !== undefined && volumeSearch) {
        check(typeof id === 'string' && id !== root && id !== control && (!successor || successor === id), 'Fixture volume berbeda.');
        successor = id;
      } else if (id !== undefined) {
        check(typeof id === 'string' && id !== root && (!control || control === id), 'Kontrol fixture berbeda.');
        control = id;
      }
    }
    return response;
  }
  if (path === '/drive/v3/files' && method === 'POST') {
    check(!verifyOnly && !race, 'Tahap ini memblokir Drive create.');
    const body = JSON.parse(String(init?.body));
    const kind = successorRun ? 'Volume' : 'Control';
    check(root && (successorRun ? !successor && control : !control) && ++creates === 1 && body.mimeType === 'application/vnd.google-apps.spreadsheet' &&
      body.appProperties?.['gt2' + kind + 'Root'] === root && body.appProperties?.['gt2' + kind + 'Version'] === '1' &&
      /^[0-9a-f]{64}$/.test(body.appProperties?.['gt2' + kind + 'Marker']), 'Pembuatan di luar kontrol yang diizinkan.');
    return original(input, init);
  }
  check(method === 'GET' && [root, control, successor].filter(Boolean).some(id => path === '/drive/v3/files/' + id ||
    path === '/drive/v3/files/' + id + '/permissions'), 'Alamat Drive bukan induk atau kontrol fixture.');
  return original(input, init);
};

async function startRace() {
  check(role === 'legacy' || role === 'active', 'Peran race tidak sah.');
  result.textContent = 'Menunggu browser kedua di head terverifikasi.';
  const response = await original('/__hosted_race?role=' + role, { method: 'POST', signal: runGuard.signal });
  check(response.ok, 'Browser kedua belum siap atau peran ganda.');
  const { startAt } = await response.json() as { startAt: number };
  const wait = startAt - Date.now();
  check(Number.isSafeInteger(startAt) && wait > 0 && wait <= 2_000, 'Jendela balapan belum sah.');
  await new Promise<void>(resolve => setTimeout(resolve, wait));
}

go.addEventListener('click', async () => {
  go.disabled = true;
  let session: Awaited<ReturnType<Awaited<ReturnType<typeof hostedConnection>>['open']>> | undefined;
  let legacy: typeof session;
  try {
    const token = await authorize(setup.clientId, runGuard.signal, '');
    const link = await hostedConnection(token, runGuard.signal, undefined, undefined, { ...setup, bootstrapOnly: true });
    check(link.found, 'Workbook Hosted fiktif tidak ditemukan.');
    result.textContent = 'Memverifikasi head Hosted dan histori tanpa menulis transaksi.';
    if (race && role === 'legacy') {
      legacy = await link.open();
      const before = legacy.client.witness();
      check(before.head.version === hostedVersionCap, 'Induk uji belum mencapai 1.024.');
      await startRace();
      const blocked = await legacy.client.commit({
        ...legacy.client.stamp('probe-klien-lama-serentak'), kind: 'post', payload: income('1', new Date().toISOString().slice(0, 10)),
      }).then(() => false, error => /1024/.test(String(error)));
      check(blocked && encodeEqual(before, await legacy.client.currentWitness()) &&
        !legacy.client.device.read().state?.pending && writes === 0, 'Pagar klien lama atau head berubah.');
      result.textContent = JSON.stringify({ status: 'PASS_LEGACY_RACE', head: before.head.version, counts: { drive, reads, writes, creates } }, null, 2);
      return;
    }
    if (race || rollback) {
      const candidate = await hostedConnection(token, runGuard.signal, undefined, undefined, setup, rollback);
      session = await candidate.open();
      const before = session.client.witness();
      check(control && successor && [hostedVersionCap + 1, hostedVersionCap + 2].includes(before.head.version),
        'Head Hosted penerus tidak cocok dengan fixture yang sudah terverifikasi.');
      if (guardRun) {
        check(before.head.version === hostedVersionCap + 2, 'Fixture belum berada di head sebelum uji guard.');
        result.textContent = 'Memeriksa kontrol dan pointer sebelum mencatat satu utang fiktif.';
        await session.client.commit({ ...session.client.stamp(guardIntent), kind: 'debt-open',
          payload: { label: 'Utang fiktif untuk uji guard Hosted', obligation: '400', dueOn: new Date().toISOString().slice(0, 10) } });
      } else if (race) {
        check(role === 'active' && before.head.version === hostedVersionCap + 1, 'Koreksi uji sudah pernah atau belum bisa dikirim.');
        const target = await session.client.review(raceId);
        const replacement = income('2', target.event.date);
        await startRace();
        await session.client.commit({ ...session.client.stamp(raceIntent), kind: 'correct',
          payload: { target, replacement, reason: 'Koreksi fiktif untuk uji Hosted' } });
      } else {
        check(session.readOnly === true, 'Sesi Hosted belum dalam mode pemulihan baca-saja.');
        const blocked = await session.client.commit({ ...session.client.stamp('probe-tulis-rollback'), kind: 'post',
          payload: income('1', new Date().toISOString().slice(0, 10)) }).then(() => false, error =>
          /Pemulihan baca-saja/.test(String(error)));
        check(blocked && writes === 0, 'Pemulihan Hosted tidak memblokir batch tulis.');
      }
      const report = await session.client.open();
      const written = readArchive(await session.client.exportArchive());
      const history = [];
      for await (const page of session.client.historySegments()) history.unshift(...page.records);
      if (guardRun) check(history.filter(row => row.intent.id === guardIntent).length === 1, 'Utang uji belum muncul tepat satu kali.');
      check(history.length === written.records.length && report.difference === '0' &&
        history.some(row => row.intent.id === raceId) && (!race || history.filter(row => row.intent.id === raceIntent).length === 1),
      'Histori lintas volume atau rekonsiliasi berbeda.');
      const csv = historyCsv(activeEntries(history), decode<State>(written.checkpoint), history);
      result.textContent = JSON.stringify({ status: guardRun ? 'PASS_HOSTED_CHAIN_GUARD' : race ? 'PASS_ACTIVE_RACE' : 'PASS_HOSTED_ROLLBACK',
        head: written.records.length, difference: report.difference, csvRows: csv.trimEnd().split('\r\n').length - 1,
        counts: { drive, reads, writes, creates } }, null, 2);
      return;
    }
    if (successorRun) {
      const candidate = await hostedConnection(token, runGuard.signal, undefined, undefined, setup);
      legacy = await link.open();
      session = await candidate.open();
      check(legacy.client.witness().head.version === hostedVersionCap && control && successor &&
        session.limit === hostedVersionCap * 2, 'Hosted belum membuka volume penerus.');
      const base = session.client.device.read().state!.proof;
      check([hostedVersionCap, hostedVersionCap + 1].includes(base.head.version), 'Head penerus berada di luar fixture.');
      const payload = income('1', new Date().toISOString().slice(0, 10));
      if (verifyOnly && session.outcome === 'pending') await session.client.retry(undefined, false);
      if (verifyOnly) {
        check(session.client.witness().head.version === hostedVersionCap + 1, 'Belum ada bukti operasi di penerus.');
        const legacyAttempt = await legacy.client.commit({ ...legacy.client.stamp('probe-legacy-readback-' + crypto.randomUUID()),
          kind: 'post', payload }).then(() => false, error => /1024/.test(String(error)));
        check(legacyAttempt, 'Klien lama tidak menolak saat buku penerus aktif.');
      } else if (base.head.version === hostedVersionCap) {
        result.textContent = 'Menguji simpan penerus dan pagar klien lama bersamaan.';
        const [prior, written] = await Promise.allSettled([
          legacy.client.commit({ ...legacy.client.stamp('probe-legacy-' + crypto.randomUUID()), kind: 'post', payload }),
          session.client.commit({ ...session.client.stamp(raceId), kind: 'post', payload }, 'after'),
        ]);
        check(prior.status === 'rejected' && /1024/.test(String(prior.reason)) && forbiddenWrites === 0,
          'Klien lama tidak ditolak oleh pagar 1.024.');
        check(written.status === 'rejected' && /Simulasi respons hilang/.test(String(written.reason)),
          written.status === 'rejected' ? String(written.reason) : 'ACK fixture tidak dibuang.');
        const receipt = await session.client.retry(undefined, false);
        check(receipt.proof.head.version === hostedVersionCap + 1 && receipt.projection.difference === '0',
          'Pemulihan transaksi volume tidak merekonsiliasi Rp0.');
      }
      const projection = await session.client.open();
      const archive = readArchive(await session.client.exportArchive());
      const records = archive.records.map(row => decode<import('../../layout4/finance').RecordEntry>(row));
      const csv = historyCsv(activeEntries(records), decode<State>(archive.checkpoint), records);
      const matching = records.filter(row => row.intent.id === raceId);
      check(projection.difference === '0' && matching.length === 1 && archive.records.length === hostedVersionCap + 1 &&
        (await legacy.client.currentWitness()).head.version === hostedVersionCap && csv.includes('\r\n'),
      'Histori, CSV, pagar induk atau rekonsiliasi berbeda.');
      result.textContent = JSON.stringify({ status: 'PASS_SUCCESSOR_HOSTED', head: archive.records.length,
        difference: projection.difference, legacyBlocked: verifyOnly || base.head.version === hostedVersionCap,
        csvRows: csv.trimEnd().split('\r\n').length - 1, counts: { drive, reads, writes, creates } }, null, 2);
      return;
    }
    session = await link.open();
    const before = session.client.witness();
    check(before.head.version === hostedVersionCap, 'Fixture bukan head terminal Hosted.');
    const checkpoint = await session.client.open();
    check(checkpoint.difference === '0', 'Induk tidak merekonsiliasi Rp0.');
    const bootstrap = await session.prepareRolloverControl();
    check(bootstrap.status === 'active', 'Kontrol belum aktif. Jangan mengulang create.');
    const log = session.client.stamp('probe-legacy-1025-' + crypto.randomUUID());
    let legacyBlocked = false;
    try {
      await session.client.commit({ ...log, kind: 'post', payload: income('1', new Date().toISOString().slice(0, 10)) });
    } catch (error) {
      legacyBlocked = error instanceof Error && /1024/.test(error.message);
    }
    check(legacyBlocked && forbiddenWrites === 0 && encodeEqual(before, await session.client.currentWitness()),
      'Pagar tulis lama atau head terminal belum terbukti.');
    result.textContent = JSON.stringify({ status: 'PASS_BOOTSTRAP_HOSTED', head: before.head.version,
      difference: checkpoint.difference, legacyBlocked, counts: { drive, reads, writes, creates } }, null, 2);
  } catch (error) {
    result.textContent = JSON.stringify({ status: 'BERHENTI', reason: error instanceof Error ? error.message : 'Probe gagal.',
      counts: { drive, reads, writes, creates, forbiddenWrites } }, null, 2);
  } finally {
    legacy?.close();
    session?.close();
    runGuard.abort();
  }
});
await loadIdentity();
go.disabled = false;
result.textContent = verifyOnly ? 'Siap memulihkan dan memverifikasi penerus tanpa batch tulis.' : 'Siap. Probe hanya memakai fixture kapasitas yang sudah ada.';
