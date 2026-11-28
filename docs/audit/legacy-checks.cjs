'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const input = process.argv[2];
assert.ok(input, 'Berikan path direktori legacy/v1.3.2 hasil ekstraksi ZIP');
const backend = readFileSync(join(input, 'Code.gs'), 'utf8');
const html = readFileSync(join(input, 'Index.html'), 'utf8');
const jakarta = 'Asia/Jakarta';
const today = '2026-11-25';
const baseline = '2026-10-01';
const debtA = 'DEBT_00000000-0000-4000-8000-000000000001';
const debtB = 'DEBT_00000000-0000-4000-8000-000000000002';

class AuditDate extends Date {
  constructor(...args) {
    super(...(args.length ? args : [today + 'T05:00:00Z']));
  }
}

function date(iso) {
  return new AuditDate(iso + 'T05:00:00Z');
}

function formatDate(value, timeZone, pattern) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(value);
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return pattern === 'yyyy-MM' ? fields.year + '-' + fields.month
    : fields.year + '-' + fields.month + '-' + fields.day;
}

function ledgerRow(id, iso, type, amount, {
  category = 'Makan', from = 'BCA', to = '', fee = 0, debt = '', status = 'Tercatat'
} = {}) {
  return [id, date(today), date(iso), type, amount, category, from, to, '', fee, debt, status];
}

function fixture(rows = [], debts = []) {
  const ledger = [['ID'], ...rows];
  const obligations = [['ID Utang'], ...debts];
  let locked = false;
  const lock = {
    tryLock() { assert.equal(locked, false); locked = true; return true; },
    releaseLock() { assert.equal(locked, true); locked = false; }
  };
  function table(data, columns) {
    return {
      getLastRow: () => data.length,
      getMaxColumns: () => columns,
      appendRow: row => data.push(Array.from(row)),
      deleteRow: row => data.splice(row - 1, 1),
      getRange(row, col, height = 1, width = 1) {
        return {
          getValues: () => Array.from({ length: height }, (_, i) =>
            Array.from({ length: width }, (_, j) => data[row + i - 1]?.[col + j - 1] ?? '')),
          getValue: () => data[row - 1]?.[col - 1] ?? '',
          setValue(value) { data[row - 1][col - 1] = value; },
          setNumberFormat() {}
        };
      }
    };
  }

  const accounts = ['BCA', 'DANA', 'ShopeePay', 'Tunai', 'BSI', 'SeaBank', 'Lainnya'];
  const setupRows = Array.from({ length: 16 }, () => []);
  setupRows[3][1] = 20;
  setupRows[4][1] = 100_000;
  setupRows[5][1] = baseline;
  accounts.forEach((name, index) => { setupRows[8 + index] = [name, index === 0 ? 10_000 : 0]; });
  const setup = {
    ...table(setupRows, 2),
    getRange(row, ...args) {
      if (typeof row === 'string') return table(setupRows, 2).getRange(Number(row.slice(1)), 2);
      return table(setupRows, 2).getRange(row, ...args);
    }
  };
  const budgetRows = Array.from({ length: 23 }, () => []);
  ['Kebutuhan', 'Keinginan', 'Cicilan', 'Tabungan (target)'].forEach((group, i) => {
    budgetRows[3 + i] = [group, 0];
  });
  budgetRows[12] = ['Makan', 'Kebutuhan'];
  const sheets = {
    'DATA MOBILE v0.2': table(ledger, 12),
    'SETUP GAJIAN v0.5': setup,
    'BUDGET GAJIAN v0.6': table(budgetRows, 2),
    'UTANG v0.7': table(obligations, 12)
  };
  const properties = { GT_BOUND_SHEET: 'dummy-sheet', GT_BOUND_PROJECT: 'dummy-project' };
  const context = vm.createContext({
    Date: AuditDate, Session: { getScriptTimeZone: () => jakarta },
    Utilities: { formatDate },
    LockService: { getDocumentLock: () => lock },
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties[key] }) },
    ScriptApp: { getScriptId: () => 'dummy-project' },
    SpreadsheetApp: {
      openById(id) {
        assert.equal(id, 'dummy-sheet');
        return { getSheetByName: name => sheets[name] ?? null };
      },
      flush() {}
    }
  });
  new vm.Script(backend).runInContext(context, { timeout: 1000 });
  return { context, ledger, obligations };
}

