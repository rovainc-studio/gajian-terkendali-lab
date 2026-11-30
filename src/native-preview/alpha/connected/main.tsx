import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { authorize, loadIdentity } from '../../../google/oauth';
import { canonicalJson, check } from '../archive';
import { IncrementalAlpha } from '../incremental/adapter';
import { checkLocal, verifyBackup } from '../incremental/checkpoint';
import { checkCheckpoint, MAX_ARCHIVE_BYTES } from '../incremental/model';
import type { Checkpoint } from '../incremental/model';
import type { Binding } from '../sheets/schema';
import { correction, income, seed } from './fixture';
import { indexedProofStore, savedProofs } from './idb';
import { race, recovery } from './scenarios';
import type { ConnectedTarget } from './scenarios';
import { ConnectedGoogle, connectedBinding } from './transport';
import './style.css';

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
type Loaded = Awaited<ReturnType<IncrementalAlpha['open']>>;
type Prepared = Awaited<ReturnType<IncrementalAlpha['prepare']>>;
type Device = { binding: Binding; target: ConnectedTarget; adapter: IncrementalAlpha };
const sameTip = (a: Loaded['observed'], b: Loaded['observed']) => a.digest === b.digest && a.version === b.version;

function download(name: string, raw: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function Harness() {
  const [ready, setReady] = useState(false);
  const [google, setGoogle] = useState<ConnectedGoogle>();
  const [saved, setSaved] = useState<Checkpoint[]>([]);
  const [device, setDevice] = useState<Device>();
  const [loaded, setLoaded] = useState<Loaded>();
  const [prepared, setPrepared] = useState<Prepared>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Siapkan Google untuk memulai.');
  const [error, setError] = useState('');
  const [frozen, setFrozen] = useState(false);
  const running = useRef(false);
  const session = useRef<AbortController>(undefined);

  async function action(task: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (cause) {
      setFrozen(true);
      setError(cause instanceof Error ? cause.message : 'Uji tidak selesai.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function refreshList() {
    const states = await savedProofs();
    for (const state of states) {
      connectedBinding(state.accepted);
      checkLocal(state.accepted, state);
    }
    setSaved(states.map(item => item.accepted));
  }

  function clearActive() {
    setDevice(undefined);
    setLoaded(undefined);
    setPrepared(undefined);
    setFrozen(false);
  }

  async function connect() {
    if (!ready) {
      await loadIdentity();
      setReady(true);
      setMessage('Google siap. Hubungkan akun uji M1 pada pop-up.');
      return;
    }
    check(clientId, 'Isi VITE_GOOGLE_CLIENT_ID M1.');
    const controller = new AbortController();
    session.current = controller;
    const token = await authorize(clientId, controller.signal);
    await refreshList();
    setGoogle(new ConnectedGoogle(token, controller.signal));
    setMessage('Akun uji terhubung. Buat atau buka dummy.');
  }

  async function appear(opened: Loaded, text?: string) {
    setLoaded(opened);
    setPrepared(undefined);
    setFrozen(false);
    setMessage(text ?? ({
      verified: 'Head terbaca dan terverifikasi.',
      'unverified-first-open': 'Perangkat ini belum memiliki bukti. Mutasi diblokir.',
      'unresolved-before-commit': 'Pending belum terlihat. Coba ulang hanya intent yang sama.',
      'conflict-review': 'Perangkat lain menang. Tinjau head sebelum melanjutkan.',
    }[opened.status]));
    await refreshList();
  }

  async function useTarget(binding: Binding, target: ConnectedTarget, proof?: Checkpoint) {
    const pinned = { fileId: binding.fileId, datasetId: binding.datasetId };
    const local = indexedProofStore(pinned);
    const adapter = new IncrementalAlpha(pinned, target, local);
    setDevice({ binding: pinned, target, adapter });
    const opened = await adapter.open();
    if (proof && opened.status === 'unverified-first-open') await adapter.pair(proof);
    await appear(proof && opened.status === 'unverified-first-open' ? await adapter.open() : opened);
  }

  async function importProof(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || !google) return;
    await action(async () => {
      clearActive();
      check(file.size <= 1024, 'Berkas proof melampaui batas.');
      let proof: Checkpoint;
      try { proof = JSON.parse(await file.text()); } catch { throw new Error('JSON proof tidak sah.'); }
      check(proof && typeof proof.fileId === 'string' && typeof proof.datasetId === 'string', 'Binding proof tidak sah.');
      const binding = { fileId: proof.fileId, datasetId: proof.datasetId };
      connectedBinding(binding);
      checkCheckpoint(binding, proof);
      await useTarget(binding, await google.open(binding), proof);
    });
  }

  async function importBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || !device || !loaded?.checkpoint) return;
    await action(async () => {
      check(file.size <= MAX_ARCHIVE_BYTES, 'Cadangan melampaui batas.');
      const verified = await verifyBackup(device.binding, await file.text(), loaded.checkpoint!);
      setMessage('Cadangan cocok dengan checkpoint versi ' + verified.tip.version + '.');
    });
  }

  const enabled = !!device && loaded?.status === 'verified' && !!loaded.checkpoint && !frozen && !busy;
  function mutate(kind: 'income' | 'correction', lose?: 'before' | 'after') {
    return action(async () => {
      check(device && loaded?.checkpoint, 'Buka head terverifikasi terlebih dahulu.');
      const intent = kind === 'income' ? income(loaded.observed.version + 1) : correction(loaded.snapshot);
      const adapter = lose ? new IncrementalAlpha(device.binding, {
        read: device.target.read,
        apply: async batch => {
          if (lose === 'after') await device.target.apply(batch);
          throw new Error(lose === 'after'
            ? 'Respons sengaja diabaikan sesudah kirim. Muat ulang dan buka dummy yang sama.'
            : 'Pengiriman sengaja diputus sebelum POST. Buka kembali, lalu coba ulang kandidat yang sama.');
        },
      }, indexedProofStore(device.binding)) : device.adapter;
      await appear(await adapter.commit(intent, loaded.checkpoint), kind === 'correction'
        ? 'Koreksi K05 tersimpan dan diverifikasi.' : 'Pemasukan sintetis tersimpan dan diverifikasi.');
    });
  }

  async function retry() {
    if (!device) return;
    const local = indexedProofStore(device.binding);
    const state = await local.read();
    const opened = await device.adapter.open();
    if (opened.status !== 'unresolved-before-commit') return appear(opened);
    check(state?.pending && state.pending.id === 'pendapatan-a-' + state.pending.version,
      'Payload pending tidak dapat direkonstruksi. Gunakan readback dan pemulihan.');
    await appear(await device.adapter.commit(income(state.pending.version), state.accepted), 'Retry identik terverifikasi.');
  }

  async function sendPrepared() {
    check(device && prepared, 'Siapkan kandidat lebih dahulu.');
    const local = indexedProofStore(device.binding);
    check(await local.compareAndSet(prepared.state, { accepted: prepared.state.accepted, pending: prepared.pending }),
      'Checkpoint tab lain berubah. Buka kembali.');
    setPrepared(undefined);
    await device.target.apply(prepared.batch);
    const opened = await device.adapter.open();
    check(opened.status === 'verified' && opened.observed.version === prepared.pending.version &&
      opened.observed.digest === prepared.pending.digest, 'Kandidat belum terverifikasi. Buka kembali.');
    await appear(opened, 'Kandidat terverifikasi.');
  }

  return <main>
    <header><p className="badge">Private Alpha Connected · Dummy</p>
      <h1>Uji penyimpanan Google Sheets</h1>
      <p>Fixture sintetis saja. Gunakan akun uji M1 dan buat file dummy baru. Jangan gunakan data keuangan atau file pribadi.</p>
    </header>
    <section aria-label="Sesi Google">
      {!clientId && <p>Isi <code>VITE_GOOGLE_CLIENT_ID</code> dari konfigurasi M1 untuk mengaktifkan OAuth.</p>}
      {!google ? <button disabled={busy || !clientId} onClick={() => void action(connect)}>
        {ready ? 'Hubungkan Google' : 'Siapkan Google'}
      </button> : <div className="actions">
        <button disabled={busy} onClick={() => void action(async () => {
          clearActive();
          const created = await google.create(seed);
          await useTarget(created.binding, created.target, created.proof);
        })}>Buat dummy baru</button>
        <button disabled={busy} onClick={() => {
          session.current?.abort();
          setGoogle(undefined);
          clearActive();
          setMessage('Sesi lokal diputus. Hubungkan akun uji kembali.');
        }}>Putuskan sesi</button>
        {saved.map(proof => <button key={proof.fileId} disabled={busy} onClick={() => void action(async () => {
          clearActive();
          const binding = { fileId: proof.fileId, datasetId: proof.datasetId };
          await useTarget(binding, await google.open(binding));
        })}>Buka dummy {proof.datasetId.slice(14, 22)}</button>)}
        <label>Pasangkan dari proof perangkat tepercaya <input type="file" accept=".json,application/json" disabled={busy}
          onChange={event => void importProof(event)}/></label>
      </div>}
    </section>
    <p role="status">{message}</p>
    {error && <p role="alert">{error}</p>}
    {device && <section aria-label="Dummy aktif">
      <h2>Dummy {device.binding.datasetId.slice(14, 22)}</h2>
      {loaded && <p>Versi {loaded.observed.version} · {loaded.projection.cashStatus === 'confirmed' ? <>
        Kas Rp{loaded.projection.balances.tracked} · Selisih Rp{loaded.projection.reconciliation.difference} · {loaded.snapshot.audit.length} operasi audit
      </> : 'Saldo belum terkonfirmasi'}</p>}
      <div className="actions">
        <button disabled={busy} onClick={() => void action(async () => appear(await device.adapter.open()))}>Baca ulang</button>
        <button disabled={!enabled} onClick={() => void mutate('income')}>Simpan pemasukan uji</button>
        <button disabled={!enabled || !loaded?.snapshot.events.length} onClick={() => void mutate('correction')}>Koreksi transaksi uji</button>
        <button disabled={!enabled} onClick={() => void mutate('income', 'after')}>Uji respons hilang sesudah kirim</button>
        <button disabled={!enabled} onClick={() => void mutate('income', 'before')}>Uji putus sebelum kirim</button>
        <button disabled={busy || loaded?.status !== 'unresolved-before-commit'} onClick={() => void action(retry)}>Coba ulang pending identik</button>
        <button disabled={!enabled} onClick={() => void action(async () => {
          const note = await race(device.binding, device.target, loaded!.checkpoint!);
          await appear(await device.adapter.open(), note);
        })}>Balap dua klien Google</button>
        <button disabled={!enabled} onClick={() => download('gt2-dummy-proof.json', canonicalJson(loaded!.checkpoint))}>Unduh proof perangkat</button>
        <button disabled={!enabled} onClick={() => void action(async () => download('gt2-dummy-backup.json', await device.adapter.exportBackup()))}>Unduh cadangan</button>
        <label>Verifikasi cadangan terhadap checkpoint <input type="file" accept=".json,application/json" disabled={!enabled}
          onChange={event => void importBackup(event)}/></label>
      </div>
      <h3>Dua perangkat dengan proof yang sama</h3>
      <div className="actions">
        {[false, true].map(alt => <button key={String(alt)} disabled={!enabled} onClick={() => void action(async () => {
          const plan = await device.adapter.prepare(income(loaded!.observed.version + 1, alt), loaded!.checkpoint!);
          setPrepared(plan);
          setMessage('Kandidat ' + (alt ? 'B' : 'A') + ' siap. Kirim saat perangkat lain juga siap.');
        })}>Siapkan kandidat {alt ? 'B' : 'A'}</button>)}
        <button disabled={!enabled || !prepared} onClick={() => void action(sendPrepared)}>Kirim kandidat</button>
        <button disabled={busy || loaded?.status !== 'conflict-review'} onClick={() => void action(async () => {
          const now = await device.adapter.open();
          check(now.status === 'conflict-review' && sameTip(now.observed, loaded!.observed), 'Head berubah. Tinjau ulang.');
          await device.adapter.acceptConflict({ ...device.binding, ...now.observed });
          await appear(await device.adapter.open());
        })}>Terima head yang ditampilkan</button>
      </div>
    </section>}
    {google && <section aria-label="Recovery dan pengukuran">
      <button disabled={busy} onClick={() => void action(async () => setMessage(await recovery(google)))}>
        Uji recovery pada dummy terpisah
      </button>
      <p>Drive {google.stats.driveReads} baca / {google.stats.driveWrites} tulis · Sheets {google.stats.sheetsReads} baca /
        {' '}{google.stats.sheetsWrites} tulis · request terakhir {google.stats.lastMs} ms · maksimum {google.stats.slowestMs} ms</p>
    </section>}
  </main>;
}

if (import.meta.env.DEV && import.meta.env.MODE === 'connected-alpha' &&
  location.origin === 'http://localhost:5173' && location.pathname === '/connected-alpha.html') {
  createRoot(document.getElementById('root')!).render(<Harness />);
}
