import { useEffect, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import type { CheckpointDevice, Layout4, WorkbookTransport } from '../engineering/layout4/client';
import { check, encodeEqual } from '../engineering/layout4/wire';
import { Button, Input } from '../src/m2/ui';
import { ConnectedOwnershipError, ConnectedPilotStopped, connectDaily, prepareConnection, readTarget, readWitness } from './session';
import type { EntryMode } from './session';
import { initialState } from '../engineering/layout4/finance';
import type { Setup } from '../engineering/layout4/finance';
import { parseIdr } from '../engineering/m3_1-native/money';
import { time } from '../layout4-daily/fixture';
import { MvpGuide } from '../layout4-daily/MvpGuide';
import { RupiahInput } from '../layout4-daily/rupiah-field';
import { downloadKitIdentity, RecoveryKit } from './recovery-kit';
import './style.css';

declare const __GT2_CONNECTED_ACTUAL__: boolean;
declare const __GT2_CONNECTED_PILOT__: boolean;
declare const __GT2_BOUNDED_PILOT__: boolean;
declare const __GT2_CONNECTED_MVP__: boolean;
type Active = Awaited<ReturnType<typeof connectDaily>>;
type Gate = { resolve: () => void; reject: (error: Error) => void };

export function connectedApp<Entry, PilotHistory>(
  Daily: ComponentType<{ connected?: { client: Active['client']; entries: Entry[]; pilotHistory?: PilotHistory;
    ownershipFailure: (error: unknown) => string | undefined; readOnly?: boolean; halt?: () => Promise<void> } }>,
  history: (client: Layout4<WorkbookTransport, CheckpointDevice>) => Promise<Entry[]>,
  pilotHistory: (client: Layout4<WorkbookTransport, CheckpointDevice>) => Promise<{ entries: Entry[]; pilotHistory: PilotHistory }>,
) {
  function Connected() {
    const [opening, setOpening] = useState({ date: '2026-11-01', ops: 'Kas operasional', save: 'Dana simpanan',
      opsBalance: '900000', saveBalance: '80000' });
    const [config, setConfig] = useState<Awaited<ReturnType<typeof prepareConnection>>>();
    const [active, setActive] = useState<{ session: Active; entries: Entry[]; pilotHistory?: PilotHistory }>();
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState('Siapkan sesi fiktif secara eksplisit.');
    const [deviceCode, setDeviceCode] = useState('');
    const [consent, setConsent] = useState(false);
    const [durable, setDurable] = useState(false);
    const [target, setTarget] = useState('');
    const [proof, setProof] = useState('');
    const [sourceConfirmed, setSourceConfirmed] = useState(false);
    const [armed, setArmed] = useState(false);
    const [held, setHeld] = useState(false);
    const [usage, setUsage] = useState('');
    const session = useRef<AbortController>(new AbortController());
    const lock = useRef(false);
    const hold = useRef(false);
    const gate = useRef<Gate>(undefined);
    const createAttempted = useRef(false);

    useEffect(() => {
      const abort = () => session.current.abort();
      window.addEventListener('pagehide', abort);
      return () => window.removeEventListener('pagehide', abort);
    }, []);

    function initiate(action: () => Promise<void>) {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      void action().catch((error: unknown) => setStatus(error instanceof Error ? error.message : 'Sesi dummy berhenti.'))
        .finally(() => { lock.current = false; setBusy(false); });
    }

    function beforeWrite() {
      if (!hold.current) return Promise.resolve();
      hold.current = false;
      setArmed(false);
      return new Promise<void>((resolve, reject) => {
        gate.current = { resolve, reject };
        setHeld(true);
      });
    }

    const confirmSource = !__GT2_CONNECTED_ACTUAL__ || __GT2_BOUNDED_PILOT__;
    const readOnly = __GT2_BOUNDED_PILOT__ && config?.role === 'B';
    const openingAmountsValid = !__GT2_CONNECTED_MVP__ ||
      (parseIdr(opening.opsBalance).ok && parseIdr(opening.saveBalance).ok);

    function open(mode: EntryMode) {
      initiate(async () => {
        check(config && consent, 'Konfirmasi scope sesi dummy terlebih dahulu.');
        if (confirmSource && mode !== 'create') {
          check(sourceConfirmed, 'Pastikan sumber dan versi bukti sebelum membuka workbook.');
        }
        let setup: Setup | undefined;
        if (mode === 'create') {
          check(!readOnly && !createAttempted.current, 'Pembuatan sudah dicoba. Jangan ulangi.');
          if (__GT2_CONNECTED_PILOT__) {
            setup = { id: 'saldo-awal', actorId: 'aktor-sintetis', recordedAt: time, opening: {
              date: opening.date, accounts: [{ id: 'ops', label: opening.ops.trim(), type: 'operational' },
                { id: 'save', label: opening.save.trim(), type: 'savings' }],
              balances: [{ accountId: 'ops', amount: opening.opsBalance }, { accountId: 'save', amount: opening.saveBalance }],
            } };
            initialState(setup);
          }
          createAttempted.current = true;
        }
        const selection = mode === 'create' ? undefined : readTarget(target, config.run);
        const witness = mode === 'create' ? undefined : readWitness(proof);
        const connection = await connectDaily(config, mode, durable, session.current.signal, beforeWrite, selection, witness, setup);
        try {
          const device = connection.client.device;
          const { revision, state: local } = device.read();
          check(local && encodeEqual(local.proof, connection.witness), 'Checkpoint berubah sebelum sesi aktif.');
          const list = local.pending ? { entries: [] } : __GT2_CONNECTED_PILOT__ ? await pilotHistory(connection.client)
            : { entries: local.proof.head.version === 0 ? [] : await history(connection.client) };
          check(await device.isCurrent(revision), 'Checkpoint berubah sebelum sesi aktif. Gunakan bukti head yang sesuai.');
          setActive({ session: connection, ...list });
          setTarget(JSON.stringify(connection.target));
          setProof('');
          setSourceConfirmed(false);
          setStatus(local?.pending ? 'Checkpoint pending tersedia.' : 'Workbook dummy terverifikasi.');
        } catch (error) {
          if (__GT2_BOUNDED_PILOT__) await connection.halt();
          connection.close();
          throw error;
        }
      });
    }

    function stop() {
      session.current.abort();
      session.current = new AbortController();
      gate.current?.reject(new Error('Sesi ditutup sebelum kirim. Periksa pending setelah membuka ulang.'));
      gate.current = undefined;
      hold.current = false;
      setArmed(false);
      setHeld(false);
      setUsage('');
      active?.session.close();
      setActive(undefined);
      setStatus('Sesi ditutup. Autentikasi dan bukti terpisah diperlukan untuk membuka kembali.');
    }

    if (active) return <>
      <section aria-label="Sesi Connected Daily" className="connected-session">
        <p role="alert">{status}</p>
        <label>Identitas workbook dummy untuk dipindahkan secara privat
          <textarea readOnly value={target} rows={3} />
        </label>
        {confirmSource && <p>Simpan identitas dan bukti head terbaru di luar workbook dan perangkat ini.
          Simpan arsip secara privat dan terpisah dari bukti.</p>}
        <div className="controls">
          {__GT2_CONNECTED_PILOT__ && <Button onClick={() => downloadKitIdentity(target)}>Unduh identitas workbook</Button>}
          <Button onClick={stop}>Tutup sesi</Button>
          {!__GT2_BOUNDED_PILOT__ && <>
          <Button disabled={armed || held} onClick={() => { hold.current = true; setArmed(true); }}>Tahan kirim perubahan berikutnya</Button>
          <Button disabled={!held} onClick={() => {
            const next = gate.current;
            gate.current = undefined;
            setHeld(false);
            next?.resolve();
          }}>Kirim batch tertahan</Button>
          </>}
          <Button disabled={busy} onClick={() => initiate(async () => setUsage(JSON.stringify(await active.session.usage())))}>
            Lihat pemakaian run
          </Button>
        </div>
        {armed && <p role="status">Penulisan berikutnya akan ditahan setelah checkpoint pending.</p>}
        {held && <p role="status">Batch pending siap. Kirim sekali atau tutup untuk menguji pemulihan.</p>}
        {usage && <output>{usage}</output>}
      </section>
      <Daily connected={{ client: active.session.client, entries: active.entries, pilotHistory: active.pilotHistory,
        readOnly, halt: __GT2_BOUNDED_PILOT__ ? active.session.halt : undefined,
        ownershipFailure: error => error instanceof ConnectedOwnershipError || error instanceof ConnectedPilotStopped ? error.message : undefined }} />
    </>;

    return <main className={__GT2_CONNECTED_MVP__ ? 'connected-mvp-setup' : undefined}>
      <h1>{__GT2_CONNECTED_MVP__ ? 'Siapkan jurnal latihan' : __GT2_BOUNDED_PILOT__ ? 'GT2 Pilot terbatas · dummy'
        : __GT2_CONNECTED_PILOT__ ? 'GT2 Private Beta · latihan lokal' : 'Connected Daily Alpha'}</h1>
      <p>{__GT2_CONNECTED_ACTUAL__ ? 'Gunakan satu workbook fiktif privat dan akun uji yang disetujui.'
        : __GT2_CONNECTED_MVP__ ? 'Gunakan nominal fiktif. Workbook dan koneksi spreadsheet disimulasikan secara lokal.'
        : 'Gunakan fixture Drive dan Sheets lokal dengan angka fiktif.'}</p>
      <p role="status">{__GT2_CONNECTED_MVP__ && busy ? 'Sedang memverifikasi koneksi…' : status}</p>
      {__GT2_CONNECTED_MVP__ && <MvpGuide mode="connected" stage="setup" readOnly={readOnly} />}
      {__GT2_CONNECTED_PILOT__ && <RecoveryKit profile={__GT2_BOUNDED_PILOT__ ? 'pilot-actual' : 'pilot-fixture'} />}
      <fieldset disabled={busy} aria-busy={__GT2_CONNECTED_MVP__ ? busy : undefined}>
        <p><label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
          Saya menggunakan data fiktif dalam lingkup uji</label></p>
        <p><label><input type="checkbox" checked={durable} onChange={e => setDurable(e.target.checked)} />
          Simpan checkpoint dan pending dummy di browser ini</label></p>
        {!config ? <>
          {__GT2_BOUNDED_PILOT__ && <Input label="Kode perangkat pilot" type="password" autoComplete="off"
            value={deviceCode} onChange={event => setDeviceCode(event.target.value)} maxLength={128} />}
          <Button disabled={!consent} onClick={() => initiate(async () => {
            const activation = await prepareConnection(session.current.signal, deviceCode);
            setConfig(activation);
            setDeviceCode('');
            setStatus(activation.role === 'B' ? 'Sesi siap. Perangkat B hanya membaca.'
              : 'Sesi siap. Buat workbook baru atau pilih workbook dari identitas dan bukti terpisah.');
          })}>Siapkan koneksi</Button>
        </> : <>
          {__GT2_CONNECTED_PILOT__ && !readOnly && !target && !createAttempted.current && <details>
            <summary>Tanggal dan saldo awal workbook baru</summary>
            <div className="fields">
              <Input label="Tanggal saldo awal" type="date" max={time.slice(0, 10)} value={opening.date}
                onChange={e => setOpening({ ...opening, date: e.target.value })} />
              <Input label="Nama rekening operasional awal" value={opening.ops} maxLength={60}
                onChange={e => setOpening({ ...opening, ops: e.target.value })} />
              <Input label="Nama rekening simpanan awal" value={opening.save} maxLength={60}
                onChange={e => setOpening({ ...opening, save: e.target.value })} />
              {__GT2_CONNECTED_MVP__ ? <>
                <RupiahInput label="Saldo awal operasional (Rp)" signed value={opening.opsBalance}
                  onValueChange={opsBalance => setOpening(current => ({ ...current, opsBalance }))} />
                <RupiahInput label="Saldo awal simpanan (Rp)" signed value={opening.saveBalance}
                  onValueChange={saveBalance => setOpening(current => ({ ...current, saveBalance }))} />
                {!openingAmountsValid && <p>Isi kedua saldo dalam rupiah bulat. Gunakan Rp0 jika saldo kosong.</p>}
              </> : <>
                <Input label="Saldo awal operasional (Rp)" value={opening.opsBalance} maxLength={21}
                  onChange={e => setOpening({ ...opening, opsBalance: e.target.value })} />
                <Input label="Saldo awal simpanan (Rp)" value={opening.saveBalance} maxLength={21}
                  onChange={e => setOpening({ ...opening, saveBalance: e.target.value })} />
              </>}
            </div>
          </details>}
          <Button variant={__GT2_CONNECTED_MVP__ ? 'primary' : undefined}
            disabled={!consent || readOnly || createAttempted.current || !!target || !openingAmountsValid}
            onClick={() => open('create')}>Buat satu workbook dummy</Button>
          <p><label htmlFor="connected-target">Identitas workbook dummy</label>
            <textarea id="connected-target" value={target} onChange={e => {
              setTarget(e.target.value);
              setSourceConfirmed(false);
            }} maxLength={1024} rows={3} /></p>
          <p><label htmlFor="connected-proof">Bukti head tepercaya dari sumber terpisah</label>
            <textarea id="connected-proof" value={proof} onChange={e => {
              setProof(e.target.value);
              setSourceConfirmed(false);
            }} maxLength={8192} rows={3} /></p>
          {confirmSource && <>
            <p id="connected-proof-help">Gunakan bukti head terakhir yang diketahui dari sumber tepercaya di luar workbook.
              Jika bukti hilang atau versinya meragukan, hentikan pairing. Workbook dan bukti yang sama-sama usang bisa tampak cocok.</p>
            <p><label><input type="checkbox" aria-describedby="connected-proof-help" checked={sourceConfirmed}
              disabled={!target.trim() || !proof.trim()} onChange={e => setSourceConfirmed(e.target.checked)} />
              Saya memeriksa sumber dan versi bukti</label></p>
          </>}
          <div className="controls">
            <Button disabled={!consent || !target || !proof || (confirmSource && !sourceConfirmed)}
              onClick={() => open('pair')}>Pasangkan dengan bukti</Button>
            <Button disabled={!consent || !target || !proof || !durable || (confirmSource && !sourceConfirmed)}
              onClick={() => open('reopen')}>Buka checkpoint tersimpan</Button>
          </div>
        </>}
      </fieldset>
    </main>;
  }
  return <Connected />;
}
