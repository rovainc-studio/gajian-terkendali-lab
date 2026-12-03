import { useState } from 'react';
import type { FormEvent } from 'react';
import { verifyArchive } from '../engineering/layout4/client';
import { PILOT_ACTUAL_VERSIONS, PILOT_VERSIONS, appProperties, validRun } from '../engineering/layout4/sheets-proof/protocol';
import { LIMIT, check, hash } from '../engineering/layout4/wire';
import { Button, Input } from '../src/m2/ui';
import { readTarget, readWitness } from './session';

type KitProfile = 'pilot-fixture' | 'pilot-actual';

export function inspectRecoveryKit(identity: string, witness: string, archive: string, profile: KitProfile = 'pilot-fixture') {
  check(identity.length > 0 && identity.length <= 1024, 'Ukuran identitas kit tidak sah.');
  const identityData = JSON.parse(identity) as { run?: unknown };
  check(validRun(identityData?.run), 'Identitas kit tidak memiliki run yang sah.');
  const target = readTarget(identity, identityData.run);
  const proof = readWitness(witness);
  check(proof?.binding?.fileId === 'dummy-file-' + hash(target.fileId) &&
    proof.binding.datasetId === appProperties(target.run, profile).gt2Dataset, 'Identitas dan bukti kit berbeda.');
  check(proof.head?.version <= (profile === 'pilot-actual' ? PILOT_ACTUAL_VERSIONS : PILOT_VERSIONS), 'Versi bukti melampaui batas pilot.');
  const { projection } = verifyArchive(proof.binding, archive, proof);
  return { version: proof.head.version, cash: projection.tracked, savings: projection.savings, difference: projection.difference };
}

export function downloadKitIdentity(raw: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: 'gt2-identitas-pilot.json' });
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function file(data: FormData, field: string, limit: number) {
  const value = data.get(field);
  check(value instanceof File && value.size > 0 && value.size <= limit, 'Berkas kit kosong atau melampaui batas.');
  return value;
}

const rupiah = (value: string) => 'Rp' + BigInt(value).toLocaleString('id-ID');
type Outcome = { ok: true; result: ReturnType<typeof inspectRecoveryKit> } | { ok: false };

export function RecoveryKit({ profile }: { profile?: KitProfile }) {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  async function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setOutcome(undefined);
    try {
      const data = new FormData(event.currentTarget);
      const [identity, proof, archive] = await Promise.all([
        file(data, 'identity', 1024).text(), file(data, 'proof', 8192).text(), file(data, 'archive', LIMIT.archiveBytes).text(),
      ]);
      setOutcome({ ok: true, result: inspectRecoveryKit(identity, proof, archive, profile) });
    } catch {
      setOutcome({ ok: false });
    } finally {
      setBusy(false);
    }
  }
  return <details>
    <summary>Periksa kit recovery secara offline</summary>
    <p>Pilih identitas, bukti dari sumber tepercaya yang terpisah, dan arsip privat. Pemeriksaan hanya membaca berkas di browser ini.
      Hasil menunjukkan kecocokan sampai versi yang diberikan. Periksa versi terakhir sebelum pairing. Kit dan workbook yang sama-sama
      dikembalikan ke versi lama dapat tetap terlihat cocok.</p>
    <p>Kepemilikan, izin privat, dan struktur sheet diperiksa saat pairing ke workbook.</p>
    <form onSubmit={inspect} onChange={() => setOutcome(undefined)}>
      <fieldset disabled={busy}>
        <div className="fields">
          <Input label="Berkas identitas kit" name="identity" type="file" accept=".json,application/json" required />
          <Input label="Berkas bukti terpisah" name="proof" type="file" accept=".json,application/json" required />
          <Input label="Berkas arsip privat" name="archive" type="file" accept=".json,application/json" required />
        </div>
        <Button type="submit">Verifikasi kit lokal</Button>
      </fieldset>
    </form>
    {busy && <p role="status">Memeriksa kit recovery.</p>}
    {outcome?.ok && <p role="status">Kit cocok sampai versi {outcome.result.version}. Kas {rupiah(outcome.result.cash)},
      simpanan {rupiah(outcome.result.savings)}, selisih {rupiah(outcome.result.difference)}.</p>}
    {outcome?.ok === false && <p role="status">Kit recovery ditolak. Periksa identitas, sumber bukti, versi dan arsip.</p>}
  </details>;
}
