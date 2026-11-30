import { useState } from 'react';
import { Button, Card, Feedback } from '../../m2/ui';
import type { PreviewController } from '../controller';
import { AlphaIntegrityError } from './archive';
import { MemoryAlphaAdapter } from './memory-adapter';

export function MockControls({ controller, onOpened }: { controller: PreviewController; onOpened: () => void }) {
  const [store] = useState(() => new MemoryAlphaAdapter());
  const [head, setHead] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string }>();

  async function run(action: 'save' | 'open') {
    setBusy(true);
    setResult(undefined);
    try {
      const stored = action === 'save' ? await store.save(controller.exportArchive(), head) : await store.open();
      if (action === 'open') {
        await controller.restore(stored);
        onOpened();
      }
      setHead(stored.witness.revisions.at(-1)!.hash);
      setResult({ ok: true, message: (action === 'save' ? 'Simpanan contoh terverifikasi' : 'Simpanan contoh dibuka') +
        ' · versi ' + stored.witness.headVersion });
    } catch (error) {
      setResult({ ok: false, message: error instanceof AlphaIntegrityError ? error.message : 'Simpanan contoh belum dapat diverifikasi.' });
    } finally {
      setBusy(false);
    }
  }

  return <Card className="native-panel native-guide">
    <h2>Simpanan uji Private Alpha</h2>
    <p className="muted">Simpanan mock berlaku selama tab ini terbuka. Reset mengosongkan pratinjau, dan simpanan contoh masih dapat dibuka kembali di tab yang sama.</p>
    <div className="page-actions">
      <Button disabled={busy || controller.snapshot.baseline.status !== 'confirmed'} onClick={() => void run('save')}>Simpan contoh</Button>
      <Button disabled={busy || head === null} onClick={() => void run('open')}>Buka simpanan contoh</Button>
    </div>
    {result && <Feedback tone={result.ok ? 'success' : 'error'}>{result.message}</Feedback>}
  </Card>;
}
