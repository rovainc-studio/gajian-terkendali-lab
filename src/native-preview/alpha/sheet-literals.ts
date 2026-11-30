import { check } from './archive';

// Review-only contract fixture. A connected adapter must verify userEnteredValue, not formattedValue.
export type SheetTextCell = Readonly<{ userEnteredValue: { stringValue: string } }>;

export function sheetTextCell(value: string): SheetTextCell {
  check(typeof value === 'string', 'Sel keuangan harus berupa teks literal.');
  return { userEnteredValue: { stringValue: value } };
}

export function readSheetText(cell: unknown): string {
  const entry = (cell as Partial<SheetTextCell> | null)?.userEnteredValue;
  check(entry && typeof entry.stringValue === 'string' && Object.keys(entry).length === 1,
    'Sel formula, angka, atau nilai kosong tidak dapat dipakai sebagai fakta.');
  return entry.stringValue;
}