test('T01: sintaks Code.gs dan skrip inline Index.html', () => {
  assert.ok(new vm.Script(backend));
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 1);
  assert.ok(new vm.Script(scripts[0][1]));
});

test('T02: siklus tanggal 31 melintasi Februari kabisat dan pergantian tahun', () => {
  const { context } = fixture();
  const feb = context.periodFor_(date('2024-02-29'), 31, jakarta);
  assert.equal(feb.start, '2024-02-29');
  assert.equal(feb.endExclusive, '2024-03-31');
  const jan = context.periodFor_(date('2026-01-01'), 31, jakarta);
  assert.equal(jan.start, '2025-12-31');
  assert.equal(jan.endExclusive, '2026-01-31');
});

test('T03: saldo, transfer dengan selisih, batas baseline, masa depan dan pembatalan', () => {
  const { context } = fixture([
    ledgerRow('salary000', baseline, 'Pemasukan', 2000, { category: 'Gaji' }),
    ledgerRow('expense00', today, 'Pengeluaran', 300, { fee: 25 }),
    ledgerRow('transfer0', today, 'Transfer', 950, { to: 'DANA', fee: 70 }),
    ledgerRow('prebase00', '2026-09-30', 'Pemasukan', 999),
    ledgerRow('future000', '2026-11-26', 'Pemasukan', 999),
    ledgerRow('canceled0', today, 'Pengeluaran', 999, { status: 'Dibatalkan' })
  ]);
  const snapshot = context.getFinancialSnapshot();
  assert.equal(snapshot.balances.BCA, 10_655);
  assert.equal(snapshot.balances.DANA, 950);
  assert.equal(snapshot.totalBalance, 11_605);
  assert.equal(snapshot.ignoredBeforeBaseline, 1);
  assert.equal(snapshot.ignoredFuture, 1);
  assert.equal(snapshot.expense, 395);
  assert.equal(snapshot.fee, 95);
  assert.equal(snapshot.transfer, 950);
  assert.equal(snapshot.count, 2);
});

test('T04: simpan ulang ID yang sama dan batalkan dua kali', () => {
  const { context, ledger } = fixture();
  const request = { requestId: 'request01', type: 'Pengeluaran', amount: 100,
    category: 'Makan', account: 'BCA', date: today };
  assert.equal(context.saveTransaction(request).ok, true);
  assert.equal(context.saveTransaction(request).duplicated, true);
  assert.equal(ledger.length, 2);
  assert.equal(context.cancelTransaction(request.requestId).ok, true);
  assert.equal(context.cancelTransaction(request.requestId).alreadyCancelled, true);
  assert.equal(ledger[1][11], 'Dibatalkan');
  assert.equal(context.getFinancialSnapshot().totalBalance, 10_000);
});

test('T05: hapus hanya utang tanpa referensi, termasuk saat referensi dibatalkan', () => {
  const { context, obligations, ledger } = fixture([
    ledgerRow('payment01', today, 'Pengeluaran', 100, { category: 'Cicilan', debt: debtB })
  ], [[debtA, 'A', 1000, date('2026-11-01')], [debtB, 'B', 1000, date('2026-11-01')]]);
  assert.throws(() => context.deleteDebtV132(debtB), /riwayat transaksi/);
  context.cancelTransaction('payment01');
  assert.throws(() => context.deleteDebtV132(debtB), /riwayat transaksi/);
  const before = JSON.stringify(ledger);
  const total = context.getFinancialSnapshot().totalBalance;
  assert.equal(context.deleteDebtV132(debtA).id, debtA);
  assert.equal(obligations.length, 2);
  assert.equal(obligations[1][0], debtB);
  assert.equal(JSON.stringify(ledger), before);
  assert.equal(context.getFinancialSnapshot().totalBalance, total);
});

