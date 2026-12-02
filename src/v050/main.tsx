import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Dialog, Feedback, Icon, Input, Select } from '../m2/ui';
import { AccountForm } from '../native-preview/AccountForm';
import type { AccountEditor } from '../native-preview/AccountForm';
import { CategoryBadge, CategoryForm } from '../native-preview/CategoryForm';
import type { CategoryEditor } from '../native-preview/CategoryForm';
import { AdjustmentForm, CancellationForm, TransactionForm } from '../native-preview/FinanceForms';
import { ConnectedContext } from '../native-preview/alpha/connected/control';
import type { ConnectedControls } from '../native-preview/alpha/connected/control';
import { budgetGroups } from '../native-preview/categories';
import type { CategoryStyle } from '../native-preview/categories';
import type { PreviewIssue, ReviewedTransaction, TransactionCommand } from '../native-preview/controller';
import { accountTypes, issueMessage, money } from '../native-preview/presentation';
import { Debts } from './debts';
import { controllerFor, MockNotebook, mockVersionLimit } from './notebook';
import type { Action, Workspace } from './notebook';
import { captureNative } from './native-intent';
import { Planning } from './planning';
import { compareReports } from './report';
import { Reports } from './reports';
import type { ReportDrill } from './reports';
import { LocalScenario } from './scenario';
import { DebtLab } from './debt-lab';
import { FinancialCalendar } from './financial-calendar';
import { currentWorkspace } from './daily-session';
import type { DailySession } from './daily-session';
import { DailyRecovery } from './daily-recovery';
import { activity, dateText, Feed, Overview, Panel, PanelHead, ScreenHead } from './views';

const links = [
  { id: 'ringkasan', label: 'Ringkasan', icon: 'home-2' },
  { id: 'riwayat', label: 'Riwayat', icon: 'bill-list' },
  { id: 'rencana', label: 'Rencana', icon: 'calendar' },
  { id: 'laporan', label: 'Laporan', icon: 'bill-list' },
  { id: 'utang', label: 'Utang', icon: 'book' },
  { id: 'rekening', label: 'Rekening', icon: 'wallet' },
  { id: 'pengaturan', label: 'Pengaturan', icon: 'settings' },
];
const MockContext = ConnectedContext!;
const blank = { kind: '', account: '', category: '', start: '', end: '', status: '' };
type Editor = { kind: 'entry'; command: TransactionCommand } | { kind: 'correct' | 'cancel'; revision: ReviewedTransaction }
  | { kind: 'account'; account: AccountEditor } | { kind: 'adjust'; account: NonNullable<AccountEditor['row']>['account'] }
  | { kind: 'category'; category: CategoryEditor } | { kind: 'mapping'; id: string } | { kind: 'filters' | 'reset' | 'setup' };

const route = (local: boolean) => {
  const id = location.hash.slice(1);
  if (local && (id === 'kalender' || id === 'uji-utang')) return id;
  return links.find(link => link.id === id)?.id ?? 'ringkasan';
};

export type ConnectedSurface = {
  state: Workspace; lock: boolean; busy: boolean; label: string; notice?: string; settings: ReactNode;
  save(action: Action, version: number): Promise<boolean>;
};

