import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { version } from '../package.json';
import { summarize } from './finance/ledger';
import type { Transaction } from './finance/ledger';
import { authorize, loadIdentity, revokeIdentity } from './google/oauth';
import type { GoogleSession } from './google/oauth';
import { LabError, LabSheets } from './google/sheets';
import type { TestFile } from './google/sheets';

const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
const creatingFile = 'Membuat spreadsheet…';
const money = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
type Connection = { controller: AbortController; session: GoogleSession; sheets: LabSheets; timer: number };
type Action = (sheets: LabSheets) => Promise<{ file: TestFile; rows: Transaction[]; message: string }>;

export function App() {
  const [identityReady, setIdentityReady] = useState(false);
  const [status, setStatus] = useState({ text: '', error: false });
  const [connected, setConnected] = useState(false);
  const [working, setWorking] = useState('');
  const [file, setFile] = useState<TestFile>();
  const [fileInput, setFileInput] = useState('');
  const [rows, setRows] = useState<Transaction[]>([]);
  const [retry, setRetry] = useState<{ label: string; action: Action }>();
  const connection = useRef<Connection>(undefined);
  const pendingAuth = useRef<AbortController>(undefined);
  const busy = useRef(false);
  const totals = summarize(rows);

  useEffect(() => {
    if (!clientId) return;
    let active = true;
    void loadIdentity().then(() => {
      if (active) setIdentityReady(true);
    }, (error: Error) => {
      if (active) setStatus({ text: error.message, error: true });
    });
    return () => {
      active = false;
      pendingAuth.current?.abort();
      connection.current?.controller.abort();
      window.clearTimeout(connection.current?.timer);
    };
  }, []);

  function clearConnection() {
    pendingAuth.current?.abort();
    pendingAuth.current = undefined;
    const current = connection.current;
    current?.controller.abort();
    window.clearTimeout(current?.timer);
    connection.current = undefined;
    busy.current = false;
    setWorking('');
    setConnected(false);
    setFile(undefined);
    setFileInput('');
    setRows([]);
    setRetry(undefined);
    return current;
  }

  function expire(message: string) {
    clearConnection();
    setStatus({ text: message, error: true });
  }

  async function connect() {
    if (!clientId || !identityReady || busy.current || connection.current) return;
    const controller = new AbortController();
    pendingAuth.current = controller;
    busy.current = true;
    setWorking('Menunggu izin Google…');
    setStatus({ text: '', error: false });
    try {
      const session = await authorize(clientId, controller.signal);
      if (controller.signal.aborted) return;
      connection.current = {
        controller,
        session,
        sheets: new LabSheets(session, controller.signal),
        timer: window.setTimeout(() => {
          expire('Izin kedaluwarsa. Hubungkan Google kembali, lalu buka file dummy dengan ID atau URL-nya.');
        }, session.expiresAt - Date.now()),
      };
      setConnected(true);
      setStatus({ text: 'Izin file aktif. Buat spreadsheet dummy atau buka file dummy yang sudah ada.', error: false });
    } catch (error) {
      if (!controller.signal.aborted) {
        setStatus({ text: error instanceof Error ? error.message : 'Google gagal terhubung.', error: true });
      }
    } finally {
      if (!controller.signal.aborted) {
        pendingAuth.current = undefined;
        busy.current = false;
        setWorking('');
      }
    }
  }

  async function disconnect() {
    const current = clearConnection();
    setStatus({ text: 'Sesi lokal terputus.', error: false });
    if (!current) return;
    busy.current = true;
    setWorking('Mencabut izin Google…');
    const revoked = await revokeIdentity(current.session.token);
    busy.current = false;
    setWorking('');
    setStatus({
      text: revoked
        ? 'Sesi lokal terputus dan izin Google dicabut.'
        : 'Sesi lokal terputus. Pencabutan izin belum terkonfirmasi. Periksa akses aplikasi di Akun Google.',
      error: !revoked,
    });
  }

  async function run(label: string, action: Action) {
    const current = connection.current;
    if (!current || busy.current) return;
    busy.current = true;
    setWorking(label);
    setStatus({ text: '', error: false });
    setRetry(undefined);
    // A previous file snapshot is hidden while a new request is in progress.
    setRows([]);
    try {
      const result = await action(current.sheets);
      if (current.controller.signal.aborted) return;
      setRows(result.rows);
      setFile(result.file);
      setStatus({ text: result.message, error: false });
    } catch (error) {
      if (current.controller.signal.aborted) return;
      if (error instanceof LabError && error.code === 'expired') {
        expire(error.message);
        return;
      }
      if (error instanceof LabError && error.code === 'retry') setRetry({ label, action });
      setStatus({
        text: error instanceof LabError ? error.message : 'Operasi gagal. Periksa koneksi dan coba lagi.',
        error: true,
      });
    } finally {
      if (!current.controller.signal.aborted) {
        busy.current = false;
        setWorking('');
      }
    }
  }

  function createFile() {
    setFile(undefined);
    const runId = crypto.randomUUID();
    void run(creatingFile, async sheets => {
      const created = await sheets.create(runId);
      return { file: created, rows: await sheets.read(created), message: 'Spreadsheet dummy siap diuji.' };
    });
  }

  function openFile(event: FormEvent) {
    event.preventDefault();
    setFile(undefined);
    void run('Memeriksa spreadsheet…', async sheets => {
      const opened = await sheets.open(fileInput);
      return { file: opened, rows: await sheets.read(opened), message: 'Spreadsheet dummy berhasil dibuka.' };
    });
  }

  function readFile(selected: TestFile) {
    void run('Membaca transaksi…', async sheets => ({
      file: selected, rows: await sheets.read(selected), message: 'Pembacaan transaksi dummy berhasil.',
    }));
  }

  function writeFile(selected: TestFile) {
    void run('Menyimpan transaksi…', async sheets => {
      const result = await sheets.writeDummy(selected);
      return {
        file: selected,
        rows: result.rows,
        message: result.inserted
          ? 'Transaksi dummy ditulis dan berhasil dibaca kembali.'
          : 'Ketiga transaksi sudah tersimpan dengan ID dan isi yang sama.',
      };
    });
  }

  return (
    <>
      <header className="top">
        <div className="wrap top-inner">
          <span className="brand">Gajian Terkendali <span>Lab · v{version}</span></span>
          <div className="actions"><a href={import.meta.env.BASE_URL}>Ruang demo</a><a href="#panduan">Panduan uji</a></div>
        </div>
      </header>
      <main className="wrap">
        <h1>Diagnostik Google Sheets</h1>
        <p className="intro">Uji izin Google, kepemilikan spreadsheet, dan simpan-baca transaksi dengan data dummy M1.</p>
        <div className="panels">
          <section className="card" aria-labelledby="connection-heading">
            <div className="card-title">
              <h2 id="connection-heading">Koneksi Google</h2>
              <span className={connected ? 'connection active' : 'connection'}>
                {connected ? 'Terhubung' : 'Terputus'}
              </span>
            </div>
            <p>Izin <code>drive.file</code> memberi akses per file. Gunakan akun Google uji terdaftar.</p>
            {!clientId && <p className="error">Isi <code>VITE_GOOGLE_CLIENT_ID</code> agar koneksi tersedia.</p>}
            {connected || pendingAuth.current
              ? <button className="secondary" onClick={() => void disconnect()}>
                {connected ? 'Putuskan koneksi' : 'Batalkan permintaan izin'}
              </button>
              : <button disabled={!identityReady || Boolean(working)} onClick={() => void connect()}>Hubungkan Google</button>}
          </section>
          <section className="card" aria-labelledby="file-heading">
            <h2 id="file-heading">Spreadsheet uji</h2>
            <p>Buat spreadsheet di Drive akun uji, atau buka spreadsheet dummy yang pernah dibuat dari aplikasi ini.</p>
            <button disabled={!connected || Boolean(working) || retry?.label === creatingFile} onClick={createFile}>
              Buat spreadsheet dummy
            </button>
            <form onSubmit={openFile}>
              <label htmlFor="file-id">ID atau URL spreadsheet dummy</label>
              <div className="form-controls">
                <input id="file-id" value={fileInput} onChange={event => setFileInput(event.target.value)}
                  disabled={!connected || Boolean(working)} autoComplete="off" spellCheck={false}
                  aria-describedby="id-help" />
                <button className="secondary" disabled={!connected || !fileInput.trim() || Boolean(working)}>Buka</button>
              </div>
              <small id="id-help">Tempel URL lengkap dari Google Sheets atau salin ID di antara <code>/d/</code> dan <code>/edit</code>.</small>
            </form>
          </section>
        </div>
        <div className="feedback">
          <p className={status.error ? 'error' : ''} role="status">
            {working || status.text || 'Hubungkan Google untuk memulai pengujian.'}
          </p>
          {retry && <button className="secondary" onClick={() => void run(retry.label, retry.action)}>Coba lagi</button>}
        </div>
        <section className="card ledger" aria-labelledby="ledger-heading">
          <h2 id="ledger-heading">Transaksi dummy</h2>
          {file
            ? <p><a href={'https://docs.google.com/spreadsheets/d/' + file.id + '/edit'}
                target="_blank" rel="noopener noreferrer">Lihat spreadsheet di Google Sheets</a></p>
            : <p>Pilih spreadsheet untuk memulai simpan-baca transaksi.</p>}
          <div className="actions">
            <button disabled={!file || Boolean(working)} onClick={() => file && writeFile(file)}>Tulis 3 transaksi dummy</button>
            <button className="secondary" disabled={!file || Boolean(working)} onClick={() => file && readFile(file)}>Baca ulang</button>
          </div>
          {rows.length > 0 && (
            <>
              <dl className="metrics">
                <div><dt>Jumlah transaksi</dt><dd>{totals.count}</dd></div>
                <div><dt>Pemasukan</dt><dd>{money.format(totals.income)}</dd></div>
                <div><dt>Pengeluaran</dt><dd>{money.format(totals.expense)}</dd></div>
                <div><dt>Total saldo kas</dt><dd>{money.format(totals.cash)}</dd></div>
                <div><dt>Saldo dompet uji</dt><dd>{money.format(totals.balances['Dompet uji'])}</dd></div>
                <div><dt>Saldo tabungan uji</dt><dd>{money.format(totals.balances['Tabungan uji'])}</dd></div>
              </dl>
              <ul className="transactions" aria-label="Daftar transaksi dummy">
                {rows.map(row =>
                  <li key={row.id}>
                    <span>{row.kind} <small><code>{row.id}</code></small></span>
                    <span>{row.destination ? row.account + ' → ' + row.destination : row.account}</span>
                    <span>{money.format(row.amount)} {row.fee > 0 && <small>Biaya {money.format(row.fee)}</small>}</span>
                  </li>,
                )}
              </ul>
            </>
          )}
          {!working && file && !status.error && !rows.length && <p>Belum ada transaksi dummy.</p>}
        </section>
        <details className="card guide" id="panduan" onFocus={event => {
          if (event.target === event.currentTarget) event.currentTarget.open = true;
        }} tabIndex={-1}>
          <summary>Panduan uji</summary>
          <ol>
            <li>Hubungkan akun uji dan beri izin akses file. Izinkan pop-up jika diminta.</li>
            <li>Buat spreadsheet dummy. Simpan ID atau URL Google Sheets untuk membuka file setelah koneksi terputus.</li>
            <li>Tulis data dan baca ulang. Hasil yang diharapkan adalah 3 transaksi, pemasukan Rp100.000, pengeluaran Rp47.500, saldo kas Rp52.500 dan saldo dompet −Rp17.500.</li>
            <li>Jalankan penulisan lagi. Jumlah transaksi seharusnya tetap 3. Saat koneksi terputus atau izin habis, hubungkan kembali dan buka dengan ID atau URL dummy.</li>
          </ol>
          <p>Putuskan koneksi menghapus akses dan tampilan data dari sesi ini serta mencoba mencabut izin aplikasi. Spreadsheet tetap ada di Drive akun uji.</p>
        </details>
      </main>
    </>
  );
}
