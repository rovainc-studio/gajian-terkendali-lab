import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { authorize, loadIdentity } from '../../../google/oauth';
import { Button, Card, Feedback } from '../../../m2/ui';
import { NativePreview } from '../../NativePreview';
import type { PreviewController, PreviewIssue } from '../../controller';
import { money } from '../../presentation';
import { canonicalJson, check } from '../archive';
import { IncrementalAlpha } from '../incremental/adapter';
import { checkLocal, verifyBackup } from '../incremental/checkpoint';
import { checkCheckpoint, MAX_ARCHIVE_BYTES, same } from '../incremental/model';
import type { Checkpoint, Intent } from '../incremental/model';
import type { Binding } from '../sheets/schema';
import { controllerFor, makeIntent } from './bridge';
import type { Opened } from './bridge';
import { ConnectedContext } from './control';
import type { MutationResult } from './control';
import { Diagnostics } from './Diagnostics';
import { seed } from './fixture';
import { indexedProofStore, savedProofs } from './idb';
import type { ConnectedTarget } from './scenarios';
import { ConnectedGoogle, connectedBinding, connectedVersionLimit } from './transport';
import '../../../m2/shell.css';
import '../../preview.css';
import './style.css';

const Context = ConnectedContext!;
const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
type Device = { binding: Binding; target: ConnectedTarget; adapter: IncrementalAlpha };
const stateMessages = {
  verified: 'Terverifikasi di Google Sheets',
  'unverified-first-open': 'Belum terverifikasi. Pasangkan proof dari perangkat tepercaya.',
  'unresolved-before-commit': 'Penyimpanan tertunda. Tunggu hasil baca ulang atau ulangi kandidat identik.',
  'conflict-review': 'Konflik versi. Tinjau head sebelum melanjutkan.',
};

