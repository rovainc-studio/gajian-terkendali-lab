import { timeline } from './timing';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentType, FormEvent } from 'react';
import type { CheckpointDevice, Layout4, WorkbookTransport } from '../engineering/layout4/client';
import { initialState } from '../engineering/layout4/finance';
import type { Setup, State } from '../engineering/layout4/finance';
import { SheetsWorkbookError } from '../engineering/layout4/sheets-proof/protocol';
import { check, decode } from '../engineering/layout4/wire';
import { allocate, basisFor, budgetPresets, cycleAt } from '../engineering/m3_1-native/payday-plan';
import type { BudgetPreset } from '../engineering/m3_1-native/payday-plan';
import { parseIdr } from '../engineering/m3_1-native/money';
import { resolveBusinessDate } from '../engineering/m3_1-native/business-date';
import { authorize, loadIdentity } from '../src/google/oauth';
import type { GoogleSession } from '../src/google/oauth';
import { Button, Input, Select } from '../src/m2/ui';
import { ActivationHelp } from '../layout4-daily/customer-help';
import { RupiahField } from '../layout4-daily/rupiah-field';
import { hostedConnection, HostedAccountMismatch, HostedAuthorizationExpired, HostedOwnershipError } from './hosted-session';
import { beginPersistentAuth, closePersistentAuth, commercial, restorePersistentAuth } from './persistent-auth';
import { GoogleMark, HostedAuthPage, HostedLoading, WorkbookHelp } from './hosted-auth-page';
import './style.css';
import './hosted-auth-page.css';

declare const __GT2_HOSTED_CONNECTED_ORIGIN__: string;
declare const __GT2_HOSTED_CONNECTED_CLIENT_ID__: string;
declare const __GT2_PERSISTENT_HOSTED_SESSION__: boolean;
type Client = Layout4<WorkbookTransport, CheckpointDevice>;
type Connection = Awaited<ReturnType<typeof hostedConnection>>;
type Active = Awaited<ReturnType<Connection['open']>>;
const accountKey = 'gt2-hosted-tab-account';
const hintKey = 'gt2-hosted-tab-google-hint';
const logoutKey = 'gt2-hosted-logout-pending';
const persistent = typeof __GT2_PERSISTENT_HOSTED_SESSION__ === 'boolean' && __GT2_PERSISTENT_HOSTED_SESSION__;

function workbookRecovery(error: SheetsWorkbookError) {
  const advice = {
    'GT2-SEARCH': 'Pencarian di Google Drive belum selesai. Coba hubungkan ulang dengan akun Google pemilik jurnal.',
    'GT2-DUPLICATE': 'Ada beberapa spreadsheet GT2 untuk akun ini. Biarkan file apa adanya dan hubungi tim GT2 untuk memeriksa jurnal yang benar.',
    'GT2-BOOK': 'Google mengirim spreadsheet yang berbeda. Coba hubungkan ulang dengan akun pemilik jurnal. Jika masih gagal, hubungi tim GT2.',
    'GT2-TAB': error.detail === 'NAMA' ? 'Nama tab jurnal berbeda dari yang diharapkan GT2. Periksa detail bantuan.'
      : 'Susunan tab spreadsheet ini belum bisa dibuka di GT2. Periksa detail bantuan.',
    'GT2-SIZE': 'Ukuran spreadsheet ini belum sesuai untuk GT2. Biarkan baris dan kolom apa adanya dan hubungi tim GT2.',
    'GT2-GUARD': 'GT2 belum bisa memverifikasi riwayat jurnal. Biarkan file apa adanya dan hubungi tim GT2.',
    'GT2-RANGE': 'Google belum mengirim bagian jurnal yang diperlukan. Coba hubungkan ulang. Jika masih gagal, hubungi tim GT2.',
  }[error.code];
  return advice;
}

function tabAccount() {
  try {
    const value = sessionStorage.getItem(accountKey);
    return value && /^[0-9a-f]{64}$/.test(value) ? value : undefined;
  } catch { return undefined; }
}

function loginHint(identity: string) {
  try {
    const hint = JSON.parse(sessionStorage.getItem(hintKey) ?? 'null') as { identity?: string; email?: string } | null;
    return hint?.identity === identity && typeof hint.email === 'string' ? hint.email : undefined;
  } catch { return undefined; }
}

