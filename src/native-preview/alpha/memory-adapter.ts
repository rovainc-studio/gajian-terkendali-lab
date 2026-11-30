import { attest, canonicalJson, check, verifyArchive } from './archive';
import type { Archive, Witness } from './archive';

export type StoredAlpha = Readonly<{ raw: string; witness: Witness }>;
export type MockFault = 'before_commit' | 'after_commit';

const lastHash = (witness: Witness) => witness.revisions.at(-1)!.hash;

/** One synthetic document with an independent in-process witness and atomic compare-and-set. */
export class MemoryAlphaAdapter {
  private workbook?: string;
  private trusted?: Witness;

  get head(): string | null {
    return this.trusted ? lastHash(this.trusted) : null;
  }

  async open(): Promise<StoredAlpha> {
    const raw = this.workbook;
    const witness = this.trusted;
    check(raw !== undefined && witness, 'Tidak ada data contoh atau bukti independen.');
    await verifyArchive(raw, witness);
    check(this.trusted === witness && this.workbook === raw, 'Data berubah saat dibuka. Coba buka kembali.');
    return { raw, witness: structuredClone(witness) };
  }

  async save(archive: Archive, expectedHead: string | null, fault?: MockFault): Promise<StoredAlpha> {
    const current = this.trusted;
    const previousRaw = this.workbook;
    const raw = canonicalJson(archive);
    const witness = await attest(JSON.parse(raw) as Archive);
    if (current) {
      check(previousRaw !== undefined, 'Data hilang. Pulihkan cadangan sebelum menyimpan.');
      await verifyArchive(previousRaw, current);
      check(this.trusted === current && this.workbook === previousRaw, 'Konflik penulis. Buka kembali data.');
      if (canonicalJson(current) === canonicalJson(witness)) return this.open();
      check(expectedHead === lastHash(current) && current.datasetId === witness.datasetId &&
        witness.revisions.length > current.revisions.length &&
        canonicalJson(witness.revisions.slice(0, current.revisions.length)) === canonicalJson(current.revisions),
      'Kepala, dataset, atau payload berbeda. Buka kembali data.');
    } else {
      check(expectedHead === null && this.trusted === undefined && this.workbook === undefined,
        'Konflik penulis. Buka kembali data.');
    }
    if (fault === 'before_commit') throw new Error('Simulasi gagal sebelum commit.');
    // Both facts commit together in this mock. No await between CAS and publication.
    this.workbook = raw;
    this.trusted = witness;
    if (fault === 'after_commit') throw new Error('Simulasi respons hilang setelah commit.');
    return this.open();
  }

  /** Model a changed transport document without granting it control over the witness. */
  simulateWorkbookLoss(raw?: string) {
    this.workbook = raw;
  }

  async recover(backup: string, expectedHead: string): Promise<StoredAlpha> {
    const witness = this.trusted;
    const damaged = this.workbook;
    check(witness && expectedHead === lastHash(witness), 'Bukti kepala pemulihan tidak tersedia atau usang.');
    await verifyArchive(backup, witness);
    check(this.trusted === witness && this.workbook === damaged, 'Data berubah saat pemulihan.');
    this.workbook = backup;
    return this.open();
  }
}