export function App({ connection, dailySession, initialDark = false }: {
  connection?: ConnectedSurface; dailySession?: DailySession; initialDark?: boolean;
} = {}) {
  const daily = import.meta.env.DEV && !connection ? dailySession : undefined;
  const localPreview = import.meta.env.DEV && !connection && !daily;
  const [notebook, setNotebook] = useState(() => connection || daily ? undefined : new MockNotebook());
  const [localState, setState] = useState(() => daily?.initial ?? notebook?.read());
  const source = connection?.state ?? localState!;
  const [clockTime, setClockTime] = useState(() => {
    if (!daily) return;
    const now = daily.clock().toISOString();
    return now < daily.openedAt ? daily.openedAt : now;
  });
  const state = useMemo(() => daily && clockTime ? currentWorkspace(source, clockTime) : source, [daily, source, clockTime]);
  const locked = Boolean(connection?.lock || daily?.pending) || state.native.version >= mockVersionLimit - 1;
  const [screen, setScreen] = useState(() => route(localPreview));
  const [reportVisited, setReportVisited] = useState(screen === 'laporan');
  const [reportDrill, setReportDrill] = useState<ReportDrill>();
  const [categoryQuery, setCategoryQuery] = useState('');
  const [dark, setDark] = useState(import.meta.env.DEV && initialDark);
  const [editor, setEditor] = useState<Editor>();
  const [fault, setFault] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(blank);
  const [draft, setDraft] = useState(blank);
  const [categories, setCategories] = useState(false);
  const [includeHidden, setIncludeHidden] = useState(false);
  const [mapping, setMapping] = useState<CategoryStyle['budgetGroup']>('');
  const [receipt, setReceipt] = useState('');
  const isBusy = busy || Boolean(connection?.busy);
  const blocked = isBusy || locked;
  const revision = useMemo(() => controllerFor(state.native, clockTime), [state.native, clockTime]);
  const writing = useRef(false);
  const projection = revision.projection;
  const balances = projection.ok && projection.value.cashStatus === 'confirmed' ? projection.value : undefined;
  const version = state.native.version;
  const remainingWrites = mockVersionLimit - 1 - version;
  const startEntry = (categoryId?: string) => {
    if (blocked) return;
    const time = daily?.clock().toISOString();
    const controller = time && currentWorkspace(state, time) !== state ? controllerFor(state.native, time) : revision;
    const command = controller.startTransaction();
    if (!command) return;
    const category = localPreview && categoryId && state.native.categories.find(row => row.id === categoryId && !row.archived && row.kind === 'expense');
    open({ kind: 'entry', command: category
      ? { ...command, draft: { ...command.draft, kind: 'expense', categoryId: category.id, destination: '', amount: '', fee: '0', note: '' } }
      : command });
  };

  useEffect(() => {
    const onRoute = () => {
      const next = route(localPreview);
      setScreen(next); setEditor(undefined); setFault('');
      if (next === 'laporan') setReportVisited(true);
      window.scrollTo(0, 0);
      requestAnimationFrame(() => document.querySelector<HTMLElement>('.v-head h1:not([hidden] *)')?.focus({ preventScroll: true }));
    };
    window.addEventListener('hashchange', onRoute);
    return () => window.removeEventListener('hashchange', onRoute);
  }, [localPreview]);

  useEffect(() => {
    if (!daily) return;
    const refreshDay = () => {
      const time = daily.clock().toISOString();
      if (currentWorkspace(state, time) !== state) setClockTime(time);
    };
    const interval = window.setInterval(refreshDay, 15_000);
    window.addEventListener('focus', refreshDay);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', refreshDay); };
  }, [daily, state]);

  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, [dark]);
  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const open = (newEditor: Editor) => {
    if (blocked && newEditor.kind !== 'filters' && newEditor.kind !== 'reset' && newEditor.kind !== 'setup') return;
    setFault(''); setEditor(newEditor);
  };
  const close = () => { setEditor(undefined); setFault(''); };
  const select = (id: string) => { location.hash = id; };

  async function write(action: Action, time?: string) {
    if (writing.current || blocked) return false;
    writing.current = true;
    setBusy(true); setFault(''); setToast('');
    try {
      if (connection) {
        if (!await connection.save(action, version)) return false;
        setToast('Terverifikasi di Google Sheets.');
      } else if (daily) {
        const submittedAt = time ?? daily.clock().toISOString();
        setState(await daily.commit(version, action, submittedAt));
        setClockTime(previous => previous && previous > submittedAt ? previous : submittedAt);
        setToast('Perubahan terverifikasi di tab ini.');
      } else {
        setState(await notebook!.commit(version, action));
        setToast('Tersimpan selama tab ini dibuka.');
      }
      return true;
    } catch (error) {
      setFault(error instanceof Error ? error.message : 'Perubahan belum tersimpan.');
      return false;
    } finally {
      writing.current = false; setBusy(false);
    }
  }

  async function recoverDaily(action: 'export' | 'retry' | File) {
    if (!daily || writing.current) return;
    writing.current = true;
    setBusy(true); setFault(''); setToast('');
    try {
      if (action === 'export') {
        const raw = await daily.exportBackup();
        const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'gt2-harian-sintetis-v' + version + '.json';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
        setToast('Cadangan JSON siap disimpan.');
      } else {
        if (action === 'retry') {
          setState(await daily.reopen());
          setToast('Buku terverifikasi.');
        } else {
          if (action.size > 4_000_000) throw new Error('Berkas cadangan terlalu besar.');
          setState(await daily.verifyBackup(await action.text()));
          setToast('Cadangan cocok dengan bukti. Versi buku terverifikasi.');
        }
        const observedAt = daily.clock().toISOString();
        setClockTime(previous => previous && previous > observedAt ? previous : observedAt);
      }
    } catch (error) {
      setFault(error instanceof Error ? error.message : 'Cadangan atau buku belum dapat diverifikasi.');
    } finally {
      writing.current = false; setBusy(false);
    }
  }

  const controls: ConnectedControls = {
    ...(daily ? { syntheticFreeInput: true } : {}),
    blocked, panel: null, notice: fault || connection?.notice ? <Feedback tone="error">{fault || connection?.notice}</Feedback> : null,
    async commit(mutate, onSaved, onIssue) {
      if (blocked) return;
      const time = daily?.clock().toISOString();
      const candidate = controllerFor(state.native, time);
      const result = mutate(candidate);
      if (!result.ok) { onIssue(result.error); return; }
      if (await write({ kind: 'native', command: captureNative(candidate) }, time)) onSaved(result.value);
    },
  };

  function drill(scope: ReportDrill) {
    setReportDrill(scope); setFilters({ ...blank, start: scope.range.start, end: scope.range.end, status: 'true' });
    setSearch(''); setCategories(false); select('riwayat');
  }
  function clearFilters() { setFilters(blank); setReportDrill(undefined); }
  const ledger = useMemo(() => activity(state, revision), [state, revision]);
  const drilled = useMemo(() => reportDrill ? compareReports(state, reportDrill.range).current : null, [state, reportDrill]);
  const sourceReport = drilled && 'totals' in drilled ? drilled : null;
  const drilledCategory = sourceReport?.categories.find(row => row.key === reportDrill?.categoryKey);
  const reportIds = reportDrill ? new Set(reportDrill.categoryKey ? drilledCategory?.contributions.keys() : sourceReport?.eventIds) : null;
  const categorySearch = categoryQuery.trim().toLocaleLowerCase('id-ID');
  const matchingCategories = state.native.categories.filter(row =>
    (row.name + ' ' + (row.budgetGroup ? budgetGroups[row.budgetGroup] : '')).toLocaleLowerCase('id-ID').includes(categorySearch));
  const recentExpense = localPreview && ledger.find(row => row.active && row.kind === 'expense' &&
    state.native.categories.some(category => category.id === row.categoryId && !category.archived));
  const recentCategory = recentExpense && state.native.categories.find(category => category.id === recentExpense.categoryId);
  const query = search.trim().toLocaleLowerCase('id-ID');
  const filtered = ledger.filter(row =>
    (!reportIds || reportIds.has(row.id)) && (!query || [row.title, row.category, row.account, row.amount, money(row.amount), row.reason].some(value => value?.toLocaleLowerCase('id-ID').includes(query))) &&
    (!filters.kind || row.kind === filters.kind) && (!filters.account || row.accounts.includes(filters.account)) &&
    (!filters.category || row.categoryId === filters.category) && (!filters.start || row.date >= filters.start) &&
    (!filters.end || row.date <= filters.end) && (!filters.status || String(row.active) === filters.status)
  );
  const drilledTotal = drilledCategory && filtered.reduce((sum, row) => sum + (drilledCategory.contributions.get(row.id) ?? 0n), 0n);
  const filterCount = Object.values(filters).filter(Boolean).length;
  const byAccount = new Map(balances?.balances.accounts.map(row => [row.accountId, row.balance]));
  const registry = revision.registry;
  const accounts = registry.ok ? registry.value.accounts : [];
  function revise(id: string, kind: 'correct' | 'cancel') {
    const controller = daily ? controllerFor(state.native, daily.clock().toISOString()) : revision;
    const result = controller.startTransactionChange(id);
    if (result.ok) open({ kind, revision: result.value });
    else setFault(issueMessage(result.error));
  }
  function navigate(mobile = false) {
    return <nav className={mobile ? 'v-bottom' : 'v-nav'} aria-label={mobile ? 'Navigasi seluler' : 'Navigasi utama'}>
      {links.filter(link => !mobile || !['rekening', 'utang'].includes(link.id)).map(link => <a key={link.id} href={'#' + link.id}
        aria-current={screen === link.id || screen === 'kalender' && link.id === 'rencana' ||
          screen === 'uji-utang' && !mobile && link.id === 'utang' ||
          mobile && ['rekening', 'utang', 'uji-utang'].includes(screen) && link.id === 'pengaturan' ? 'page' : undefined}>
        <Icon name={link.icon + '-broken'} /><span>{mobile && link.id === 'pengaturan' ? 'Lainnya' : link.label}</span></a>)}
    </nav>;
  }

  return <MockContext.Provider value={controls}>
    <div className="v050">
      <a className="v-skip" href="#isi-utama" onClick={event => {
        event.preventDefault(); document.querySelector<HTMLElement>('.v-head h1:not([hidden] *)')?.focus();
      }}>Langsung ke isi</a>
      <aside className="v-sidebar">
        <a className="v-brand" href="#ringkasan"><span className="v-brand-mark" aria-hidden="true">GT</span><strong>Gajian<br />Terkendali</strong></a>
        {navigate()}
        <div className="v-sidebar-footer"><span /> GT2 {connection ? 'v0.5.0' : 'v0.6.0'}</div>
      </aside>
      <div className="v-body">
        <header className="v-topbar">
          <a className="v-brand v-mobile-brand" href="#ringkasan"><span className="v-brand-mark" aria-hidden="true">GT</span><strong>Gajian Terkendali</strong></a>
          <div className="v-top-actions">
            {screen !== 'ringkasan' && screen !== 'uji-utang' && <Button aria-label="Catat" className="v-top-entry" variant="quiet" disabled={blocked} onClick={() => startEntry()}>
              <Icon name="add-circle-bold-duotone" /><span>Catat</span></Button>}
            <span className="v-dummy" aria-live="polite" title={balances ? "Data contoh · kas direkonsiliasi" : "Data contoh · kas belum terkonfirmasi"}><i />{connection?.label ?? (daily ? 'Data sintetis · harian' : balances ? "Data contoh" : "Kas belum terkonfirmasi")}</span>
            <Button className="v-theme" aria-label="Tema gelap" aria-pressed={dark} onClick={() => setDark(value => !value)}>
              <svg className="theme-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round">
                <g className="theme-sun"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4" /></g>
                <path className="theme-moon" d="M20.2 15.1A8.7 8.7 0 0 1 8.9 3.8a8.7 8.7 0 1 0 11.3 11.3Z" />
              </svg>
            </Button>
          </div>
        </header>
        <main className="v-content" id="isi-utama">
          {connection?.notice && screen !== 'pengaturan' && <Feedback tone="pending">
            {connection.notice} <button className="v-status-link" onClick={() => select('pengaturan')}>Buka Pengaturan</button>
          </Feedback>}
          {daily?.pending && screen !== 'pengaturan' && <Feedback tone="pending">
            Ada simpan yang belum terverifikasi. <button className="v-status-link" onClick={() => select('pengaturan')}>Buka Pengaturan</button>
          </Feedback>}
          {daily && remainingWrites === 0 && screen !== 'pengaturan' && <Feedback tone="pending">
            Buku telah mencapai batas uji. <button className="v-status-link" onClick={() => select('pengaturan')}>Buka cadangan di Pengaturan</button>
          </Feedback>}
          {daily && screen === 'ringkasan' && <p className="v-note">Saldo kas mengikuti transaksi terkonfirmasi. Estimasi gaji dan sisa alokasi hanya memengaruhi Rencana.</p>}
          {screen === 'ringkasan' && <Overview state={state} controller={revision} onEntry={() => startEntry()} select={select} blocked={blocked}
            recent={recentCategory ? { label: recentCategory.name, open: () => startEntry(recentCategory.id) } : undefined}
            activityRows={ledger} />}
          {reportVisited && <div className="v-report-view" hidden={screen !== 'laporan'} inert={screen !== 'laporan'}>
            <Reports state={state} drill={drill} local={localPreview} />
          </div>}
          {screen === 'rencana' && <Planning state={state} busy={blocked} fault={fault || connection?.notice || ''} write={write}
            freeInput={Boolean(daily)}
            daily={localPreview && <LocalScenario state={state} />}
            calendar={localPreview && <a className="button secondary" href="#kalender"><Icon name="calendar-broken" />Kalender &amp; target</a>} />}
          {screen === 'utang' && (daily ? <>
            <ScreenHead title="Utang & cicilan" subtitle="Uji pencatatan utang tersedia di skenario terpisah." />
            <a className="button secondary" href="/v050.html#utang" target="_blank" rel="noopener">Buka skenario utang sintetis</a>
          </> : <Debts state={state} busy={blocked} fault={fault || connection?.notice || ''} write={write}
            preview={localPreview && <><a className="button secondary" href="#uji-utang">Prototipe utang</a>
              <a className="button quiet" href="#kalender">Kalender</a></>} />)}
          {localPreview && screen === 'kalender' && <FinancialCalendar state={state} />}
          {localPreview && screen === 'uji-utang' && <DebtLab />}
          {screen === 'riwayat' && <>
            <ScreenHead title="Riwayat" subtitle="Temukan transaksi dan tinjau perubahannya." actions={
              <Button onClick={() => setCategories(value => !value)} aria-expanded={categories}>{categories ? 'Tutup kategori' : 'Kelola kategori'}</Button>} />
            {categories && <Panel>
              <PanelHead title="Kategori" action={<Button variant="primary" disabled={blocked} onClick={() => open({ kind: 'category', category: { expectedVersion: version } })}>Tambah kategori</Button>} />
              <Input label="Cari kategori" type="search" value={categoryQuery} onChange={event => setCategoryQuery(event.target.value)} maxLength={60} />
              {!matchingCategories.length && <p className="v-empty">Tidak ada kategori yang cocok.</p>}
              <ul className="v-simple-list">{matchingCategories.map(category => <li key={category.id}>
                <div><CategoryBadge category={category} /><small>{category.archived ? 'Diarsipkan' :
                  category.kind === 'expense' ? (category.budgetGroup ? budgetGroups[category.budgetGroup] : 'Belum dipetakan') : ''}</small></div>
                <div className="v-actions">
                  {category.kind === 'expense' && !category.archived && <Button variant="quiet" disabled={blocked} onClick={() => {
                    setMapping(category.budgetGroup); open({ kind: 'mapping', id: category.id });
                  }}>Petakan</Button>}
                  <Button variant="quiet" disabled={blocked} onClick={() => open({ kind: 'category', category: { expectedVersion: version, category } })}>Kelola</Button>
                </div></li>)}</ul>
            </Panel>}
            <Panel className="v-history">
              <div className="v-history-tools">
                <Input label="Cari transaksi" type="search" maxLength={60} placeholder="Cari transaksi" value={search} onChange={event => setSearch(event.target.value)} />
                <Button className="v-filter" onClick={() => { setDraft(filters); open({ kind: 'filters' }); }}>
                  <Icon name="menu-dots-bold-duotone" />Filter{filterCount > 0 && ' (' + filterCount + ')'}</Button>
              </div>
              <p className="v-note" aria-live="polite">{filtered.length} transaksi {(filterCount > 0 || reportDrill) && <Button variant="quiet" onClick={clearFilters}>Hapus filter</Button>}</p>
              {reportDrill && <div className="v-inline v-report-drill">
                <div><strong>Dari Laporan · {reportDrill.label}</strong>
                  {reportDrill.categoryKey && sourceReport && <small>Jumlah pada baris yang ditampilkan {money(String(drilledTotal ?? 0n))}</small>}
                  {!sourceReport && <small>Rincian belum terkonfirmasi.</small>}</div>
                <Button variant="quiet" onClick={() => select('laporan')}>Kembali ke laporan</Button></div>}
              {fault && !editor && <Feedback tone="error">{fault}</Feedback>}
              <Feed grouped rows={filtered} contributions={drilledCategory?.contributions} actions={blocked ? undefined : revise} />
            </Panel>
          </>}
          {screen === 'rekening' && <>
            <ScreenHead title="Rekening" subtitle="Kelola rekening operasional dan tabungan." actions={
              <Button variant="primary" disabled={blocked} onClick={() => open({ kind: 'account', account: { expectedVersion: version } })}>Tambah rekening</Button>} />
            <Panel><PanelHead title="Saldo per rekening" action={<Button variant="quiet" aria-pressed={includeHidden}
              onClick={() => setIncludeHidden(value => !value)}>{includeHidden ? 'Rekening terlihat saja' : 'Tampilkan tersembunyi'}</Button>} />
              <ul className="v-simple-list">{accounts.filter(row => includeHidden || row.status === 'active').map(row => <li key={row.account.id}>
                <div><strong>{row.account.label}</strong><small>{accountTypes[row.account.type]}{row.status === 'hidden' && ' · Disembunyikan'}</small>
                  <div className="v-actions">
                    <Button variant="quiet" disabled={blocked} onClick={() => open({ kind: 'account', account: { expectedVersion: version, row } })}>Kelola</Button>
                    {row.status === 'active' && <Button variant="quiet" disabled={blocked} onClick={() => open({ kind: 'adjust', account: row.account })}>Sesuaikan saldo</Button>}
                  </div>
                </div>
                <strong>{byAccount.has(row.account.id) ? money(byAccount.get(row.account.id)!) : '—'}</strong>
              </li>)}</ul>
              {receipt && <Feedback tone="success">Bukti penyesuaian · {receipt}</Feedback>}
            </Panel>
          </>}
          {screen === 'pengaturan' && <>
            <ScreenHead title="Pengaturan" subtitle={daily ? 'Rekening, rekonsiliasi, dan cadangan buku harian.' : 'Rekening, rekonsiliasi, dan pemulihan data contoh.'} />
            {connection?.notice && connection.settings}
            <Panel><PanelHead title="Jelajahi GT2" />
              <div className="v-actions">
                <Button onClick={() => select('laporan')}>Laporan</Button>
                <Button onClick={() => select('utang')}>Utang &amp; cicilan</Button>
                {localPreview && <Button onClick={() => open({ kind: 'setup' })}>Mulai dengan data contoh</Button>}
                {localPreview && <a className="button secondary" href="/v050.html?harian=1">Siapkan pencatatan harian</a>}
              </div>
            </Panel>
            <Panel><PanelHead title="Rekening" action={<Button onClick={() => select('rekening')}>Kelola rekening</Button>} />
              <p className="v-note">{accounts.filter(row => row.status === 'active').length} rekening aktif</p></Panel>
            <Panel><PanelHead title="Status penyimpanan" />
              <dl className="v-facts">
                <div><dt>Mode</dt><dd>{connection ? 'Google Sheets · layout 3' : 'Mock lokal · memori tab'}</dd></div>
                <div><dt>Versi ledger</dt><dd><span data-testid="v050-version">{version}</span> / {mockVersionLimit - 1}</dd></div>
                <div><dt>Selisih rekonsiliasi</dt><dd>{balances ? money(balances.reconciliation.difference) : 'Belum terkonfirmasi'}</dd></div>
                <div><dt>Saldo awal</dt><dd>{dateText(state.native.baseline.date, true)}</dd></div>
              </dl>
              {daily && <p className="v-note">{remainingWrites > 0
                ? 'Sisa kapasitas uji ' + remainingWrites + ' perubahan.'
                : 'Batas uji tercapai. Buku dapat dibaca dan dicadangkan.'}</p>}
              <p className="v-note">{!connection && 'Perubahan hilang saat halaman dimuat ulang. '}Jangan masukkan data pribadi atau finansial sungguhan.</p>
            </Panel>
            {connection ? !connection.notice && connection.settings : daily
              ? <DailyRecovery busy={busy} pending={daily.pending} fault={fault} run={recoverDaily} />
              : <Panel><PanelHead title="Pemulihan" />
              <div className="v-actions">
                <Button disabled={busy} onClick={async () => {
                  if (writing.current) return;
                  writing.current = true; setBusy(true); setFault('');
                  try {
                    setState(await notebook!.recover(notebook!.export()));
                    setToast('Buka ulang mock berhasil. Versi dan rekonsiliasi terverifikasi.');
                  } catch (error) { setFault(error instanceof Error ? error.message : 'Pemulihan gagal.'); }
                  finally { writing.current = false; setBusy(false); }
                }}>Uji buka ulang</Button>
                <Button disabled={busy} onClick={() => open({ kind: 'reset' })}>Reset data contoh</Button>
              </div>
              {fault && <Feedback tone="error">{fault}</Feedback>}
            </Panel>}
            <Panel><PanelHead title="Panduan singkat" />
              <div className="v-guide">
                <details><summary>Bagaimana mencatat transaksi?</summary><p>Pilih Catat, lalu {daily ? 'isi' : 'pilih'} jenis transaksi, nominal{daily ? '' : ' contoh'}, dan rekening. Untuk mengubah transaksi, buka Riwayat dan pilih Koreksi atau Batalkan. Riwayat memperlihatkan alasan perubahan.</p></details>
                <details><summary>Apa bedanya pengeluaran dan tabungan neto?</summary><p>Transfer antara rekening sendiri mengubah saldo masing-masing rekening. Biayanya masuk pengeluaran. Setoran dikurangi tarikan dari tabungan menunjukkan tabungan neto.</p></details>
                <details><summary>Bagaimana jika rincian cicilan belum diketahui?</summary><p>Centang Pembagian belum diketahui ketika mencatat debit. Tinjau kembali saat rincian pokok dan biaya tersedia. Debit kas hanya dicatat sekali.</p></details>
              </div>
            </Panel>
          </>}
        </main>
        {navigate(true)}
      </div>
      <div className="v-toast" aria-live="polite" role="status">{toast && <span><Icon name="check-circle-bold-duotone" />{toast}</span>}</div>
      {editor?.kind === 'entry' && <TransactionForm controller={revision} command={editor.command} notice={controls.notice} onSaved={close} onClose={close} />}
      {editor?.kind === 'correct' && <TransactionForm controller={revision} revision={editor.revision} notice={controls.notice} onSaved={close} onClose={close} />}
      {editor?.kind === 'cancel' && <CancellationForm controller={revision} revision={editor.revision} notice={controls.notice} onSaved={close} onClose={close} />}
      {editor?.kind === 'account' && <AccountForm controller={revision} editor={editor.account} notice={controls.notice} onSaved={close} onClose={close} />}
      {editor?.kind === 'adjust' && <AdjustmentForm controller={revision} account={editor.account} notice={controls.notice} onSaved={row => {
        setReceipt(row.operationId); close();
      }} onClose={close} />}
      {editor?.kind === 'category' && <CategoryForm controller={revision} editor={editor.category} notice={controls.notice} onSaved={close} onClose={close} />}
      {editor?.kind === 'mapping' && <Dialog title="Pemetaan anggaran" onClose={close} drawer busy={busy}>
        <form className="entry-form" onSubmit={event => {
          event.preventDefault();
          const category = state.native.categories.find(row => row.id === editor.id);
          if (category) void controls.commit<unknown, PreviewIssue>(candidate => candidate.manageCategory({ action: 'edit', id: category.id,
            style: { ...category, budgetGroup: mapping }, expectedVersion: version }), close, issue => setFault(issueMessage(issue)));
        }}>
          <Select label="Masuk ke kelompok" value={mapping} onChange={event => setMapping(event.target.value as typeof mapping)}>
            <option value="">Belum dipetakan</option>
            {Object.entries(budgetGroups).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
          <p className="v-note">Pemetaan ini berlaku untuk transaksi berikutnya. Histori tetap memakai kategori saat transaksi dicatat.</p>
          {controls.notice}
          <Button variant="primary" type="submit" disabled={busy}>Simpan pemetaan</Button>
        </form>
      </Dialog>}
      {editor?.kind === 'filters' && <Dialog title="Filter transaksi" onClose={close} drawer>
        <form className="entry-form" onSubmit={event => {
          event.preventDefault();
          if (draft.start && draft.end && draft.start > draft.end) { setFault('Tanggal awal harus mendahului tanggal akhir.'); return; }
          setFilters(draft); close();
        }}>
          <Select label="Jenis" value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value })}>
            <option value="">Semua jenis</option>
            {Object.entries({ income: 'Pemasukan', expense: 'Pengeluaran', transfer: 'Transfer', payment: 'Pembayaran utang',
              disbursement: 'Pencairan utang', adjustment: 'Penyesuaian saldo', fee: 'Biaya' }).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
          <Select label="Rekening" value={draft.account} onChange={event => setDraft({ ...draft, account: event.target.value })}>
            <option value="">Semua rekening</option>{state.native.accounts.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
          </Select>
          <Select label="Kategori" value={draft.category} onChange={event => setDraft({ ...draft, category: event.target.value })}>
            <option value="">Semua kategori</option>
            {[...new Map([...state.native.categories.map(row => [row.id, row.name] as const),
              ...ledger.map(row => [row.categoryId, row.category] as const)])].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </Select>
          <div className="v-date-grid">
            <Input label="Dari tanggal" type="date" value={draft.start} onChange={event => setDraft({ ...draft, start: event.target.value })} />
            <Input label="Sampai tanggal" type="date" value={draft.end} onChange={event => setDraft({ ...draft, end: event.target.value })} />
          </div>
          <Select label="Status" value={draft.status} onChange={event => setDraft({ ...draft, status: event.target.value })}>
            <option value="">Semua status</option><option value="true">Aktif</option><option value="false">Diganti atau dibatalkan</option>
          </Select>
          {controls.notice}
          <Button variant="primary" type="submit">Terapkan filter</Button>
        </form>
      </Dialog>}
      {localPreview && editor?.kind === 'setup' && <Dialog title="Mulai dengan data contoh" onClose={close}>
        <ol className="v-setup-list">
          <li><strong>Periksa rekening.</strong> Lihat kas operasional, tabungan, dan saldo awal contoh.</li>
          <li><strong>Tinjau siklus.</strong> Buka Rencana untuk memilih hari gajian dan melihat sisa alokasi.</li>
          <li><strong>Coba Catat.</strong> Pilih nominal dan kategori contoh, lalu buka Riwayat untuk melihat hasilnya.</li>
        </ol>
        <p className="v-note">Pratinjau ini berjalan dalam memori tab dengan data contoh.</p>
        <div className="v-actions">
          <Button onClick={() => { close(); select('rekening'); }}>Buka rekening</Button>
          <Button variant="primary" disabled={blocked} onClick={() => startEntry()}>Coba Catat</Button>
        </div>
      </Dialog>}
      {!connection && editor?.kind === 'reset' && <Dialog title="Reset data contoh?" onClose={close}>
        <p className="v-note">Perubahan dalam tab ini akan hilang dan data contoh awal akan muncul kembali.</p>
        <div className="v-actions">
          <Button onClick={close}>Kembali</Button>
          <Button variant="primary" disabled={busy} onClick={() => {
            const clean = new MockNotebook();
            setNotebook(clean); setState(clean.read()); clearFilters(); setSearch(''); setReceipt(''); close(); setToast('Data contoh direset.');
          }}>Reset</Button>
        </div>
      </Dialog>}
    </div>
  </MockContext.Provider>;
}
