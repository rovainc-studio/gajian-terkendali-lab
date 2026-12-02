import { Button, Feedback, Input } from '../m2/ui';
import { Panel, PanelHead } from './views';

export function DailyRecovery({ busy, pending, fault, run }: {
  busy: boolean; pending: boolean; fault: string;
  run(action: 'export' | 'retry' | File): Promise<void>;
}) {
  return <Panel>
    <PanelHead title="Cadangan dan pemulihan" />
    <p className="v-note">Unduh cadangan setelah perubahan penting. Uji berkas JSON di tab ini dengan bukti head yang disimpan terpisah di memori tab.</p>
    <p className="v-note">Muat ulang atau tutup tab akan menghapus buku dan bukti uji. Cadangan lama, rusak, atau dari buku lain ditolak. Periksa simpan tertunda sebelum membuat cadangan.</p>
    <div className="v-actions">
      <Button variant="primary" disabled={busy || pending} onClick={() => void run('export')}>Unduh cadangan</Button>
      <Button disabled={busy} onClick={() => void run('retry')}>{pending ? 'Periksa dan ulangi simpan' : 'Verifikasi ulang buku'}</Button>
    </div>
    <Input label="Buka cadangan JSON untuk diperiksa" type="file" accept=".json,application/json" disabled={busy || pending}
      onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void run(file);
      }} />
    {fault && <Feedback tone="error">{fault}</Feedback>}
  </Panel>;
}
