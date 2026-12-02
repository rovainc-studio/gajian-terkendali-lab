import { useLayoutEffect, useRef, useState } from 'react';
import { Button, Feedback, Select } from '../m2/ui';
import { Setup, ThemeToggle } from '../native-preview/NativePreview';
import { PreviewController } from '../native-preview/controller';
import { DailySession } from './daily-session';
import { App } from './main';
import { Panel, PanelHead, ScreenHead } from './views';

export function DailyEntry({ clock = () => new Date() }: { clock?: () => Date }) {
  const [setup] = useState(() => new PreviewController(clock));
  const [dark, setDark] = useState(false);
  const [day, setDay] = useState('25');
  const [session, setSession] = useState<DailySession>();
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState('');
  const opening = useRef(false);
  const confirmed = setup.snapshot.baseline.status === 'confirmed';

  useLayoutEffect(() => {
    if (!session) document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark, session]);

  async function begin() {
    if (opening.current) return;
    opening.current = true;
    setBusy(true); setFault('');
    try {
      const local = await DailySession.begin(setup.snapshot, Number(day), clock);
      location.hash = 'ringkasan';
      setSession(local);
      requestAnimationFrame(() => document.querySelector<HTMLElement>('.v-head h1')?.focus({ preventScroll: true }));
    } catch (error) {
      setFault(error instanceof Error ? error.message : 'Buku harian belum dapat dibuka.');
    } finally {
      opening.current = false;
      setBusy(false);
    }
  }

  if (session) return <App dailySession={session} initialDark={dark} />;

  return <div className="v050 v-daily-setup">
    <header className="v-topbar">
      <a className="v-brand" href="/v050.html"><span className="v-brand-mark" aria-hidden="true">GT</span><strong>Gajian Terkendali</strong></a>
      <div className="v-top-actions"><span className="v-dummy"><i />Data sintetis</span>
        <ThemeToggle dark={dark} onToggle={() => setDark(value => !value)} /></div>
    </header>
    <main className="v-content" id="isi-utama">
      <ScreenHead title="Siapkan pencatatan harian" subtitle="Tentukan rekening, saldo awal, dan siklus gajian untuk mulai mencatat." />
      <Panel className="v-daily-intro">
        <PanelHead title="Sebelum mulai" />
        <ol className="v-setup-list">
          <li>Pilih tanggal awal pencatatan dalam zona waktu Asia/Jakarta.</li>
          <li>Tambahkan rekening yang ingin dilacak dan isi saldo pada awal hari itu, termasuk saldo Rp0.</li>
          <li>Pilih hari gajian, lalu konfirmasi saldo awal. Estimasi gaji dapat diisi nanti di Rencana.</li>
        </ol>
        <p className="v-note">Gunakan angka rekaan. Buku dan bukti verifikasi ada di tab ini sampai halaman ditutup atau dimuat ulang.</p>
      </Panel>
      <Panel className="v-daily-cycle">
        <PanelHead title="Siklus gajian" />
        <Select label="Hari gajian" value={day} disabled={busy} onChange={event => setDay(event.target.value)}>
          {Array.from({ length: 31 }, (_, index) => <option key={index}>{index + 1}</option>)}
        </Select>
        <p className="v-note">Bulan yang lebih pendek memakai hari terakhir bulan tersebut.</p>
      </Panel>
      {confirmed ? <Button variant="primary" disabled={busy} onClick={() => void begin()}>{busy ? 'Sedang membuka buku' : 'Coba buka kembali'}</Button>
        : <Setup controller={setup} onConfirmed={() => void begin()} />}
      {fault && <Feedback tone="error">{fault}</Feedback>}
    </main>
  </div>;
}
