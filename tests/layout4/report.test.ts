import ExcelJS from 'exceljs';
import { reportXlsx } from '../../layout4-daily/report-xlsx';
import { it, expect, vi } from 'vitest';
import { Layout4, MemoryDevice } from '../../engineering/layout4/client';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { OWNER, RUN, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { mkdirSync, writeFileSync } from 'node:fs';
import { activeEntries, historyReport, reportCsv, selectEntries } from '../../layout4-daily/history-export';
import { decode } from '../../engineering/layout4/wire';
import type { State, RecordEntry } from '../../engineering/layout4/finance';
import type { Archive } from '../../engineering/layout4/mock';
import { clock, opening, expense, income, transfer } from './fixtures';

import { reportPdf } from '../../layout4-daily/report-pdf';

// Vitest's Node runner uses asset paths. Match Vite's production inline imports.
vi.mock('dejavu-fonts-ttf/ttf/DejaVuSans.ttf?inline', async () => ({
  default: 'data:font/ttf;base64,' + (await import('node:fs')).readFileSync('node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf', 'base64'),
}));
vi.mock('../../layout4-connected/a2-symbol.png?inline', async () => ({
  default: 'data:image/png;base64,' + (await import('node:fs')).readFileSync('layout4-connected/a2-symbol.png', 'base64'),
}));

it('reconciles filtered history with postings, including fees, correction and principal', async () => {
  const provider = new SheetsProvider('pilot-fixture');
  const { invitation, workbook } = await RestProofWorkbook.create(RUN, opening, provider.send, OWNER, undefined, undefined, 'pilot-fixture');
  const client = new Layout4(workbook, new MemoryDevice(), clock);
  await client.pair(invitation.witness);
  const post = (source: typeof client, id: string, payload: ReturnType<typeof expense>) => ({ ...source.stamp(id), kind: "post" as const, payload });
  await client.commit(post(client,'salary',income('12500000000')));
  await client.commit(post(client,'savings',transfer('250000')));
  await client.commit(post(client,'initial',expense('100')));
  await client.commit({ ...client.stamp('revision'), kind:'correct', payload:{
    target: await client.review('initial'), reason:'Revisi uji', replacement:{ ...expense('50000'), note:'=SUM(1,2) "Kopi" & roti · café' },
  }});
  await client.commit({ ...client.stamp('loan'), kind:'debt-open', payload:{ label:'Laptop', obligation:'4000000', dueOn:'2026-12-01' }});
  await client.commit({ ...client.stamp('payment'), kind:'debt-pay', payload:{ debtId:'loan', account:'ops', date:'2026-12-01',
    observedDebit:'200000', split:{principal:'180000',interest:'15000',admin:'5000',penalty:'0'} }});
  for (let i=0;i<27;i++) await client.commit(post(client,'lunch-'+i,{
    ...expense(String(20000+i*1000),'2026-11-'+String(i+1).padStart(2,'0')),
    note:i===1 ? 'Belanja dapur untuk acara keluarga, termasuk bahan sarapan, buah, susu, sayur dan beberapa keperluan akhir pekan.' : 'Makan siang',
  }));
  const archive = decode<Archive>(await client.exportArchive());
  const state = decode<State>(archive.checkpoint);
  const records = archive.records.map(r => decode<RecordEntry>(r));
  const entries = activeEntries(records).sort((a,b) => b.draft.date.localeCompare(a.draft.date));
  const report = historyReport(entries,state,records,'2026-11-01 s.d. 2026-12-01 · Jenis Semua · Semua kategori · 31 transaksi');
  expect(report.rows).toHaveLength(31);
  expect(report.summary.map(row=>row[1])).toEqual([12500000000n,961657n,180000n,0n,12498858343n]);
  expect(BigInt((await client.open()).tracked)-980000n).toBe(report.summary[4][1]);
  expect(reportCsv(report)).toContain(`"'=SUM(1,2) ""Kopi""`);
  expect(selectEntries(entries,'2026-11-15','2026-11-15','income-salary')).toHaveLength(1);
  expect(historyReport([],state,[],'').summary.every(row=>row[1]===0n)).toBe(true);
  const book = new ExcelJS.Workbook();
  const xlsx = await reportXlsx(report);
  await book.xlsx.load(xlsx);
  expect(book.worksheets.map(s => s.name)).toEqual(["Ringkasan","Transaksi","Anggaran","Cicilan","Kategori"]);
  expect(book.worksheets[0].getCell("B7").value).toBe(12498858343);
  expect(book.worksheets[1].getCell("A2").value).toBeInstanceOf(Date);
  expect(book.worksheets[1].getColumn(13).values).toContain('=SUM(1,2) "Kopi" & roti · café');
  const single = selectEntries(entries,"2026-11-15","2026-11-15","income-salary");
  expect(historyReport(single,state,records,"").summary[4][1]).toBe(12500000000n);
  const pdf = Buffer.from(reportPdf(report));
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(3);
  const output = process.env.GT2_SAMPLE_DIR;
  if (output) {
    mkdirSync(output, { recursive: true });
    writeFileSync(output + '/GT2.csv', reportCsv(report));
    writeFileSync(output + '/GT2.xlsx', new Uint8Array(xlsx));
    writeFileSync(output + '/GT2.pdf', pdf);
  }
}, 60000);