test('T06: cicilan, jatuh tempo, rasio parsial dan pemulihan kewajiban', () => {
  const { context } = fixture([
    ledgerRow('payment01', today, 'Pengeluaran', 100, { category: 'Cicilan', debt: debtA, fee: 5 })
  ], [[debtA, 'A', 1000, date('2026-11-01'), date(today), '', '', '', '', '', 400, false],
    [debtB, 'B', 200, date('2026-11-01'), '', '', '', '', '', '', 0, true]]);
  const debts = context.getDebts();
  assert.equal(debts.totalRemaining, 1100);
  assert.equal(debts.items[0].displayState, 'due');
  assert.equal(debts.items[0].remainingPayments, 3);
  assert.equal(debts.items[0].showDashboard, false);
  const risk = context.debtRatioV11_(debts.items, 1000, 2000);
  assert.equal(risk.ratio, 40);
  assert.equal(risk.unknown, 1);
  assert.equal(risk.over, true);
  context.cancelTransaction('payment01');
  assert.equal(context.getDebts().totalRemaining, 1200);
});

test('T07: cakupan kalender, kantong tabungan dan minggu pembanding sepadan', () => {
  const { context } = fixture();
  const rows = [
    ledgerRow('expense01', '2026-11-18', 'Pengeluaran', 20),
    ledgerRow('expense02', '2026-11-19', 'Pengeluaran', 50),
    ledgerRow('expense03', today, 'Pengeluaran', 100),
    ledgerRow('transfer0', today, 'Transfer', 200, { to: 'DANA', fee: 5 })
  ];
  const reports = context.calculateCalendarInsightsV12_(
    rows, { baseline, opening: { BCA: 1000, DANA: 0 } }, today, '2026-11', ['DANA'], jakarta);
  assert.equal(reports.week.expense, 105);
  assert.equal(reports.month.expense, 175);
  assert.equal(reports.annual.partial, true);
  assert.equal(reports.savings.total, 200);
  const weekly = context.calculateWeeklyInsightsV08_(rows, baseline, today, jakarta);
  assert.equal(weekly.previous.end, '2026-11-18');
  assert.equal(weekly.previous.total, 20);
  assert.equal(weekly.difference, 85);
});

test('T08: Setup nol rupiah yang sudah ditinjau tetap selesai', () => {
  const { context } = fixture();
  const guide = context.calculateGuideStatusV09_([], { baseline, todayIso: today, tz: jakarta,
    cycle: { start: '2026-11-20', endExclusive: '2026-12-20' }, plannedSalary: 0,
    openingTotal: 0, setupReviewed: true, budgetSaved: false });
  assert.equal(guide.configured, true);
  assert.equal(guide.completedSteps, 1);
});

test('O01: ID sama dengan nominal berubah tetap dianggap duplikat', () => {
  const { context, ledger } = fixture();
  const request = { requestId: 'request01', type: 'Pengeluaran', amount: 100,
    category: 'Makan', account: 'BCA', date: today };
  context.saveTransaction(request);
  assert.equal(context.saveTransaction({ ...request, amount: 200 }).duplicated, true);
  assert.equal(ledger[1][4], 100);
});

test('O02: baris dengan rekening yang tidak dikenal membuat budget/insight berbeda dari saldo', () => {
  const rows = [ledgerRow('expense01', today, 'Pengeluaran', 100, { from: 'Rekening lama' })];
  const { context } = fixture(rows);
  assert.equal(context.getFinancialSnapshot().expense, 0);
  assert.equal(context.getBudgetOverview().groups[0].actual, 100);
  assert.equal(context.calculateWeeklyInsightsV08_(rows, baseline, today, jakarta).current.total, 100);
});

test('O03: satu pengeluaran berbiaya dihitung sebagai dua komponen mingguan', () => {
  const rows = [ledgerRow('expense01', today, 'Pengeluaran', 100, { fee: 5 })];
  const { context } = fixture(rows);
  assert.equal(context.getFinancialSnapshot().count, 1);
  assert.equal(context.calculateWeeklyInsightsV08_(rows, baseline, today, jakarta).current.transactionCount, 2);
});

test('O04: semua transaksi batal membuat penguncian baseline terbuka kembali', () => {
  const { context } = fixture([
    ledgerRow('expense01', today, 'Pengeluaran', 100, { status: 'Dibatalkan' })
  ]);
  assert.equal(context.getSetup().safety.baselineLocked, false);
});