function download(name: string, raw: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function ConnectedNative() {
  const [ready, setReady] = useState(false);
  const [google, setGoogle] = useState<ConnectedGoogle>();
  const [saved, setSaved] = useState<Checkpoint[]>([]);
  const [device, setDevice] = useState<Device>();
  const [loaded, setLoaded] = useState<Opened>();
  const [controller, setController] = useState<PreviewController>();
  const [view, setView] = useState(0);
  const [busy, setBusy] = useState<'checking' | 'saving'>();
  const [message, setMessage] = useState('Hubungkan akun uji M1 untuk menggunakan dummy.');
  const [error, setError] = useState('');
  const [frozen, setFrozen] = useState(false);
  const running = useRef(false);
  const session = useRef<AbortController>(undefined);
  const memoryRetry = useRef<{ intent: Intent; expected: Checkpoint }>(undefined);

  async function run(task: () => Promise<void>, phase: 'checking' | 'saving' = 'checking', freezeOnError = false) {
    if (running.current) return;
    running.current = true;
    setBusy(phase);
    setError('');
    try {
      await task();
    } catch (cause) {
      if (freezeOnError) setFrozen(true);
      setError(cause instanceof Error ? cause.message : 'Operasi dummy tidak selesai.');
    } finally {
      running.current = false;
      setBusy(undefined);
    }
  }

  async function refreshList() {
    const states = await savedProofs();
    for (const state of states) {
      connectedBinding(state.accepted);
      checkLocal(state.accepted, state);
    }
    setSaved(states.map(state => state.accepted));
  }

  function clear() {
    setDevice(undefined);
    setController(undefined);
    setLoaded(undefined);
    setFrozen(false);
    memoryRetry.current = undefined;
  }

  async function connect() {
    if (!ready) {
      await loadIdentity();
      setReady(true);
      setMessage('Google siap. Pilih akun uji M1 pada pop-up.');
      return;
    }
    check(clientId, 'Isi VITE_GOOGLE_CLIENT_ID M1.');
    const active = new AbortController();
    session.current = active;
    const token = await authorize(clientId, active.signal);
    await refreshList();
    setGoogle(new ConnectedGoogle(token, active.signal));
    setMessage('Akun uji terhubung. Buat dummy baru atau buka kembali.');
  }

  function publish(binding: Binding, opened: Opened, reopen = false) {
    setLoaded(opened);
    if (opened.checkpoint) {
      setController(controllerFor(opened.snapshot, binding.datasetId));
      setFrozen(false);
      memoryRetry.current = undefined;
      if (reopen) setView(current => current + 1);
    } else {
      setFrozen(true);
    }
  }

  async function useTarget(binding: Binding, target: ConnectedTarget, proof?: Checkpoint) {
    clear();
    const pinned = { fileId: binding.fileId, datasetId: binding.datasetId };
    const adapter = new IncrementalAlpha(pinned, target, indexedProofStore(pinned));
    setDevice({ binding: pinned, target, adapter });
    if (proof && !(await indexedProofStore(pinned).read())) await adapter.pair(proof);
    publish(pinned, await adapter.open(), true);
    await refreshList();
  }

  async function importProof(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || !google) return;
    await run(async () => {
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
    await run(async () => {
      check(file.size <= MAX_ARCHIVE_BYTES, 'Cadangan melampaui batas.');
      const verified = await verifyBackup(device.binding, await file.text(), loaded.checkpoint!);
      setMessage('Cadangan cocok dengan checkpoint versi ' + verified.tip.version + '.');
    });
  }

  const blocked = !loaded?.checkpoint || frozen || !!busy || loaded.observed.version + 1 >= connectedVersionLimit;
  async function commit<T, E extends PreviewIssue>(mutate: (candidate: PreviewController) => MutationResult<T, E>,
    onSaved: (value: T) => void, onIssue: (issue: E) => void) {
    if (blocked || !device || !controller || !loaded?.checkpoint) return;
    await run(async () => {
      const expected = loaded.checkpoint!;
      const result = makeIntent(controller, expected, mutate);
      if (!result.ok) { onIssue(result.error); return; }
      memoryRetry.current = { intent: result.intent, expected };
      publish(device.binding, await device.adapter.commit(result.intent, expected));
      setMessage('Perubahan tersimpan dan terverifikasi.');
      onSaved(result.value);
    }, 'saving', true);
  }

  async function retry() {
    if (!device || !memoryRetry.current) return;
    const attempted = memoryRetry.current;
    const proof = await indexedProofStore(device.binding).read();
    check(proof?.pending?.id === attempted.intent.id && same(proof.accepted, attempted.expected),
      'Kandidat identik tidak tersedia. Baca ulang dummy.');
    publish(device.binding, await device.adapter.commit(attempted.intent, attempted.expected), true);
    setMessage('Retry identik tersimpan dan terverifikasi.');
  }

  const status = busy === 'saving' ? 'Menyimpan dan memverifikasi di Sheets…'
    : busy ? 'Memeriksa Google Sheets…'
      : frozen && loaded?.status === 'verified' ? 'Penyimpanan dibekukan. Baca ulang dummy sebelum melanjutkan.'
        : loaded ? stateMessages[loaded.status] : message;
  const warning = <div className="sandbox-notice connected-notice">
    <strong>Native Connected · data dummy</strong>
    <p>Gunakan pilihan sintetis. Jangan masukkan data keuangan asli atau informasi pribadi.</p>
  </div>;

  const panel = <Card className="native-panel connected-panel">
    {warning}
    <p role="status" aria-live="polite">{status}{loaded && !busy && ' · Versi ' + loaded.observed.version}</p>
    {error && <Feedback tone="error">{error}</Feedback>}
    {loaded?.projection.cashStatus === 'confirmed' && !frozen && <p className="muted">
      Kas cocok: saldo rekening {money(loaded.projection.reconciliation.byAccount)} dan kas hasil arus{' '}
      {money(loaded.projection.reconciliation.byExternalCash)}. Selisih {money(loaded.projection.reconciliation.difference)}.
    </p>}
    {loaded?.status === 'conflict-review' && loaded.projection.cashStatus === 'confirmed' && <p>
      Versi ditemukan {loaded.observed.version} · Kas {money(loaded.projection.balances.tracked)}
      {' '}· Selisih {money(loaded.projection.reconciliation.difference)}. Tinjau sebelum menerima versi ini.
    </p>}
    {loaded && loaded.observed.version + 1 >= connectedVersionLimit && <p>Batas 64 versi dummy tercapai. Buat dummy baru.</p>}
    {device && <div className="connected-actions">
      <Button variant="secondary" disabled={!!busy} onClick={() => void run(async () =>
        publish(device.binding, await device.adapter.open(), true), 'checking', true)}>Baca ulang</Button>
      {loaded?.status === 'unresolved-before-commit' && memoryRetry.current && <Button disabled={!!busy}
        onClick={() => void run(retry, 'saving', true)}>Coba ulang kandidat identik</Button>}
      {loaded?.status === 'unresolved-before-commit' && !memoryRetry.current && <p>
        Kandidat hanya tersedia di tab asal. Baca ulang untuk memeriksa apakah Sheets sudah menerima perubahan.
      </p>}
      {loaded?.status === 'conflict-review' && <Button disabled={!!busy} onClick={() => void run(async () => {
        await device.adapter.acceptConflict({ ...device.binding, ...loaded.observed });
        publish(device.binding, await device.adapter.open(), true);
      }, 'checking', true)}>Terima versi {loaded.observed.version} yang ditinjau</Button>}
    </div>}
    {!clientId && <p>Isi <code>VITE_GOOGLE_CLIENT_ID</code> dari konfigurasi M1.</p>}
    {!google ? <Button variant="primary" disabled={!!busy || !clientId} onClick={() => void run(connect)}>
      {ready ? 'Hubungkan Google' : 'Siapkan Google'}
    </Button> : <>
      <details className="audit-receipt connected-disclosure" open={controller ? undefined : true}>
        <summary>File dummy dan sesi</summary>
        <div className="connected-actions">
          <Button disabled={!!busy} onClick={() => void run(async () => {
            const created = await google.create([seed[0]]);
            await useTarget(created.binding, created.target, created.proof);
          })}>Buat dummy baru</Button>
          {saved.map(proof => <Button key={proof.fileId} disabled={!!busy} onClick={() => void run(async () => {
            const binding = { fileId: proof.fileId, datasetId: proof.datasetId };
            await useTarget(binding, await google.open(binding));
          })}>Buka dummy {proof.datasetId.slice(14, 22)}</Button>)}
          <Button variant="quiet" disabled={!!busy} onClick={() => {
            session.current?.abort();
            setGoogle(undefined);
            clear();
            setError('');
            setMessage('Sesi lokal diputus. Hubungkan akun uji kembali.');
          }}>Putuskan sesi</Button>
        </div>
        <label className="connected-file">Pasangkan proof perangkat tepercaya
          <input type="file" accept=".json,application/json" disabled={!!busy} onChange={event => void importProof(event)} />
        </label>
        {device && loaded?.checkpoint && !frozen && <div className="connected-actions">
          <Button disabled={!!busy} onClick={() => download('gt2-dummy-proof.json', canonicalJson(loaded.checkpoint))}>Unduh proof perangkat</Button>
          <Button disabled={!!busy} onClick={() => void run(async () =>
            download('gt2-dummy-backup.json', await device.adapter.exportBackup()))}>Unduh cadangan</Button>
          <label className="connected-file">Verifikasi cadangan terhadap checkpoint
            <input type="file" accept=".json,application/json" disabled={!!busy} onChange={event => void importBackup(event)} />
          </label>
        </div>}
      </details>
      <Diagnostics google={google} busy={!!busy} run={async task => run(async () => {
        await task();
        await refreshList();
      })} />
    </>}
    {loaded && !busy && message.startsWith('Cadangan') && <p role="status">{message}</p>}
  </Card>;

  if (!controller) return <main className="content native-content connected-start">
    <header className="page-head"><div><h1>Gajian Terkendali</h1><p className="muted">Private Alpha Connected</p></div></header>
    {panel}
  </main>;

  return <Context.Provider value={{ blocked, commit, panel, notice: <>
    {warning}
    {(busy || frozen) && <p role="status">{status}</p>}
    {error && <Feedback tone="error">{error}</Feedback>}
  </> }}><NativePreview key={view} controller={controller} /></Context.Provider>;
}

export function mountConnected(root: HTMLElement) {
  createRoot(root).render(<ConnectedNative />);
}

if (import.meta.env.DEV && import.meta.env.MODE === 'connected-alpha' &&
  location.origin === 'http://localhost:5173' && location.pathname === '/connected-alpha.html') {
  mountConnected(document.getElementById('root')!);
}
