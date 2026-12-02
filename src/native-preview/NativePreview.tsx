import { useEffect, useLayoutEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Card, Dialog, Empty, Feedback, Icon, Input, Select } from '../m2/ui';
import type { Account, AccountAtDate, AccountType } from '../../engineering/m3_1-native/account-registry';
import type { OperationAuditEntry } from '../../engineering/m3_1-native/adjustment-engine';
import type { LedgerIssue } from '../../engineering/m3_1-native/ledger-projection';
import type { PreviewController, ReviewedTransaction, TransactionCommand } from './controller';
import { MockControls } from './alpha/MockControls';
import { CurrencyInput } from './CurrencyInput';
import { AccountForm } from './AccountForm';
import type { AccountEditor } from './AccountForm';
import { AdjustmentForm, CancellationForm, TransactionForm } from './FinanceForms';
import { CategoryForm } from './CategoryForm';
import type { CategoryEditor } from './CategoryForm';
import { TransactionHistory, TransactionList } from './TransactionHistory';
import { accountTypes, issueMessage, money } from './presentation';
import { useConnected } from './alpha/connected/control';
import { fixtureBaseline, opening, savingsLabel } from './alpha/connected/presets';

type Props = { controller: PreviewController };
const previewLabel = 'Pratinjau lokal · data sintetis';

export function ThemeToggle({ dark, onToggle }: { dark: boolean; onToggle: () => void }) {
  return <Button className="theme-toggle" variant="secondary" aria-label="Tema gelap" aria-pressed={dark} onClick={onToggle}>
    <svg className="theme-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <g className="theme-sun">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4" />
      </g>
      <path className="theme-moon" d="M20.2 15.1A8.7 8.7 0 0 1 8.9 3.8a8.7 8.7 0 1 0 11.3 11.3Z" />
    </svg>
  </Button>;
}

function Brand({ mobile = false }: { mobile?: boolean }) {
  return <a className={mobile ? 'mobile-brand' : 'identity'} href="#ringkasan">
    <span className="brand-mark" aria-hidden="true">GT</span>
    <strong>Gajian Terkendali</strong>
  </a>;
}

const navLinks = [
  { href: '#ringkasan', title: 'Ringkasan', icon: 'home-2' },
  { href: '#rekening', title: 'Rekening', icon: 'wallet' },
  { href: '#riwayat', title: 'Riwayat', icon: 'bill-list' },
  { href: '#panduan', title: 'Panduan', icon: 'book' },
];

function Navigation({ mobile = false, enabled, history, onEntry }: {
  mobile?: boolean; enabled: boolean; history: boolean; onEntry: () => void;
}) {
  return <nav className={mobile ? 'bottom-nav' + (enabled ? ' has-history' : '') : 'nav-group'} aria-label={mobile ? 'Navigasi seluler' : 'Navigasi utama'}>
    {navLinks.filter(link => enabled || link.href !== '#riwayat').map(({ href, title, icon }) =>
      <a className="nav-link" key={href} href={href}
        aria-current={href === (history ? '#riwayat' : '#ringkasan') ? 'page' : undefined}>
      <Icon name={icon + '-broken'} />{title}
    </a>)}
    {mobile && <Button className="nav-link mobile-entry" variant="quiet" disabled={!enabled} onClick={onEntry}>
      <Icon name="add-circle-bold-duotone" />Catat
    </Button>}
  </nav>;
}

