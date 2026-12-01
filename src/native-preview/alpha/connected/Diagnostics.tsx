import { useState } from 'react';
import { Button } from '../../../m2/ui';
import { money } from '../../presentation';
import { diagnosticSteps, runDiagnostics } from './scenarios';
import type { DiagnosticResult } from './scenarios';
import type { ConnectedGoogle } from './transport';

function summary(reading: NonNullable<DiagnosticResult['before']>) {
  return 'Versi ' + reading.version + ' · Kas ' + money(reading.cash) + ' · Selisih ' + money(reading.difference);
}

export function Diagnostics({ google, busy, run }: {
  google: ConnectedGoogle; busy: boolean; run: (task: () => Promise<void>) => Promise<void>;
}) {
  const [results, setResults] = useState<DiagnosticResult[]>([]);
  const [counts, setCounts] = useState('');
  async function diagnostic() {
    setResults([]);
    setCounts('');
    const start = { ...google.stats };
    const time = performance.now();
    await runDiagnostics(google, row => setResults(previous => [...previous, row]));
    const current = google.stats;
    setCounts('Durasi ' + Math.round(performance.now() - time) + ' ms · Drive ' +
      (current.driveReads - start.driveReads) + ' baca / ' + (current.driveWrites - start.driveWrites) +
      ' tulis · Sheets ' + (current.sheetsReads - start.sheetsReads) + ' baca / ' +
      (current.sheetsWrites - start.sheetsWrites) + ' tulis.');
  }

  return <details className="audit-receipt connected-disclosure">
    <summary>Diagnostik teknis</summary>
    <p>Rute ini mengirim permintaan ke Google Sheets. Tes timeout memakai injeksi gangguan dan balapan memakai dua klien
      dalam sesi OAuth yang sama. Uji otomatis memakai endpoint Google tiruan.</p>
    <Button variant="secondary" disabled={busy} onClick={() => void run(diagnostic)}>Jalankan rangkaian diagnostik</Button>
    <ol aria-label="Hasil diagnostik" className="connected-results" aria-live="polite">
      {diagnosticSteps.map((label, index) => {
        const result = results[index];
        return <li key={label}>
          <strong>{result ? result.passed ? 'Lulus' : 'Gagal' : 'Belum dijalankan'} · {label}</strong>
          {result && <>
            {result.before && <div>Sebelum · {summary(result.before)}</div>}
            {result.after && <div>Sesudah · {summary(result.after)}</div>}
            <p>{result.detail}</p>
          </>}
        </li>;
      })}
    </ol>
    {counts && <p>{counts}</p>}
    <p>Muat ulang, uji akun kedua, dan pasangkan dua perangkat secara terpisah sesuai panduan owner.</p>
  </details>;
}
