import { provisionCrossWorkbookProbe } from './provision-cross-workbook';
import { discoverCrossWorkbookFixture, prepareCrossWorkbookProbe } from './cross-workbook';
import { ProofHttp, ProofHttpError } from '../../layout4/sheets-proof/http';
import { googleOwner, verifyPrivateOwner } from '../../layout4/sheets-proof/protocol';
import type { Send } from '../../layout4/sheets-proof/protocol';
import { check, encodeEqual } from '../../layout4/wire';
import { authorize, loadIdentity } from '../../../src/google/oauth';

const guardId = 41001;
const ackId = 41002;
const drive = 'https://www.googleapis.com/drive/v3/files';
const sheets = 'https://sheets.googleapis.com/v4/spreadsheets/';
const mime = 'application/vnd.google-apps.spreadsheet';
const role = new URLSearchParams(location.search).get('role');
const target = document.querySelector<HTMLPreElement>('#status')!;
const join = document.querySelector<HTMLButtonElement>('#join')!;
const timer = new AbortController();

type Coordination = {
  marker: string; deadline: number; id?: string; startAt?: number; stopped: boolean; ready: boolean;
  dropped: boolean; crossWinners: number | null; complete: boolean; races: Record<string, { accepted: boolean; winner: string }>;
};
type Metadata = { metadataId: number; metadataKey: string; metadataValue: string; visibility: string };
type Row = { values?: { userEnteredValue?: { stringValue?: string } }[] };
type Grid = { spreadsheetId: string; developerMetadata?: Metadata[];
  sheets: { properties: { sheetId: number }; data?: { rowData?: Row[] }[] }[] };

const say = (message: string) => { target.textContent = 'Klien ' + role + '\n' + message; };
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
async function coordinate(action?: string, data?: unknown): Promise<Coordination> {
  const response = await fetch('/coordinate', { cache: 'no-store', ...(action && {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, role, data }),
  }) });
  check(response.ok, 'Koordinasi lokal ditolak.');
  return response.json();
}
async function until(accept: (next: Coordination) => boolean) {
  for (;;) {
    timer.signal.throwIfAborted();
    const current = await coordinate();
    check(!current.stopped && Date.now() < current.deadline, 'Probe ditutup atau kedaluwarsa.');
    if (accept(current)) return current;
    await wait(500);
  }
}

function markerIn(book: Grid, id: number, rowIndex: number) {
  const matches = (book.developerMetadata ?? []).filter(entry => entry.metadataId === id);
  check(matches.length === 1 && matches[0].metadataKey === 'gt2-continuity-lock' &&
    matches[0].visibility === 'PROJECT', 'Guard Google hilang atau berbeda.');
  const cell = book.sheets[0].data?.[0]?.rowData?.[rowIndex]?.values?.[0]?.userEnteredValue?.stringValue;
  check(cell === matches[0].metadataValue, 'Sel dan guard tidak direkonsiliasi.');
  return matches[0].metadataValue;
}

function batch(sheetId: number, id: number, rowIndex: number, value: string) {
  return JSON.stringify({ requests: [
    { updateCells: { start: { sheetId, rowIndex, columnIndex: 0 }, rows: [
      { values: [{ userEnteredValue: { stringValue: value } }] },
    ], fields: 'userEnteredValue' } },
    { createDeveloperMetadata: { developerMetadata: { metadataId: id, metadataKey: 'gt2-continuity-lock',
      metadataValue: value, location: { spreadsheet: true }, visibility: 'PROJECT' } } },
  ] });
}

