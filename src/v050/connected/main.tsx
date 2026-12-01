import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { authorize, loadIdentity } from '../../google/oauth';
import { Button, Feedback, Icon, Select } from '../../m2/ui';
import { canonicalJson, check } from '../../native-preview/alpha/archive';
import { checkCheckpoint, parseCanonical } from '../../native-preview/alpha/incremental/model';
import type { Checkpoint } from '../../native-preview/alpha/incremental/model';
import type { Binding } from '../../native-preview/alpha/sheets/schema';
import { ReviewIncremental, verifyReviewBackup } from '../incremental';
import { App } from '../main';
import type { Action, Workspace } from '../notebook';
import { Panel, PanelHead, ScreenHead } from '../views';
import { diagnosticLabels, verifyConnectedDummy } from './diagnostic';
import { changeFor } from './fixture';
import { checkV050Binding, V050Google } from './google';
import { connectedProofStore, savedConnectedProofs } from './proof-store';

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
type Device = { binding: Binding; adapter: ReviewIncremental };
type Opened = Awaited<ReturnType<ReviewIncremental['open']>>;
const messages = {
  verified: 'Terverifikasi di Google Sheets',
  unpaired: 'Baca saja. Pasangkan bukti dari perangkat tepercaya.',
  'unresolved-before-commit': 'Simpan tertunda. Coba ulang kandidat yang sama.',
  'conflict-review': 'Perangkat lain menyimpan pada versi yang sama. Tinjau versi sebelum lanjut.',
};