export function Setup({ controller, onConfirmed }: Props & { onConfirmed: () => void }) {
  const connected = import.meta.env.MODE === 'connected-alpha' ? useConnected() : undefined;
  const [label, setLabel] = useState('');
  const [type, setType] = useState<AccountType>('savings');
  const [accountError, setAccountError] = useState<LedgerIssue>();
  const [error, setError] = useState<LedgerIssue>();
  const [, redraw] = useState(0);
  const { date, accounts, openings } = controller.setup;
  const { today, version } = controller.snapshot;

  function update() {
    setError(undefined);
    redraw(value => value + 1);
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const result = controller.addAccount(label, type);
    if (result.ok) {
      setLabel('');
      setAccountError(undefined);
      update();
    } else setAccountError(result.error);
  }

  function confirm(event: FormEvent) {
    event.preventDefault();
    if (import.meta.env.MODE === 'connected-alpha' && connected) {
      void connected.commit<unknown, LedgerIssue>(working => working.confirmSetup(version), onConfirmed, setError);
      return;
    }
    const result = controller.confirmSetup(version);
    if (result.ok) onConfirmed();
    else setError(result.error);
  }

  return <div className="native-setup">
    <Card className="native-panel">
      <h2 id="rekening">Rekening dan saldo awal</h2>
      {import.meta.env.MODE === 'connected-alpha' && connected ? <p className="muted">
        Gunakan tanggal dan saldo contoh untuk rekening Operasional dan Tabungan contoh.
      </p> : <p className="muted">Tentukan tanggal mulai dan isi saldo masing-masing rekening pada awal hari. Ketik 0 untuk saldo nol atau awali dengan tanda minus untuk saldo negatif.</p>}
      <form className="entry-form" noValidate onSubmit={confirm}>
        {import.meta.env.MODE === 'connected-alpha' && connected ? <>
          <Button disabled={connected.blocked} onClick={() => {
            if (!controller.setup.accounts.some(account => account.label === savingsLabel)) {
              const result = controller.addAccount(savingsLabel, 'savings');
              if (!result.ok) { setError(result.error); return; }
            }
            controller.setSetupDate(fixtureBaseline);
            for (const account of controller.setup.accounts) controller.setOpening(account.id, opening[account.type]);
            update();
          }}>Gunakan saldo awal contoh</Button>
          <Input label="Tanggal saldo awal" type="date" value={date} readOnly />
        </> : <Input label="Tanggal saldo awal" type="date" min="1900-01-01" max={today} value={date}
          error={error && ['date', 'openedOn', 'baseline'].includes(error.field) ? issueMessage(error) : undefined}
          onChange={event => { controller.setSetupDate(event.target.value); update(); }} />}
        <div className="opening-rows">
          {accounts.map(account => <div className="opening-row" key={account.id}>
            {import.meta.env.MODE === 'connected-alpha' && connected ? <CurrencyInput signed readOnly
              label={account.label + ' · saldo awal (Rp)'} value={openings[account.id] ?? ''} onValueChange={() => undefined} />
              : <CurrencyInput signed label={account.label + ' · saldo awal (Rp)'} value={openings[account.id] ?? ''}
              error={error?.accountId === account.id ? issueMessage(error) : undefined}
              onValueChange={value => { controller.setOpening(account.id, value); update(); }} />}
            {!(import.meta.env.MODE === 'connected-alpha' && connected) && <Button variant="quiet" className="square" aria-label={'Hapus ' + account.label} onClick={() => {
              controller.removeAccount(account.id);
              setAccountError(undefined);
              update();
            }}><Icon name="close-circle-bold-duotone" /></Button>}
          </div>)}
        </div>
        {error && <Feedback tone="validation">{issueMessage(error)}</Feedback>}
        <div>{import.meta.env.MODE === 'connected-alpha' && connected ? <Button variant="primary" type="submit"
          disabled={connected.blocked || accounts.length !== 2 || accounts.some(account => !openings[account.id])}>Konfirmasi saldo awal</Button>
          : <Button variant="primary" type="submit">Konfirmasi saldo awal</Button>}</div>
      </form>
    </Card>
    {!(import.meta.env.MODE === 'connected-alpha' && connected) && <Card className="native-panel">
      <h2>Tambah rekening contoh</h2>
      <form className="entry-form" noValidate onSubmit={add}>
        <Input label="Nama rekening" maxLength={60} value={label} placeholder="Contoh: Tabungan"
          error={accountError?.field === 'label' ? issueMessage(accountError) : undefined}
          onChange={event => { setLabel(event.target.value); setAccountError(undefined); }} />
        <Select label="Jenis rekening" value={type} onChange={event => setType(event.target.value as AccountType)}>
          <option value="operational">Operasional</option>
          <option value="savings">Tabungan</option>
        </Select>
        {accountError && <Feedback tone="validation">{issueMessage(accountError)}</Feedback>}
        <div><Button type="submit"><Icon name="add-circle-bold-duotone" />Tambah rekening</Button></div>
      </form>
    </Card>}
  </div>;
}