async function run() {
  check(role === 'A' || role === 'B', 'Pilih klien A atau B.');
  // Only the consent or account selection popup may need the owner's interaction.
  const session = await authorize(import.meta.env.GT2_CONTINUITY_CLIENT, timer.signal, '');
  const state = await coordinate();
  let cross = import.meta.env.GT2_CONTINUITY_CROSS;
  const crossResume = Boolean(import.meta.env.GT2_CONTINUITY_CROSS_RESUME);
  const setup = import.meta.env.GT2_CONTINUITY_SETUP;
  let simulateMissingAck = false;
  let receivedBeforeDrop = false;
  let crossAckDropped = false;
  const http = new ProofHttp(session, state.deadline, timer.signal, async (input, init) => {
    const response = await fetch(input, init);
    if (cross && response.ok && init?.method === 'POST' &&
      String(input) === 'https://sheets.googleapis.com/v4/spreadsheets/' + cross.control + ':batchUpdate' &&
      typeof init.body === 'string') {
      const request = JSON.parse(init.body).requests?.[0]?.createDeveloperMetadata?.developerMetadata;
      if (request?.metadataId === 3 && request.metadataKey === 'gt2-rollover-fixture') {
        check(!crossAckDropped, 'Slot aktif dikirim ulang.');
        crossAckDropped = true;
        void response.body?.cancel().catch(() => undefined);
        throw Error('ACK slot aktif hilang setelah Google menerima batch.');
      }
    }
    if (simulateMissingAck) {
      check(response.ok, 'Google tidak mengonfirmasi pengiriman sebelum simulasi putus.');
      receivedBeforeDrop = true;
      void response.body?.cancel().catch(() => undefined);
      throw Error('Putus sebelum aplikasi menerima ACK.');
    }
    return response;
  }, Date.now, undefined, cross || crossResume ? { drive: 52, reads: 26, writes: 3 } : setup ? { drive: 13, reads: 6, writes: 2 } : { drive: 5, reads: 9, writes: role === 'A' ? 2 : 1 }, 1250, crossResume);
  const account = await googleOwner(http.send);
  check(account.account === import.meta.env.GT2_CONTINUITY_OWNER, 'Akun bukan akun uji yang diikat.');
  if (setup) {
    check(role === 'A', 'Setup hanya untuk klien A.');
    await coordinate('setup-claim');
    const fixture = await provisionCrossWorkbookProbe(http.send, account.ownerId, state.marker);
    say('Setup fixture PASS. Simpan konfigurasi ini secara lokal untuk mode uji: ' + JSON.stringify(fixture));
    return;
  }
  await coordinate('ready');
  say('OAuth berhasil. Menunggu sesi Google independen lainnya.');
  await until(value => value.ready);

  if (crossResume) cross = await discoverCrossWorkbookFixture(http.send, state.marker);
  if (cross) {
    const probe = await prepareCrossWorkbookProbe(http.send, account.ownerId, cross);
    await coordinate('armed');
    const start = await until(value => value.startAt !== undefined);
    await wait(Math.max(0, start.startAt! - Date.now()));
    check(Date.now() - start.startAt! < 1_500, 'Klien belum siap pada jendela balapan.');
    try {
      await probe.run();
    } catch (error) {
      if (!crossAckDropped) throw error;
    }
    check(!probe.wonAttempt() || crossAckDropped, 'Simulasi ACK pemenang belum terbukti.');
    await coordinate('cross-result', probe.wonAttempt());
    const result = await until(value => value.crossWinners !== null);
    check(result.crossWinners === 1, 'Izin percobaan tidak tunggal.');
    await probe.verify();
    say('PASS kontrol lintas workbook. ' + JSON.stringify({ drive: http.counts.drive, reads: http.counts.reads,
      writes: http.counts.writes, ackDroppedAfterSuccess: crossAckDropped, resend: 0 }));
    return;
  }

  if (role === 'A' && !state.id) {
    await coordinate('claim');
    const created = await http.send({ channel: 'drive', url: drive + '?fields=id',
      body: JSON.stringify({ name: 'GT2 Rollover Lock — Fixture ' + state.marker.slice(0, 8), mimeType: mime,
        appProperties: { gt2Continuity: state.marker } }) }) as { id?: string };
    check(typeof created.id === 'string' && /^[A-Za-z0-9_-]{15,150}$/.test(created.id), 'Identitas fixture tidak sah.');
    await coordinate('file', created.id);
  }

  const current = await until(value => Boolean(value.id));
  const fileId = current.id!;
  const url = drive + '/' + fileId;
  const file = await http.send({ channel: 'drive', url: url + '?fields=id,mimeType,ownedByMe,trashed,isAppAuthorized,appProperties' }) as
    { id?: string; mimeType?: string; ownedByMe?: boolean; trashed?: boolean; isAppAuthorized?: boolean; appProperties?: object };
  check(file.id === fileId && file.mimeType === mime && file.ownedByMe && !file.trashed && file.isAppAuthorized &&
    encodeEqual(file.appProperties, { gt2Continuity: state.marker }), 'Workbook fiktif tidak cocok.');
  await verifyPrivateOwner(http.send, fileId, id => id === account.ownerId);

  const bookUrl = sheets + fileId;
  const query = new URLSearchParams({ fields: 'spreadsheetId,developerMetadata,sheets(properties(sheetId),data(rowData(values(userEnteredValue))))',
    ranges: 'A1:A2', includeGridData: 'true' });
  const read = async () => {
    const result = await http.send({ channel: 'reads', url: bookUrl + '?' + query }) as Grid;
    check(result.spreadsheetId === fileId && result.sheets?.length === 1 &&
      Number.isSafeInteger(result.sheets[0].properties?.sheetId), 'Identitas grid berbeda.');
    return result;
  };
  const zero = await read();
  check((zero.developerMetadata?.length ?? 0) === 0 &&
    !zero.sheets[0].data?.[0]?.rowData?.some(row => row.values?.some(cell => cell.userEnteredValue)),
    'Fixture tidak kosong.');
  const sheetId = zero.sheets[0].properties.sheetId;
  const write: Send = call => {
    check(call.channel === 'writes' && call.url === bookUrl + ':batchUpdate', 'Target tulis berbeda.');
    return http.send(call);
  };
  await coordinate('armed');
  const start = await until(value => value.startAt !== undefined);
  await wait(Math.max(0, start.startAt! - Date.now()));
  check(Date.now() - start.startAt! < 1_500, 'Klien belum siap pada jendela balapan.');
  let accepted = true;
  try { await write({ channel: 'writes', url: bookUrl + ':batchUpdate', body: batch(sheetId, guardId, 0, role) }); }
  catch (error) {
    if (!(error instanceof ProofHttpError) || (error.status !== 400 && error.status !== 409)) throw error;
    accepted = false;
  }

  const winner = markerIn(await read(), guardId, 0);
  check((winner === 'A' || winner === 'B') && accepted === (role === winner), 'Google tidak menghasilkan satu pemenang.');
  await coordinate('race', { accepted, winner });
  const race = await until(value => Boolean(value.races.A && value.races.B));
  check(race.races.A.winner === winner && race.races.B.winner === winner &&
    Number(race.races.A.accepted) + Number(race.races.B.accepted) === 1, 'Kedua klien melihat hasil balapan berbeda.');

  if (role === 'A') {
    simulateMissingAck = true;
    try { await write({ channel: 'writes', url: bookUrl + ':batchUpdate', body: batch(sheetId, ackId, 1, 'ACK-DROP') }); }
    catch (error) { if (!receivedBeforeDrop) throw error; }
    finally { simulateMissingAck = false; }
    check(receivedBeforeDrop, 'Simulasi ACK belum berjalan.');
    await coordinate('lost');
  }
  await until(value => value.dropped);
  const recovered = await read();
  check(markerIn(recovered, guardId, 0) === winner && markerIn(recovered, ackId, 1) === 'ACK-DROP' &&
    recovered.developerMetadata?.length === 2 && http.counts.writes === (role === 'A' ? 2 : 1),
    'Baca balik sesudah koneksi putus berbeda, atau ada pengiriman ulang.');
  await coordinate('recovered');
  await until(value => value.complete);
  say('PASS — pemenang ' + winner + ', privasi dan baca balik diuji, tanpa kirim ulang. ' +
    JSON.stringify({ drive: http.counts.drive, reads: http.counts.reads, writes: http.counts.writes, statuses: http.counts.statuses }));
}

document.querySelector('#stop')?.addEventListener('click', () => {
  timer.abort();
  void coordinate('stop').catch(() => undefined);
  say('Probe dihentikan.');
});
join.addEventListener('click', () => {
  join.disabled = true;
  void run().catch((error: unknown) => {
    const reason = error instanceof Error ? error.message : 'Kesalahan tidak dikenal.';
    say('BERHENTI — ' + reason);
    if (/popup|jendela|izin gagal|izin ditolak/i.test(reason)) join.disabled = false;
    else void coordinate('stop').catch(() => undefined);
  });
});
try {
  check(location.origin === 'http://localhost:5173' && (role === 'A' || role === 'B'), 'Origin atau peran probe berbeda.');
  await loadIdentity();
  join.disabled = false;
  say('Siap untuk OAuth akun uji yang disetujui.');
} catch { say('Google Identity Services tidak dapat dimuat.'); }
