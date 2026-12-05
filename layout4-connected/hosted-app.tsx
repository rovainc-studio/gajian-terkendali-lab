import { useEffect, useRef, useState } from 'react';
import type { ComponentType, FormEvent } from 'react';
import type { CheckpointDevice, Layout4, WorkbookTransport } from '../engineering/layout4/client';
import { initialState } from '../engineering/layout4/finance';
import type { Setup } from '../engineering/layout4/finance';
import { check } from '../engineering/layout4/wire';
import { resolveBusinessDate } from '../engineering/m3_1-native/business-date';
import { authorize, loadIdentity } from '../src/google/oauth';
import { Button, Input } from '../src/m2/ui';
import { RupiahField } from '../layout4-daily/rupiah-field';
import { hostedConnection, HostedAuthorizationExpired, HostedOwnershipError, hostedVersionCap } from './hosted-session';
import './style.css';

declare const __GT2_HOSTED_CONNECTED_ORIGIN__: string;
declare const __GT2_HOSTED_CONNECTED_CLIENT_ID__: string;
type Client = Layout4<WorkbookTransport, CheckpointDevice>;
type Connection = Awaited<ReturnType<typeof hostedConnection>>;
type Active = Awaited<ReturnType<Connection['open']>>;

export function hostedApp<Entry, History>(
  Daily: ComponentType<{ connected?: { client: Client; entries: Entry[]; pilotHistory?: History;
    hosted?: { limit: number; notice?: string }; ownershipFailure: (error: unknown) => string | undefined } }>,
  history: (client: Client) => Promise<{ entries: Entry[]; pilotHistory: History }>,
) {
  function Hosted() {
    const supported = location.origin === __GT2_HOSTED_CONNECTED_ORIGIN__ && location.pathname === '/';
    const [ready, setReady] = useState(false);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const [connection, setConnection] = useState<Connection>();
    const [active, setActive] = useState<{ session: Active; entries: Entry[]; pilotHistory?: History }>();
    const controller = useRef<AbortController>(new AbortController());
    const opened = useRef<Active | undefined>(undefined);
    const locked = useRef(false);

    useEffect(() => {
      if (!supported) return;
      const close = () => { controller.current.abort(); opened.current?.close(); };
      const reload = (event: PageTransitionEvent) => { if (event.persisted) location.reload(); };
      window.addEventListener('pagehide', close);
      window.addEventListener('pageshow', reload);
      void loadIdentity().then(() => setReady(true)).catch((error: Error) => setMessage(error.message));
      return () => {
        window.removeEventListener('pagehide', close);
        window.removeEventListener('pageshow', reload);
        close();
      };
    }, [supported]);

    function run(action: () => Promise<void>) {
      if (locked.current || !supported) return;
      locked.current = true;
      setBusy(true);
      setMessage('');
      void action().catch((error: unknown) => setMessage(error instanceof Error ? error.message : 'Workbook belum dapat dibuka.'))
        .finally(() => { locked.current = false; setBusy(false); });
    }

    async function open(next: Connection, setup?: Setup) {
      const session = await next.open(setup);
      try {
        const revision = session.client.device.read().revision;
        const list = session.outcome === 'pending' ? { entries: [] } : await history(session.client);
        check(await session.client.device.isCurrent(revision), 'Checkpoint berubah. Hubungkan ulang sebelum mencatat.');
        opened.current = session;
        setActive({ session, ...list });
      } catch (error) {
        session.close();
        throw error;
      }
    }

    function login() {
      run(async () => {
        const signal = controller.current.signal;
        const token = await authorize(__GT2_HOSTED_CONNECTED_CLIENT_ID__, signal);
        const next = await hostedConnection(token, signal);
        if (next.found) await open(next);
        else setConnection(next);
      });
    }

    function endSession() {
      controller.current.abort();
      opened.current?.close();
      opened.current = undefined;
      controller.current = new AbortController();
      setActive(undefined);
      setConnection(undefined);
      setMessage('');
    }

    function setup(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const text = (key: string) => String(data.get(key) ?? '').trim();
      run(async () => {
        check(connection, 'Hubungkan Google sebelum menyiapkan jurnal.');
        const opening: Setup = {
          id: 'saldo-awal', actorId: 'pemilik', recordedAt: new Date().toISOString(),
          opening: {
            date: text('date'),
            accounts: [{ id: 'ops', label: text('ops'), type: 'operational' }, { id: 'save', label: text('save'), type: 'savings' }],
            balances: [{ accountId: 'ops', amount: text('opsBalance') }, { accountId: 'save', amount: text('saveBalance') }],
          },
        };
        initialState(opening);
        await open(connection, opening);
      });
    }

    if (active) return <>
      <section className="connected-session" aria-label="Sesi Google">
        <Button onClick={endSession}>Tutup sesi Google</Button>
      </section>
      <Daily connected={{ client: active.session.client, entries: active.entries, pilotHistory: active.pilotHistory,
        hosted: { limit: hostedVersionCap, notice: active.session.outcome === 'conflict'
          ? 'Perubahan tab lain tersimpan lebih dulu. Entri sebelumnya tidak tercatat. Periksa riwayat sebelum mencatat lagi.' : undefined },
        ownershipFailure: error => error instanceof HostedOwnershipError || error instanceof HostedAuthorizationExpired
          ? error.message : undefined }} />
    </>;

    const today = resolveBusinessDate(new Date().toISOString());
    return <main className="connected-mvp-setup">
      <h1>Gajian Terkendali Alpha</h1>
      {!supported ? <p>Gunakan alamat Hosted Connected yang disetujui.</p> : <>
        <p>Gunakan data fiktif. Jurnal tersimpan di spreadsheet privat milik akun Google Anda.</p>
        <p role="status">{busy ? 'Memverifikasi koneksi…' : message}</p>
        {!connection ? <Button disabled={!ready || busy} variant="primary" onClick={login}>Masuk dengan Google</Button> :
          <form onSubmit={setup}>
            <fieldset disabled={busy}>
              <legend>Saldo awal jurnal</legend>
              <div className="fields">
                <Input name="date" label="Tanggal saldo awal" type="date" required defaultValue={today.ok ? today.value : undefined}
                  max={today.ok ? today.value : undefined} />
                <Input name="ops" label="Rekening operasional" required maxLength={60} defaultValue="Kas operasional" />
                <RupiahField name="opsBalance" label="Saldo operasional (Rp)" required signed defaultValue="0" />
                <Input name="save" label="Rekening simpanan" required maxLength={60} defaultValue="Dana simpanan" />
                <RupiahField name="saveBalance" label="Saldo simpanan (Rp)" required signed defaultValue="0" />
              </div>
              <Button type="submit" variant="primary">Buat spreadsheet pribadi</Button>
              <Button onClick={endSession}>Tutup sesi Google</Button>
            </fieldset>
          </form>}
      </>}
    </main>;
  }
  return <Hosted />;
}