function download(name: string, json: string) {
  const href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = href;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function ConnectedApp() {
  const [ready, setReady] = useState(false);
  const [google, setGoogle] = useState<V050Google>();
  const [saved, setSaved] = useState<Checkpoint[]>([]);
  const [choice, setChoice] = useState('');
  const [device, setDevice] = useState<Device>();
  const [opened, setOpened] = useState<Opened>();
  const [busy, setBusy] = useState<'checking' | 'saving' | 'diagnostic'>();
  const [fault, setFault] = useState('');
  const [message, setMessage] = useState('');
  const [frozen, setFrozen] = useState(false);
  const [recovery, setRecovery] = useState<Workspace>();
  const [progress, setProgress] = useState<number>();
  const working = useRef(false);
  const signal = useRef<AbortController | undefined>(undefined);

  const warmUp = () => loadIdentity().then(() => setReady(true));
  useEffect(() => {
    if (clientId) void warmUp().catch(() => setFault('Google Identity belum siap. Coba muat kembali.'));
    return () => signal.current?.abort();
  }, []);
  useEffect(() => {
    if (!google) return;
    const timeout = window.setTimeout(() => {
      disconnect();
      setFault('Sesi Google berakhir. Hubungkan kembali dan periksa status simpan.');
    }, Math.max(0, Math.min(google.expiresAt - Date.now(), 2_147_483_647)));
    return () => window.clearTimeout(timeout);
  }, [google]);

  async function run(task: () => Promise<void>, phase: typeof busy = 'checking', freeze = false) {
    if (working.current) return false;
    working.current = true;
    setBusy(phase);
    setFault('');
    setMessage('');
    try {
      await task();
      return true;
    } catch (error) {
      if (freeze) setFrozen(true);
      setFault(error instanceof Error ? error.message : 'Operasi dummy belum selesai.');
      return false;
    } finally {
      working.current = false;
      setBusy(undefined);
    }
  }

  function disconnect() {
    signal.current?.abort();
    signal.current = undefined;
    setGoogle(undefined);
    setOpened(undefined);
    setDevice(undefined);
    setFrozen(false);
    setProgress(undefined);
    setRecovery(undefined);
    setMessage('');
    setFault('');
  }

  function connect() {
    void run(async () => {
      check(clientId, 'Tetapkan ID OAuth publik M1 yang sudah tersedia.');
      if (!ready) { await warmUp(); return; }
      signal.current?.abort();
      const controller = new AbortController();
      signal.current = controller;
      const session = await authorize(clientId, controller.signal);
      const proofs = await savedConnectedProofs();
      controller.signal.throwIfAborted();
      setSaved(proofs);
      setChoice(proofs.at(-1)?.fileId ?? '');
      setGoogle(new V050Google(session, controller.signal));
    });
  }

  function publish(current: Device, loaded: Opened) {
    if (signal.current?.signal.aborted || !signal.current) return;
    setDevice(current);
    setOpened(loaded);
    setRecovery(undefined);
    setFrozen(false);
    setChoice(current.binding.fileId);
    if (loaded.status === 'verified') setSaved(proofs =>
      [...proofs.filter(row => row.fileId !== current.binding.fileId), loaded.observed]);
  }

  async function choose(proof: Checkpoint, pair = false) {
    check(google, 'Hubungkan akun pengujian dulu.');
    const { fileId, datasetId } = proof;
    const binding = { fileId, datasetId };
    checkV050Binding(binding);
    checkCheckpoint(binding, proof);
    const target = await google.open(binding);
    const store = connectedProofStore(binding);
    const adapter = new ReviewIncremental(target, store);
    const existing = await store.read();
    const loaded = pair && !existing ? await adapter.pair(proof) : await adapter.open();
    if (pair && existing) {
      // An existing witness remains authoritative. An import never replaces it.
      setMessage('Checkpoint perangkat ini tetap digunakan.');
    }
    publish({ binding, adapter }, loaded);
  }

  async function save(action: Action, version: number) {
    return run(async () => {
      check(device && opened?.status === 'verified' && !frozen && !recovery && opened.workspace.native.version === version,
        'Versi formulir berubah. Buka ulang dummy.');
      const verified = await device.adapter.commit(changeFor(action), opened.observed);
      check(verified.status === 'verified', 'Simpan belum terverifikasi.');
      publish(device, verified);
    }, 'saving', true);
  }

  const settings = <Panel className="v-connected-panel">
    <PanelHead title="Koneksi Google Sheets" />
    {!device && <p className="v-note">Gunakan akun uji M1 dan data contoh. Jangan masukkan data pribadi atau keuangan sungguhan.</p>}
    {!google ? <>
      {!clientId && <Feedback tone="pending">ID klien OAuth publik M1 perlu ditetapkan saat memulai preview.</Feedback>}
      <div className="v-actions"><Button variant="primary" disabled={!!busy || !clientId} onClick={connect}>
        <Icon name="shield-check-bold-duotone" />{ready ? 'Hubungkan akun uji Google' : 'Siapkan akses Google'}</Button></div>
    </> : <>
      <div className="v-actions">
        {!device && <Button variant="primary" disabled={!!busy} onClick={() => void run(async () => {
          const created = await google.create();
          const adapter = new ReviewIncremental(created.target, connectedProofStore(created.binding));
          publish({ binding: created.binding, adapter }, await adapter.pair(created.proof));
        }, 'saving')}>Buat spreadsheet dummy baru</Button>}
        <Button disabled={!!busy} onClick={() => {
          setDevice(undefined); setOpened(undefined); setFrozen(false); setRecovery(undefined); setMessage('Pilih dummy lain atau buat yang baru.');
        }}>{device ? 'Tutup dummy' : 'Pilih dummy'}</Button>
        <Button variant="quiet" onClick={disconnect}>Putuskan sesi</Button>
      </div>
      {!device && saved.length > 0 && <div className="v-connected-select">
        <Select label="Dummy tersimpan di perangkat" value={choice} onChange={event => setChoice(event.target.value)}>
          <option value="">Pilih dummy</option>
          {saved.map(proof => <option key={proof.fileId} value={proof.fileId}>
            Dummy {proof.datasetId.slice(9, 17)} · versi {proof.version}
          </option>)}
        </Select>
        <Button disabled={!!busy || !saved.some(proof => proof.fileId === choice)} onClick={() => void run(async () => {
          const proof = saved.find(item => item.fileId === choice);
          check(proof, 'Pilih dummy yang tersimpan.');
          await choose(proof);
        })}>Buka dummy tersimpan</Button>
      </div>}
      {!device && <label className="v-file">
        <span>Pasangkan bukti perangkat tepercaya</span>
        <input type="file" accept=".json,application/json" disabled={!!busy} onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          void run(async () => {
            check(file.size <= 4096, 'Ukuran bukti tidak sah.');
            await choose(parseCanonical(await file.text()) as Checkpoint, true);
          });
        }} />
      </label>}
      {device && opened && <>
        <Feedback tone={opened.status === 'verified' && !frozen ? 'success' : 'pending'}>
          {frozen ? 'Status simpan perlu diperiksa. Penyuntingan dijeda.' : messages[opened.status]}
        </Feedback>
        {opened.workspace.native.version >= 63 && <p className="v-note">Batas 64 versi tercapai. Dummy tersedia untuk dibaca dan dicadangkan.</p>}
        <div className="v-actions">
          {recovery && <Button onClick={() => { setRecovery(undefined); setMessage('Tampilan cadangan ditutup.'); }}>Tutup tampilan cadangan</Button>}
          <Button disabled={!!busy} onClick={() => void run(async () => publish(device, await device.adapter.open()), 'checking', true)}>
            Periksa dan buka ulang
          </Button>
          {opened.status === 'unresolved-before-commit' && <Button variant="primary" disabled={!!busy} onClick={() =>
            void run(async () => publish(device, await device.adapter.retry()), 'saving', true)}>Coba ulang simpan</Button>}
          {opened.status === 'conflict-review' && <Button disabled={!!busy} onClick={() =>
            void run(async () => publish(device, await device.adapter.acceptConflict(opened.observed)), 'checking', true)}>
            Terima versi Google {opened.observed.version}
          </Button>}
        </div>
        {opened.status === 'conflict-review' && <p className="v-note">Angka di aplikasi berasal dari checkpoint terakhir yang diterima. Menerima versi Google menyelesaikan konflik tanpa mengirim perubahan ini lagi.</p>}
        <details className="v-guide">
          <summary>Cadangan dan bukti</summary>
          <div className="v-actions">
            <Button disabled={!!busy || frozen || opened.status !== 'verified'} onClick={() => void run(async () => {
              const backup = await device.adapter.exportBackup();
              download('gt2-v050-backup.json', backup);
            })}>Unduh cadangan dummy</Button>
            <Button disabled={!!busy || frozen || opened.status !== 'verified'} onClick={() =>
              download('gt2-v050-proof.json', canonicalJson(opened.observed))}>Unduh bukti perangkat</Button>
          </div>
          <label className="v-file">
            <span>Buka cadangan terverifikasi (baca saja)</span>
            <input type="file" accept=".json,application/json" disabled={!!busy} onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              void run(async () => {
                const local = await connectedProofStore(device.binding).read();
                check(local && file.size <= 2_000_000, 'Cadangan atau checkpoint tidak tersedia.');
                const verified = await verifyReviewBackup(device.binding, await file.text(), local.accepted);
                setRecovery(verified.workspace);
                setMessage('Cadangan cocok dengan checkpoint dan sekarang dibuka untuk dibaca.');
              });
            }} />
          </label>
        </details>
      </>}
      <details className="v-guide" open={progress !== undefined ? true : undefined}>
        <summary>Diagnostik Google Sheets</summary>
        <p className="v-note">Jalankan satu urutan otomatis pada spreadsheet dummy baru. File yang sedang dibuka tetap terpisah.</p>
        <Button disabled={!!busy} onClick={() => void run(async () => {
          setProgress(0);
          const result = await verifyConnectedDummy(google, index => setProgress(index + 1));
          publish({ binding: result.binding, adapter: result.adapter }, result.opened);
          location.hash = 'pengaturan';
          setMessage('Lima pemeriksaan Google Sheets lulus.');
        }, 'diagnostic')}>Jalankan uji dummy Google</Button>
        {progress !== undefined && <ol className="v-test-list">{diagnosticLabels.map((item, index) =>
          <li key={item}>{item} · {index < progress ? 'Lulus' : index === progress && fault ? 'Gagal' : 'Menunggu'}</li>)}</ol>}
      </details>
    </>}
    {busy && <Feedback tone="processing">{busy === 'saving' ? 'Menyimpan dan memeriksa hasil Google Sheets…' :
      busy === 'diagnostic' ? 'Menjalankan pemeriksaan dummy…' : 'Memeriksa koneksi…'}</Feedback>}
    {message && <Feedback tone="success">{message}</Feedback>}
    {fault && <Feedback tone="error">{fault}</Feedback>}
  </Panel>;

  if (opened && opened.status !== 'unpaired') {
    const warning = recovery ? 'Tampilan cadangan terverifikasi · baca saja.' : frozen ? 'Status simpan perlu diperiksa. Angka berasal dari data terverifikasi terakhir.' :
      opened.status !== 'verified' ? messages[opened.status] : undefined;
    return <App connection={{
      state: recovery ?? opened.workspace, lock: Boolean(recovery) || frozen || opened.status !== 'verified', busy: Boolean(busy), save, settings,
      label: busy === 'saving' ? 'Menyimpan…' : warning ? 'Data contoh · Dijeda' : 'Data contoh · Terverifikasi',
      notice: warning,
    }} />;
  }

  return <div className="v050 v-connect-shell">
    <header className="v-topbar">
      <a className="v-brand" href="#pengaturan"><span className="v-brand-mark" aria-hidden="true">GT</span><strong>Gajian Terkendali</strong></a>
      <span className="v-dummy"><i />Data contoh</span>
    </header>
    <main className="v-content">
      <ScreenHead title="Pengaturan" subtitle="Hubungkan spreadsheet contoh GT2 v0.5.0." />
      {settings}
    </main>
  </div>;
}

if (import.meta.env.MODE === 'connected-alpha' &&
  location.origin === 'http://localhost:5173' && location.pathname === '/v050-connected.html') {
  createRoot(document.getElementById('root')!).render(<ConnectedApp />);
}