function AuditReceipt({ receipt }: { receipt: OperationAuditEntry }) {
  const { payload } = receipt;
  if (payload.kind !== 'revise_opening' && payload.kind !== 'reconcile_balance') return null;
  return <details className="audit-receipt">
    <summary>{payload.kind === 'revise_opening' ? 'Perubahan saldo awal' : 'Penyesuaian saldo berjalan'} · {receipt.effectiveOn}</summary>
    <dl className="receipt-lines">
      <div><dt>Saldo sebelum → sesudah</dt><dd>{money(payload.recorded)} → {money(payload.observed)}</dd></div>
      <div><dt>Selisih</dt><dd>{money(payload.delta, true)}</dd></div>
      <div><dt>Alasan</dt><dd>{receipt.reason}</dd></div>
      <div><dt>Referensi audit</dt><dd>{receipt.operationId}{receipt.references.resultingRecordId ? ' / ' + receipt.references.resultingRecordId : ''}</dd></div>
      <div><dt>Versi dan pencatat</dt><dd>{receipt.expectedVersion} → {receipt.resultingVersion} · {receipt.actorId}</dd></div>
      <div><dt>Waktu pencatatan (UTC)</dt><dd><time dateTime={receipt.recordedAt}>{receipt.recordedAt}</time></dd></div>
    </dl>
  </details>;
}

