import { useEffect, useRef, useState } from 'react';
import { version } from '../../package.json';
import { summarize } from '../finance/ledger';
import { Allocation, AnimatedMoney, Dashboard, PrivacyButton, privacyMoney, TransactionTable } from './Dashboard';
import { accountLabels, newDraft, readDemo } from './demo';
import { QuickEntry } from './QuickEntry';
import { Button, Card, Dialog, Empty, Feedback, Icon, Input, Select, Toast } from './ui';

const pages = {
  ringkasan: ['Ringkasan', 'home-2'],
  transaksi: ['Transaksi', 'bill-list'],
  rekening: ['Rekening', 'wallet'],
  rencana: ['Rencana', 'calendar'],
  panduan: ['Panduan pengguna', 'book'],
  pengaturan: ['Pengaturan', 'settings'],
} as const;
type Page = keyof typeof pages;
type Overlay = 'more' | 'entry' | 'search' | 'onboarding';
const diagnostics = import.meta.env.BASE_URL + '?diagnostik=m1';
const licenses = import.meta.env.BASE_URL + 'licenses/';
const themeKey = 'gt-lab-theme';
const themes = { system: 'Ikuti sistem', light: 'Terang', dark: 'Gelap' } as const;
type Theme = keyof typeof themes;

function currentPage(): Page {
  const hash = location.hash.slice(1);
  return Object.hasOwn(pages, hash) ? hash as Page : 'ringkasan';
}

function themePreference(): Theme {
  try {
    const value = localStorage.getItem(themeKey);
    return value && Object.hasOwn(themes, value) ? value as Theme : 'system';
  } catch { return 'system'; }
}

function NavLink({ page, current, onNavigate }: { page: Page; current: Page; onNavigate?: () => void }) {
  const [name, icon] = pages[page];
  const active = page === current;
  return <a className="nav-link" href={'#' + page} aria-current={active ? 'page' : undefined} onClick={onNavigate}>
    <Icon name={icon + (active ? '-bold-duotone' : '-broken')} /><span>{name}</span>
  </a>;
}

const articles = [
  { title: 'Mulai dari ringkasan', text: 'Ringkasan memakai data contoh. Total saldo rekening mencakup tabungan. Saldo bebas adalah total saldo rekening dikurangi rencana alokasi. Estimasi aman dibelanjakan memakai asumsi 20 hari sampai pemasukan berikutnya. Pemasukan dan pengeluaran mencakup seluruh transaksi di sesi demo.' },
  { title: 'Catat pemasukan, pengeluaran, atau transfer', text: 'Pilih Catat, isi nominal, lalu pilih jenis transaksi, rekening, dan tanggal. Nominal dan biaya memakai pemisah ribuan otomatis, misalnya 58.000. Transfer perlu rekening tujuan yang berbeda. Pokok transfer tetap di dalam kas, sedangkan biaya aktual dihitung sebagai pengeluaran.' },
  { title: 'Penyimpanan dan draf', text: 'Transaksi demo tersimpan di sesi tab ini dan tersedia setelah muat ulang. Menutup tab mengakhiri sesi. Draf tetap tersedia saat menutup formulir, selama halaman tetap terbuka. Skenario tertunda, gagal, dan konflik tersedia di formulir untuk latihan.' },
  { title: 'Tampilan dan privasi nominal', text: 'Pilih tema di Pengaturan. Tombol mata menyembunyikan angka di tampilan demo. Data latihan tetap berada di penyimpanan sesi browser.' },
  { title: 'Diagnostik Google Sheets M1', text: 'Gunakan jalur Diagnostik M1 dengan akun Google uji dan spreadsheet dummy. Saat izin habis, hubungkan akun uji kembali dan buka file dummy dengan ID atau tautannya.' },
];
const steps = [
  'Buka Ringkasan untuk melihat kas, alokasi, dan rincian arus kas per rentang tanggal.',
  'Pilih Catat, isi nominal contoh, lalu simpan demo. Periksa transaksi baru di daftar Transaksi.',
  'Pilih Pengaturan untuk mengatur tema atau buka Panduan kapan saja.',
];

function Help({ onTour }: { onTour: () => void }) {
  const [query, setQuery] = useState('');
  const results = articles.filter(article => (article.title + ' ' + article.text).toLowerCase().includes(query.trim().toLowerCase()));
  return <Card className="document">
    <Button onClick={onTour}>Buka tur singkat</Button>
    <Input label="Cari panduan" type="search" value={query} onChange={event => setQuery(event.target.value)} />
    {results.map(article => <details key={article.title} open={query.trim() ? true : undefined}>
      <summary>{article.title}</summary><p>{article.text}</p>
      {article === articles[4] && <a className="button secondary" href={diagnostics}>Buka diagnostik M1</a>}
    </details>)}
    {!results.length && <Empty title="Panduan tidak ditemukan">Coba kata seperti transfer, tema atau penyimpanan.</Empty>}
  </Card>;
}

