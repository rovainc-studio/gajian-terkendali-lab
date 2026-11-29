import { describe, expect, it } from 'vitest';
import { summarize } from '../src/finance/ledger';
import { DemoConflict, demoEntry, demoId, expenditure, newDraft, readDemo, reserved, saveDemo } from '../src/m2/demo';

function memory() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

describe('data dummy M2', () => {
  it('merekonsiliasi kas, alokasi, saldo rekening, dan kategori', () => {
    const rows = readDemo(memory());
    expect(summarize(rows)).toMatchObject({
      income: 5_000_000, expense: 3_500_000, cash: reserved,
      balances: { 'Dompet uji': 1_300_000, 'Tabungan uji': 200_000 },
    });
    expect(expenditure(rows).map(part => part.amount)).toEqual([2_100_000, 1_050_000, 350_000, 0]);
  });

  it('menolak pecahan, format eksponensial, tanggal tidak valid, dan transfer sendiri', () => {
    const id = demoId();
    const { errors, row } = demoEntry({
      ...newDraft, kind: 'Transfer', amount: '1e3', date: '2026-02-31',
      destination: newDraft.account, fee: '10.5',
    }, id);
    expect(row).toBeUndefined();
    expect(Object.keys(errors)).toEqual(['amount', 'destination', 'fee', 'date']);
  });

  it('mengonfirmasi baca balik, mempertahankan retry idempoten, dan menolak konflik', () => {
    const storage = memory();
    const row = demoEntry({
      ...newDraft, kind: 'Transfer', category: 'Mutasi internal', amount: '70000', fee: '2500',
    }, demoId()).row!;
    expect(() => saveDemo({ ...storage, setItem: () => {} }, row)).toThrow('belum terkonfirmasi');
    const rows = saveDemo(storage, row);
    expect(readDemo(storage)).toEqual(rows);
    expect(saveDemo(storage, row)).toEqual(rows);
    expect(() => saveDemo(storage, { ...row, amount: 1 })).toThrow(DemoConflict);
    expect(readDemo(storage)).toEqual(rows);
    expect(summarize(rows)).toMatchObject({
      income: 5_000_000, expense: 3_502_500, cash: 1_497_500,
      balances: { 'Dompet uji': 1_227_500, 'Tabungan uji': 270_000 },
    });
  });
});