function Dashboard({ controller, onAdjust, onManage }: Props & {
  onAdjust: (account: Account) => void;
  onManage: (row?: AccountAtDate) => void;
}) {
  const { baseline, accounts, categories, audit, today } = controller.snapshot;
  const registry = controller.registry;
  const result = controller.projection;
  const projection = result.ok && result.value.cashStatus === 'confirmed' ? result.value : undefined;
  const recent = controller.transactions.filter(row => row.event.status === 'posted').slice(0, 10);
  const rows = registry.ok ? registry.value.accounts : [];
  const visible = rows.filter(row => row.status === 'active');
  const hidden = rows.filter(row => row.status === 'hidden');

  function accountList(accounts: AccountAtDate[]) {
    return <ul className="native-accounts">
      {accounts.map(row => {
        const { account } = row;
        const balance = projection?.balances.accounts.find(position => position.accountId === account.id);
        const receipts = audit.filter(receipt => receipt.references.accountId === account.id).slice().reverse();
        return <li key={account.id}>
          <div className="native-account">
            <span className="account-icon"><Icon name="wallet-broken" /></span>
            <div className="account-name">
              <h3>{account.label}</h3>
              <p className="muted">{accountTypes[account.type]}{row.status === 'hidden' ? ' · Disembunyikan' : ''}</p>
            </div>
            <strong className="numeric">
              {balance ? money(balance.balance) : 'Belum terkonfirmasi'}
            </strong>
            <div className="native-account-actions">
              <Button variant="secondary" aria-label={'Sesuaikan saldo ' + account.label} disabled={!balance}
                onClick={() => onAdjust(account)}>Sesuaikan saldo</Button>
              <Button variant="quiet" aria-label={'Kelola rekening ' + account.label}
                disabled={!projection} onClick={() => onManage(row)}>Kelola</Button>
            </div>
          </div>
          {receipts.map(receipt => <AuditReceipt key={receipt.operationId} receipt={receipt} />)}
        </li>;
      })}
    </ul>;
  }

  return <div className="native-dashboard">
    <div className="native-summary">
      <Card className="metric hero-metric">
        <div className="metric-label"><h2>Total kas tercatat</h2><Icon name="wallet-bold-duotone" /></div>
        <strong className="metric-value" data-testid="cash-total">{projection ? money(projection.balances.tracked) : 'Belum terkonfirmasi'}</strong>
        <p>Posisi akhir hari · {today} · Asia/Jakarta</p>
      </Card>
      {projection && <Card className="native-panel balance-overview">
        <h2>Saldo menurut jenis</h2>
        <dl className="receipt-lines">
          <div><dt>Operasional</dt><dd data-testid="operational">{money(projection.balances.operational)}</dd></div>
          <div><dt>Tabungan</dt><dd data-testid="savings">{money(projection.balances.savings)}</dd></div>
        </dl>
        <div className="cash-check"><Icon name="check-circle-bold-duotone" /> Selisih rekonsiliasi <strong data-testid="reconciliation">{money(projection.reconciliation.difference)}</strong></div>
      </Card>}
    </div>
    {!projection && <Feedback tone="pending">Saldo belum terkonfirmasi. {result.ok
      ? (result.value.cashStatus === 'partial' ? 'Riwayat belum lengkap.' : 'Periksa cakupan dan catatan saldo.')
      : issueMessage(result.error)}</Feedback>}
    <div className="native-dashboard-columns">
      <div className="native-stack">
        <Card className="native-panel">
          <header className="section-head">
            <h2 id="rekening" tabIndex={-1}>Rekening</h2>
            {registry.ok && <span className="muted">{registry.value.activeCount} aktif</span>}
            <Button variant="secondary" disabled={!projection} onClick={() => onManage()}>
              <Icon name="add-circle-bold-duotone" />Tambah rekening
            </Button>
          </header>
          {visible.length > 0 && accountList(visible)}
          {hidden.length > 0 && <details className="audit-receipt">
            <summary>Rekening disembunyikan ({hidden.length})</summary>
            {accountList(hidden)}
          </details>}
        </Card>
        <Card className="native-panel">
          <div className="section-head">
            <h2>Transaksi terbaru</h2>
            <a className="button quiet" href="#riwayat">Lihat riwayat</a>
          </div>
          {recent.length ? <TransactionList rows={recent} accounts={accounts} categories={categories} />
            : <Empty title="Belum ada transaksi">Pilih Catat untuk menambahkan transaksi contoh pertama.</Empty>}
        </Card>
      </div>
      <Card className="native-panel native-flows">
        <h2>Arus kas tercatat</h2>
        <p className="muted">{baseline.date} s.d. {today}</p>
        {projection ? <dl className="flow-list">
          <div className="flow-row"><dt><Icon name="arrow-down-bold-duotone" />Pemasukan eksternal</dt><dd data-testid="income">{money(projection.flows.externalIncome)}</dd></div>
          <div className="flow-row expense-flow"><dt><Icon name="arrow-up-bold-duotone" />Pengeluaran eksternal</dt><dd data-testid="expenses">{money(projection.flows.economicExpenses)}</dd></div>
          <div className="flow-row adjustment-flow"><dt><Icon name="transfer-horizontal-bold-duotone" />Penyesuaian saldo</dt><dd data-testid="adjustments">{money(projection.flows.signedAdjustments, true)}</dd></div>
        </dl> : <p className="muted">Belum terkonfirmasi.</p>}
        <p className="native-footnote muted">Biaya aktual tercakup dalam pengeluaran. Pokok transfer tetap berada di antara rekening.</p>
      </Card>
    </div>
  </div>;
}

