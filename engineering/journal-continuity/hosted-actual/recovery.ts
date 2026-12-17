import { hostedConnection } from '../../../layout4-connected/hosted-session';
import { authorize, loadIdentity } from '../../../src/google/oauth';
import { activeEntries, historyCsv } from '../../../layout4-daily/history-export';
import { readArchive } from '../../layout4/client';
import type { RecordEntry, State } from '../../layout4/finance';
import { check, decode } from '../../layout4/wire';

const id = import.meta.env.GT2_HOSTED_RECOVERY_CLIENT_ID as string | null;
const fixture = import.meta.env.GT2_HOSTED_BOOTSTRAP_FIXTURE as { run: string; accountHash: string } | null;
const connect = document.querySelector<HTMLButtonElement>('#connect')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;
const csv = document.querySelector<HTMLButtonElement>('#csv')!;
const archive = document.querySelector<HTMLButtonElement>('#archive')!;
const lifetime = new AbortController();
window.addEventListener('pagehide', () => lifetime.abort(), { once: true });

function download(filename: string, value: string, type: string) {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

check(location.origin === 'http://localhost:5173' && id, 'Pemulihan hanya tersedia melalui server lokal yang disiapkan.');
connect.addEventListener('click', async () => {
  connect.disabled = true;
  status.textContent = 'Memeriksa jurnal dan riwayat…';
  try {
    const token = await authorize(id, lifetime.signal, fixture ? '' : 'select_account');
    const link = await hostedConnection(token, lifetime.signal, undefined, undefined, fixture ?? undefined, true);
    check(link.found, 'Jurnal GT2 tidak ditemukan pada akun ini.');
    const session = await link.open();
    try {
      check(session.readOnly, 'Jurnal belum dalam mode pemulihan.');
      const report = await session.client.open();
      check(report.difference === '0', 'Jurnal belum dapat direkonsiliasi.');
      const raw = await session.client.exportArchive();
      const verified = readArchive(raw);
      const state = decode<State>(verified.checkpoint);
      const records = verified.records.map(record => decode<RecordEntry>(record));
      const csvText = historyCsv(activeEntries(records), state, records);
      csv.onclick = () => download('gt2-pemulihan-transaksi.csv', csvText, 'text/csv;charset=utf-8');
      archive.onclick = () => download('gt2-pemulihan-jurnal.json', raw, 'application/json');
      csv.hidden = archive.hidden = false;
      status.textContent = 'Jurnal terverifikasi sampai versi ' + verified.records.length + '. Selisih Rp0.';
    } finally {
      session.close();
    }
  } catch (error) {
    if (lifetime.signal.aborted) return;
    status.textContent = error instanceof Error ? error.message : 'Jurnal belum dapat dipulihkan.';
    connect.disabled = false;
  }
});
await loadIdentity();
connect.disabled = false;