function pendingLogout() {
  try { return sessionStorage.getItem(logoutKey) === '1'; } catch { return false; }
}

export function hostedApp<Entry, History>(
  Daily: ComponentType<{ connected?: { client: Client; entries: Entry[]; pilotHistory?: History; readOnly?: boolean; welcome?: boolean;
    hosted?: { limit: number; notice?: string; spreadsheetUrl: string; email: string; logout: () => void; reconnect?: () => void; busy: boolean; rollover?: () => void; customerHelp?: boolean }; ownershipFailure: (error: unknown) => string | undefined } }>,
  history: (client: Client, replayed?: Active['replayed']) => Promise<{ entries: Entry[]; pilotHistory: History }>,
) {
  function Hosted() {
    const readOnly = new URLSearchParams(location.search).get('mode') === 'pemulihan-baca-saja';
    const supported = location.origin === __GT2_HOSTED_CONNECTED_ORIGIN__ && location.pathname === '/';
    const [receipt, setReceipt] = useState('');
    const [ready, setReady] = useState(false);
    const [preparing, setPreparing] = useState(persistent);
    const [sessionCheckFailed, setSessionCheckFailed] = useState(false);
    const [message, setMessage] = useState('');
    const [workbookIssue, setWorkbookIssue] = useState<SheetsWorkbookError>();
    const [busy, setBusy] = useState(false);
    const [connection, setConnection] = useState<Connection>();
    const [active, setActive] = useState<{ session: Active; entries: Entry[]; pilotHistory?: History; email: string; connection: Connection; welcome: boolean }>();
    const [account, setAccount] = useState(() => supported ? tabAccount() : undefined);
    const [chooseAccount, setChooseAccount] = useState(false);
    const [reconnect, setReconnect] = useState(false);
    const [expiresAt, setExpiresAt] = useState<number>();
    const [sessionOpen, setSessionOpen] = useState(false);
    const [logoutPending, setLogoutPending] = useState(() => supported && persistent && pendingLogout());
    const controller = useRef<AbortController>(new AbortController());
    const opened = useRef<Active | undefined>(undefined);
    const locked = useRef(false);
    const [loading, setLoading] = useState('Memeriksa sesi…');
    const opening = useRef<ReturnType<typeof timeline> | undefined>(undefined);
    useLayoutEffect(() => {
      if (!preparing && opening.current) {
        opening.current.finish(!!active);
        opening.current = undefined;
      }
    }, [preparing, active]);

    useEffect(() => {
      if (!supported) return;
      const close = () => { controller.current.abort(); opened.current?.close(); };
      const reload = (event: PageTransitionEvent) => { if (event.persisted) location.reload(); };
      window.addEventListener('pagehide', close);
      window.addEventListener('pageshow', reload);
      if (persistent) {
        if (pendingLogout()) {
          setReady(true);
          setPreparing(false);
        } else {
          const authResult = commercial ? new URLSearchParams(location.search).get('auth') : null;
          if (authResult) window.history.replaceState(null, '', '/');
          run(() => prepareSession(false, authResult));
        }
      } else {
        void loadIdentity().then(() => setReady(true)).catch((error: Error) => setMessage(error.message));
      }
      return () => {
        window.removeEventListener('pagehide', close);
        window.removeEventListener('pageshow', reload);
        close();
      };
    }, [supported]);

    useEffect(() => {
      if (expiresAt === undefined) return;
      const signal = controller.current.signal;
      const timer = window.setTimeout(() => {
        if (!signal.aborted) {
          if (commercial) {
            clearConnection();
            setSessionOpen(false);
            setMessage('Sesi GT2 berakhir. Hubungkan ulang Google.');
          } else setReconnect(true);
        }
      }, Math.min(2_147_483_647, Math.max(0, expiresAt - Date.now())));
      return () => window.clearTimeout(timer);
    }, [expiresAt]);

    function rememberAccount(identity?: string, email?: string) {
      setAccount(identity);
      try {
        if (identity === undefined) {
          sessionStorage.removeItem(accountKey);
          sessionStorage.removeItem(hintKey);
        } else {
          sessionStorage.setItem(accountKey, identity);
          if (email) sessionStorage.setItem(hintKey, JSON.stringify({ identity, email }));
        }
      } catch { /* The account hint is optional when tab storage is unavailable. */ }
    }

    function run(action: () => Promise<void>) {
      if (locked.current || !supported) return;
      locked.current = true;
      setBusy(true);
      setMessage('');
      setWorkbookIssue(undefined);
      const pending = action();
      const signal = controller.current.signal;
      void pending.catch((error: unknown) => {
        if (signal.aborted) return;
        if (error instanceof HostedAccountMismatch) setChooseAccount(true);
        if (error instanceof HostedAuthorizationExpired) {
          clearConnection();
          setSessionOpen(false);
        }
        if (error instanceof SheetsWorkbookError) {
          setConnection(undefined);
          setWorkbookIssue(error);
          setMessage(workbookRecovery(error));
          return;
        }
        setMessage(error instanceof Error ? error.message : 'Workbook belum dapat dibuka.');
      })
        .finally(() => { locked.current = false; setBusy(false); });
    }

    async function open(next: Connection, setup?: { opening: Setup; payday: number; salary: string; preset: BudgetPreset }) {
      const signal = controller.current.signal;
      opening.current?.next('journal');
      setLoading('Memverifikasi catatan…');
      const session = await next.open(setup?.opening);
      try {
        rememberAccount(next.identity, next.email);
        if (session.provisioned && setup) {
          try {
            await session.client.commit({ ...session.client.stamp(crypto.randomUUID()), kind: 'cycle',
              payload: { day: setup.payday, estimate: setup.salary } });
            const local = session.client.device.read().state;
            check(local && !local.pending, 'Pengaturan gajian belum terkonfirmasi.');
            const state = decode<State>(local.checkpoint);
            const basis = basisFor(undefined, setup.salary, false);
            await session.client.commit({ ...session.client.stamp(crypto.randomUUID()), kind: 'budget',
              payload: { start: cycleAt(state.today, state.payday).start, preset: setup.preset, basis,
                shares: allocate(setup.salary, setup.preset), includeExtra: false, overageAcknowledged: false } });
          } catch {
            signal.throwIfAborted();
            setConnection(undefined);
            throw new Error('Jurnal sudah tersedia. Hubungkan ulang dan periksa pengaturan gajian serta anggaran di Rencana.');
          }
        }
        const revision = session.client.device.read().revision;
        opening.current?.next('history');
        setLoading('Menyiapkan dashboard…');
        const list = session.outcome === 'pending' ? { entries: [] } : await history(session.client, session.provisioned ? undefined : session.replayed);
        check(await session.client.device.isCurrent(revision), 'Checkpoint berubah. Hubungkan ulang sebelum mencatat.');
        signal.throwIfAborted();
        opened.current?.close();
        opened.current = session;
        setActive({ session, ...list, email: next.email, connection: next, welcome: commercial && session.provisioned && !!setup });
      } catch (error) {
        session.close();
        throw error;
      }
    }

    async function connectToken(token: GoogleSession, signal: AbortSignal, serverIdentity?: string, transport?: typeof fetch) {
      signal.throwIfAborted();
      if (persistent) setSessionOpen(true);
      opening.current?.next('discovery');
      setLoading('Menghubungkan penyimpanan…');
      const next = await hostedConnection(token, signal, account, serverIdentity, undefined, readOnly, transport);
      signal.throwIfAborted();
      if (next.found) await open(next);
      else {
        check(!readOnly, 'Jurnal yang dapat dipulihkan tidak ditemukan.');
        check(!account, 'Workbook yang sebelumnya terhubung belum ditemukan. Periksa akses sebelum melanjutkan.');
        setConnection(next);
      }
      signal.throwIfAborted();
      setChooseAccount(false);
      setExpiresAt(token.expiresAt);
    }

    async function prepareSession(startLogin: boolean, authResult?: string | null) {
      const signal = controller.current.signal;
      opening.current = timeline('open', 'session');
      setLoading('Memeriksa sesi…');
      setPreparing(true);
      setSessionCheckFailed(false);
      try {
        const token = await restorePersistentAuth(signal).catch((error: unknown) => {
          if (!signal.aborted) setSessionCheckFailed(true);
          throw error;
        });
        signal.throwIfAborted();
        if (token) await connectToken(token, signal, token.owner, token.transport);
        else {
          setSessionOpen(false);
          if (startLogin) {
            setLoading('Membuka login Google…');
            await beginPersistentAuth(signal, receipt.trim());
          }
          else if (authResult) setMessage(authResult === 'license'
            ? 'Aktivasi belum berhasil. Periksa kode dan gunakan akun Google yang sesuai.'
            : 'Sesi Google belum tersedia. Coba hubungkan kembali.');
        }
      } finally {
        setReady(true);
        setPreparing(false);
      }
    }

    function login() {
      if (logoutPending) return;
      run(async () => {
        clearConnection();
        const signal = controller.current.signal;
        if (persistent) await prepareSession(true);
        else {
          const token = await authorize(__GT2_HOSTED_CONNECTED_CLIENT_ID__, signal, account && !chooseAccount ? '' : 'select_account',
            account && !chooseAccount ? loginHint(account) : undefined);
          await connectToken(token, signal);
        }
      });
    }

    function clearConnection() {
      controller.current.abort();
      opened.current?.close();
      opened.current = undefined;
      controller.current = new AbortController();
      setActive(undefined);
      setConnection(undefined);
      setReconnect(false);
      setExpiresAt(undefined);
    }

    function endSession() {
      clearConnection();
      rememberAccount(undefined);
      setChooseAccount(false);
      setMessage('');
      setWorkbookIssue(undefined);
      if (persistent) {
        setLogoutPending(true);
        try { sessionStorage.setItem(logoutKey, '1'); } catch { /* Cookie still needs to be revoked. */ }
        run(async () => {
          await closePersistentAuth(controller.current.signal);
          try { sessionStorage.removeItem(logoutKey); } catch { /* The server session is already closed. */ }
          setSessionOpen(false);
          setLogoutPending(false);
          setMessage('Anda sudah logout.');
        });
      }
    }

    function setup(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const text = (key: string) => String(data.get(key) ?? '').trim();
      run(async () => {
        check(connection, 'Hubungkan Google sebelum menyiapkan jurnal.');
        const salary = parseIdr(text('salary'), 'positive');
        const payday = Number(text('payday'));
        const preset = text('preset') as BudgetPreset;
        check(salary.ok && Number.isInteger(payday) && payday >= 1 && payday <= 31 && Object.hasOwn(budgetPresets, preset),
          'Isi tanggal gajian, estimasi gaji, dan pembagian anggaran.');
        const opening: Setup = {
          id: 'saldo-awal', actorId: 'pemilik', recordedAt: new Date().toISOString(),
          opening: {
            date: text('date'),
            accounts: [{ id: 'ops', label: text('ops'), type: 'operational' }, { id: 'save', label: text('save'), type: 'savings' }],
            balances: [{ accountId: 'ops', amount: text('opsBalance') }, { accountId: 'save', amount: text('saveBalance') }],
          },
        };
        initialState(opening);
        await open(connection, { opening, payday, salary: salary.value, preset });
      });
    }

    if (supported && preparing) return <HostedLoading message={loading} />;

    if (active) {
      const dashboard = <Daily key={active.session.spreadsheetUrl} connected={{ client: active.session.client, entries: active.entries, pilotHistory: active.pilotHistory, readOnly: active.session.readOnly, welcome: active.welcome,
        hosted: { limit: active.session.limit, spreadsheetUrl: active.session.spreadsheetUrl, email: active.email, customerHelp: commercial,
          logout: endSession, rollover: active.session.readOnly ? undefined : () => run(() => open(active.connection)), reconnect: reconnect ? login : undefined, busy, notice: message || (active.session.readOnly ? 'Pemulihan jurnal baca-saja.' : active.session.outcome === 'conflict'
          ? 'Perubahan tab lain tersimpan lebih dulu. Entri sebelumnya tidak tercatat. Periksa riwayat sebelum mencatat lagi.' : undefined) },
        ownershipFailure: error => {
          if (error instanceof HostedAuthorizationExpired && opened.current === active.session) setReconnect(true);
          if (error instanceof SheetsWorkbookError) return workbookRecovery(error);
          return error instanceof HostedOwnershipError || error instanceof HostedAuthorizationExpired ? error.message : undefined;
        } }} />;
      return persistent ? <div className="gt-hosted-dashboard">{dashboard}</div> : dashboard;
    }

    if (supported && persistent && !connection && (sessionCheckFailed || sessionOpen || logoutPending)) {
      return <HostedAuthPage onboarding>
        <p className="gt-auth-status" role="status">{message || 'Sesi GT2 belum bisa dipulihkan.'}</p>
        {!logoutPending && <Button onClick={() => run(() => prepareSession(false))} disabled={busy}>Coba lagi</Button>}
        {workbookIssue && <WorkbookHelp issue={workbookIssue} />}
        {(sessionOpen || logoutPending) && <Button variant="quiet" onClick={endSession} disabled={busy}>Logout</Button>}
      </HostedAuthPage>;
    }

    const today = resolveBusinessDate(new Date().toISOString());
    return <HostedAuthPage onboarding={!!connection}>
      {!supported ? <p role="status">{commercial ? 'Gunakan alamat GT2 yang disetujui.' : 'Gunakan alamat privat GT2 yang disetujui.'}</p> : <>
        <p className="gt-auth-status" data-issue={!!message || undefined} role="status">
          {busy ? 'Memverifikasi koneksi Google…' : message || (!ready ? 'Menyiapkan koneksi Google…' : '')}
        </p>
        {!connection ? <div className="gt-auth-actions">
          {commercial && !sessionOpen && !logoutPending &&
            <Input label="Kode aktivasi pembelian (pembeli baru)" value={receipt}
              onChange={event => setReceipt(event.target.value)} maxLength={2048}
              autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy} />}
          <Button disabled={!ready || busy || logoutPending} className="gt-auth-google" onClick={login}>
            <GoogleMark />{chooseAccount ? 'Pilih akun Google' : account || workbookIssue ? 'Hubungkan ulang Google' : 'Lanjutkan dengan Google'}
          </Button>
          {commercial && <ActivationHelp />}
          {workbookIssue && <WorkbookHelp issue={workbookIssue} />}
          {(account || sessionOpen || logoutPending) && <Button variant="quiet" className="gt-auth-logout" disabled={busy} onClick={endSession}>Logout</Button>}
        </div> :
          <form onSubmit={setup}>
            <fieldset disabled={busy}>
              <legend><h1>Siapkan keuanganmu</h1></legend>
              <p className="gt-auth-notice">Gunakan data fiktif selama Early Access.</p>
              <div className="fields">
                <Input name="payday" label="Hari gajian tiap bulan" type="number" min="1" max="31" step="1" defaultValue="1" required />
                <RupiahField name="salary" label="Estimasi gaji bulanan (Rp)" required />
                <Select name="preset" label="Pembagian anggaran" defaultValue="50/30/20">
                  {Object.keys(budgetPresets).map(preset => <option key={preset}>{preset}</option>)}
                </Select>
                <Input name="date" label="Tanggal saldo awal" type="date" required defaultValue={today.ok ? today.value : undefined}
                  max={today.ok ? today.value : undefined} />
                <Input name="ops" label="Rekening operasional" required maxLength={60} defaultValue="Kas operasional" />
                <RupiahField name="opsBalance" label="Saldo operasional (Rp)" required signed defaultValue="0" />
                <Input name="save" label="Rekening tabungan" required maxLength={60} defaultValue="Dana tabungan" />
                <RupiahField name="saveBalance" label="Saldo tabungan (Rp)" required signed defaultValue="0" />
              </div>
              <p>Jurnal pribadi akan dibuat di Google Drive akun ini.</p>
              {reconnect ? <Button onClick={login}>Hubungkan ulang Google</Button> :
                <Button type="submit" variant="primary">Mulai Mengatur Keuangan</Button>}
              <Button onClick={endSession}>Logout</Button>
            </fieldset>
          </form>}
      </>}
    </HostedAuthPage>;
  }
  return <Hosted />;
}