export function NativePreview({ controller, sandbox = false }: Props & { sandbox?: boolean }) {
  const connected = import.meta.env.MODE === 'connected-alpha' ? useConnected() : undefined;
  const sandboxNotice = import.meta.env.MODE === 'connected-alpha' && connected ? connected.notice : sandbox && <div className="sandbox-notice">
    <strong>Sandbox online · data sintetis</strong>
    <p>Jangan masukkan data keuangan asli atau informasi pribadi.</p>
  </div>;
  const [dark, setDark] = useState(false);
  const [reset, setReset] = useState(false);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState<{ action: 'correct' | 'cancel'; review: ReviewedTransaction }>();
  const [revisionError, setRevisionError] = useState('');
  const [entry, setEntry] = useState<TransactionCommand>();
  const [adjusting, setAdjusting] = useState<Account>();
  const [accountEditor, setAccountEditor] = useState<AccountEditor>();
  const [categoryEditor, setCategoryEditor] = useState<CategoryEditor>();
  const [hash, setHash] = useState(location.hash);
  const [setupKey, setSetupKey] = useState(0);
  const enabled = controller.snapshot.baseline.status === 'confirmed';
  const history = enabled && hash === '#riwayat';

  useEffect(() => {
    const sync = () => setHash(location.hash);
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useLayoutEffect(() => {
    if (history) {
      window.scrollTo(0, 0);
      document.querySelector<HTMLElement>('.page-head h1')?.focus({ preventScroll: true });
    } else if (hash === '#rekening' || hash === '#panduan' || hash === '#ringkasan') {
      document.getElementById(hash.slice(1))?.scrollIntoView();
    }
  }, [hash, history]);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);

  function openEntry() {
    setEntry(controller.startTransaction());
  }

  function resetPreview() {
    controller.reset();
    setDark(false);
    setEntry(undefined);
    setRevision(undefined);
    setRevisionError('');
    setAdjusting(undefined);
    setAccountEditor(undefined);
    setCategoryEditor(undefined);
    location.hash = '#ringkasan';
    setSetupKey(value => value + 1);
    setReset(false);
    setNotice('Pratinjau direset. Siapkan kembali rekening contoh.');
  }

  return <div className="shell native-shell">
    <a className="skip-link" href={history ? '#riwayat' : '#ringkasan'}>Lewati ke konten</a>
    <aside className="sidebar">
      <Brand />
      <Navigation history={history} enabled={enabled} onEntry={openEntry} />
      <p className="sidebar-foot muted">Native Finance Preview v0.4.0</p>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <Brand mobile />
        <span className="desktop-location">Native Finance Preview</span>
        <div className="top-tools">
          <ThemeToggle dark={dark} onToggle={() => setDark(value => !value)} />
          {!(import.meta.env.MODE === 'connected-alpha' && connected) && <Button variant="quiet" onClick={() => setReset(true)}>Reset</Button>}
        </div>
      </header>
      {sandboxNotice}
      <main className="content native-content" id={history ? 'riwayat' : 'ringkasan'} tabIndex={-1}>
        <header className="page-head">
          <div>
            {(import.meta.env.MODE === 'connected-alpha' && connected ? false : !sandbox) && <span className="demo-badge">{previewLabel}</span>}
            <h1 tabIndex={-1}>{history ? 'Riwayat transaksi' : enabled ? 'Ringkasan' : 'Siapkan saldo awal'}</h1>
            {!history && <p className="muted">{enabled ? 'Saldo rekening dan arus kas sejak tanggal saldo awal.' : 'Saldo kas menunggu konfirmasi saldo awal.'}</p>}
          </div>
          {enabled && <div className="page-actions"><Button className="desktop-entry" variant="primary" onClick={openEntry}>
            <Icon name="add-circle-bold-duotone" />Catat
          </Button></div>}
        </header>
        {import.meta.env.MODE === 'connected-alpha' && connected ? <>
          {connected.panel}
          {!connected.blocked && notice && <div className="native-notice"><Feedback tone="success">{notice}</Feedback></div>}
        </> : notice && <div className="native-notice"><Feedback tone="success">{notice}</Feedback></div>}
        {revisionError && <Feedback tone="error">{revisionError}</Feedback>}
        {history ? <TransactionHistory controller={controller}
          onRevision={(id, action) => {
            const result = controller.startTransactionChange(id);
            if (result.ok) {
              setRevisionError('');
              setRevision({ action, review: result.value });
            } else setRevisionError(issueMessage(result.error));
          }}
          onCategory={category => setCategoryEditor({ category, expectedVersion: controller.snapshot.version })} />
          : enabled ? <Dashboard controller={controller} onAdjust={setAdjusting}
          onManage={row => setAccountEditor({ row, expectedVersion: controller.snapshot.version })} />
          : <Setup key={setupKey} controller={controller} onConfirmed={() => {
            setNotice('Saldo awal dikonfirmasi.');
            requestAnimationFrame(() => document.querySelector<HTMLElement>('.page-head h1')?.focus());
          }} />}
        {!history && <Card className="native-panel native-guide">
          <h2 id="panduan">Panduan singkat</h2>
          <p className="muted">Isi saldo awal, lalu pilih Catat untuk memasukkan pemasukan, pengeluaran, atau transfer contoh. Gunakan Sesuaikan saldo untuk meninjau selisih pada rekening.</p>
          <p className="muted">Tambah rekening saat setup atau mulai hari bisnis setelah tanggal saldo awal. Rekening tambahan mulai dari Rp0.</p>
          <p className="muted">Buka Riwayat untuk mencari transaksi, memfilter tanggal dan mengelola kategori contoh.</p>
          {import.meta.env.MODE === 'connected-alpha' && connected ? <p className="muted">Gunakan pilihan sintetis. Setelah muat ulang, hubungkan akun uji yang sama dan buka dummy.</p>
            : <p className="muted">Gunakan data sintetis saja. Reset, muat ulang, atau buka tab baru untuk memulai dari setup awal.</p>}
        </Card>}
        {(import.meta.env.MODE === 'connected-alpha' && connected ? false : !sandbox) && <MockControls controller={controller} onOpened={() => {
          setSetupKey(value => value + 1);
          setNotice('Data contoh dibuka kembali.');
        }} />}
      </main>
    </div>
    <Navigation mobile history={history} enabled={enabled} onEntry={openEntry} />
    {entry && <TransactionForm notice={sandboxNotice} controller={controller} command={entry} onClose={() => setEntry(undefined)}
      onSaved={() => { setEntry(undefined); setNotice(import.meta.env.MODE === 'connected-alpha' && connected ? 'Transaksi tersimpan dan terverifikasi.' : 'Transaksi terkonfirmasi di pratinjau.'); }} />}
    {revision?.action === 'correct' && <TransactionForm notice={sandboxNotice} controller={controller}
      revision={revision.review} onClose={() => setRevision(undefined)}
      onSaved={() => { setRevision(undefined); setNotice('Koreksi tersimpan. Transaksi asli tetap di riwayat.'); }} />}
    {revision?.action === 'cancel' && <CancellationForm notice={sandboxNotice} controller={controller}
      revision={revision.review} onClose={() => setRevision(undefined)}
      onSaved={() => { setRevision(undefined); setNotice('Transaksi dibatalkan. Saldo dihitung ulang.'); }} />}
    {adjusting && <AdjustmentForm notice={sandboxNotice} account={adjusting} controller={controller} onClose={() => setAdjusting(undefined)}
      onSaved={() => { setAdjusting(undefined); setNotice('Perubahan saldo terkonfirmasi. Bukti audit tersedia di rekening.'); }} />}
    {accountEditor && <AccountForm controller={controller} editor={accountEditor} notice={sandboxNotice}
      onClose={() => setAccountEditor(undefined)} onSaved={(message, moved) => {
        setAccountEditor(undefined);
        setNotice(message);
        if (moved) requestAnimationFrame(() => document.getElementById('rekening')?.focus());
      }} />}
    {categoryEditor && <CategoryForm controller={controller} editor={categoryEditor} notice={sandboxNotice}
      onClose={() => setCategoryEditor(undefined)} onSaved={message => {
        setCategoryEditor(undefined);
        setNotice(message);
      }} />}
    {reset && <Dialog title="Reset pratinjau?" onClose={() => setReset(false)} initialFocus="[data-cancel-reset]">
      {sandboxNotice}
      <p className="muted">Rekening contoh, transaksi, kategori kustom, penyesuaian, draf, dan pilihan tema di halaman ini akan direset.</p>
      <div className="modal-actions"><Button data-cancel-reset onClick={() => setReset(false)}>Batal</Button>
        <Button variant="primary" onClick={resetPreview}>Reset pratinjau</Button></div>
    </Dialog>}
  </div>;
}