function Tour({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  return <Dialog title="Tur singkat demo" onClose={onClose}>
    <p className="muted">Langkah {step + 1} dari {steps.length}</p>
    <p className="tour-copy" aria-live="polite">{steps[step]}</p>
    <div className="modal-actions">
      <Button onClick={onClose}>Lewati</Button>
      {step > 0 && <Button onClick={() => setStep(step - 1)}>Kembali</Button>}
      <Button variant="primary" onClick={() => step + 1 === steps.length ? onClose() : setStep(step + 1)}>
        {step + 1 === steps.length ? 'Selesai' : 'Lanjut'}
      </Button>
    </div>
  </Dialog>;
}

export function Shell() {
  const [page, setPage] = useState(currentPage);
  const [theme, setTheme] = useState(themePreference);
  const [themeWarning, setThemeWarning] = useState(false);
  const [overlay, setOverlay] = useState<Overlay>();
  const [hidden, setHidden] = useState(false);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState(newDraft);
  const [saved, setSaved] = useState(false);
  const [{ rows, readError }, setData] = useState(() => {
    try { return { rows: readDemo(sessionStorage), readError: false }; }
    catch { return { rows: [], readError: true }; }
  });
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    function navigate() {
      setPage(currentPage());
      requestAnimationFrame(() => {
        heading.current?.focus({ preventScroll: true });
        window.scrollTo(0, 0);
      });
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    function apply() {
      document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
    }
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  function changeTheme(value: Theme) {
    setTheme(value);
    try {
      localStorage.setItem(themeKey, value);
      setThemeWarning(false);
    } catch { setThemeWarning(true); }
  }

  function close() { setOverlay(undefined); }
  function openEntry() {
    setSaved(false);
    setOverlay('entry');
  }
  const money = privacyMoney(hidden);
  const filtered = [...rows].reverse().sort((a, b) => b.date.localeCompare(a.date)).filter(row =>
    [row.note, row.category, row.kind, row.date, accountLabels[row.account], row.destination && accountLabels[row.destination]]
      .join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  const financePage = ['ringkasan', 'transaksi', 'rekening', 'rencana'].includes(page);

  return <div className="shell">
    <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); heading.current?.focus(); }}>Lewati ke konten</a>
    <aside className="sidebar">
      <a className="identity" href="#ringkasan">
        <span className="brand-mark">GT</span><span><strong>Gajian Terkendali</strong><small>Lab · v{version}</small></span>
      </a>
      <nav aria-label="Navigasi utama">
        <div className="nav-group"><small>Keuangan</small>
          <NavLink page="ringkasan" current={page} /><NavLink page="transaksi" current={page} /><NavLink page="rekening" current={page} />
        </div>
        <div className="nav-group"><small>Perencanaan</small><NavLink page="rencana" current={page} /></div>
        <div className="nav-group"><small>Bantuan &amp; preferensi</small>
          <NavLink page="panduan" current={page} /><NavLink page="pengaturan" current={page} />
        </div>
      </nav>
      <div className="sidebar-foot"><a className="nav-link" href={diagnostics}><Icon name="monitor-bold-duotone" />Diagnostik M1</a></div>
    </aside>

    <div className="workspace">
      <header className="topbar">
        <a className="mobile-brand" href="#ringkasan"><span className="brand-mark">GT</span><strong>Gajian Terkendali</strong></a>
        <span className="desktop-location">Ruang demo <span aria-hidden="true">/</span> {pages[page][0]}</span>
        <div className="top-tools">
          <Button className="search-button" aria-label="Cari transaksi" onClick={() => { setQuery(''); setOverlay('search'); }}>
            <Icon name="magnifer-bold-duotone" /><span>Cari transaksi</span>
          </Button>
          <PrivacyButton hidden={hidden} onToggle={() => setHidden(!hidden)} />
          <a className="account-link" href="#pengaturan" aria-label="Pengaturan akun demo" title="Pengaturan akun demo">D</a>
        </div>
      </header>
      <main className="content" id="main-content">
        <div className="page-head">
          <div><h1 ref={heading} tabIndex={-1}>{pages[page][0]}</h1>
            <p className="muted">{{
              ringkasan: 'Seluruh transaksi dalam sesi demo.',
              transaksi: 'Pemasukan, pengeluaran, dan mutasi rekening demo.',
              rekening: 'Saldo aktual tiap rekening demo.',
              rencana: 'Contoh prioritas dana sampai gajian.',
              panduan: 'Pelajari cara menggunakan lab dan data contoh.',
              pengaturan: 'Kelola tampilan dan lihat informasi aplikasi.',
            }[page]}</p>
          </div>
          <div className="page-actions">
            <span className="demo-badge"><Icon name="monitor-bold-duotone" /> Mode demo</span>
            <Button className="desktop-entry" variant="primary" onClick={openEntry}>
              <Icon name="add-circle-bold-duotone" /> Catat
            </Button>
          </div>
        </div>

        <div className="page-view" key={page}>
          {readError && financePage && <Feedback tone="error">Data demo tidak dapat dibaca. Buka sesi tab baru untuk memulai dengan data contoh.</Feedback>}
          {!readError && page === 'ringkasan' && <Dashboard rows={rows} hidden={hidden} />}
          {!readError && page === 'transaksi' && <Card className="document">
            <Input label="Saring transaksi" type="search" value={query} onChange={event => setQuery(event.target.value)} />
            <TransactionTable rows={filtered} money={money} />
          </Card>}
          {!readError && page === 'rekening' && <div className="account-grid">
            {Object.entries(summarize(rows).balances).map(([account, amount]) => <Card className="metric" key={account}>
              <h2>{accountLabels[account as keyof typeof accountLabels]}</h2><strong className="metric-value"><AnimatedMoney amount={amount} hidden={hidden} /></strong>
            </Card>)}
          </div>}
          {!readError && page === 'rencana' && <Allocation rows={rows} money={money} />}
          {page === 'panduan' && <Help onTour={() => setOverlay('onboarding')} />}
          {page === 'pengaturan' && <div className="settings-grid">
            <Card className="document"><h2>Tampilan</h2>
              <Select label="Tema" value={theme} onChange={event => changeTheme(event.target.value as Theme)}>
                {Object.entries(themes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
              {themeWarning && <Feedback tone="pending">Tema diterapkan untuk halaman ini. Preferensi belum tersimpan di browser.</Feedback>}
            </Card>
            <Card className="document"><h2>Tentang aplikasi</h2><p>Gajian Terkendali Lab · v{version}</p>
              <details><summary>Lisensi &amp; Atribusi</summary>
                <p>Google Sans Flex oleh Google LLC · SIL OFL 1.1. Solar oleh 480 Design · CC BY 4.0. React dan React DOM berlisensi MIT.</p>
                <ul>
                  <li><a href={licenses + 'THIRD_PARTY_NOTICES.txt'}>Pemberitahuan pihak ketiga</a></li>
                  <li><a href={licenses + 'OFL.txt'}>SIL Open Font License</a></li>
                  <li><a href={licenses + 'TRADEMARKS.txt'}>Merek dagang Google Sans Flex</a></li>
                  <li><a href={licenses + 'CC-BY-4.0.txt'}>Creative Commons Attribution 4.0</a></li>
                  <li><a href={licenses + 'REACT-MIT.txt'}>Lisensi MIT React dan Scheduler</a></li>
                </ul>
              </details>
            </Card>
          </div>}
        </div>
      </main>
    </div>

    <nav className="bottom-nav" aria-label="Navigasi seluler">
      <NavLink page="ringkasan" current={page} /><NavLink page="transaksi" current={page} />
      <Button variant="quiet" className="nav-link mobile-entry" onClick={openEntry}><Icon name="add-circle-bold-duotone" />Catat</Button>
      <NavLink page="rencana" current={page} />
      <Button variant="quiet" className="nav-link" onClick={() => setOverlay('more')}>
        <Icon name={['rekening', 'panduan', 'pengaturan'].includes(page) ? 'menu-dots-bold-duotone' : 'menu-dots-broken'} />Lainnya
      </Button>
    </nav>

    <Dialog title="Lainnya" onClose={close} open={overlay === 'more'} drawer>
      <nav aria-label="Menu lainnya">
        <NavLink page="rekening" current={page} onNavigate={close} /><NavLink page="panduan" current={page} onNavigate={close} />
        <NavLink page="pengaturan" current={page} onNavigate={close} />
        <a className="nav-link" href={diagnostics}><Icon name="monitor-bold-duotone" />Diagnostik M1</a>
      </nav>
    </Dialog>
    <QuickEntry draft={draft} update={setDraft} onClose={close} open={overlay === 'entry'} onSaved={next => {
      setData({ rows: next, readError: false }); setDraft(newDraft); close(); setSaved(true);
    }} />
    {overlay === 'search' && <Dialog title="Cari transaksi" onClose={close}>
      <Input label="Cari nama, jenis, atau rekening" type="search" value={query} onChange={event => setQuery(event.target.value)} />
      <TransactionTable rows={filtered.slice(0, 5)} money={money} />
      <a className="button secondary" href="#transaksi" onClick={close}>Buka daftar transaksi</a>
    </Dialog>}
    {overlay === 'onboarding' && <Tour onClose={close} />}
    {saved && <Toast onClose={() => setSaved(false)}>Transaksi demo tersimpan di tab ini.</Toast>}
  </div>;
}
