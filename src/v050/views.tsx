import type { ReactNode } from 'react';
import { Button, Icon } from '../m2/ui';
import { addCalendarDays } from '../../engineering/m3_1-native/business-date';
import { classifyFlows } from '../../engineering/m3_1-native/ledger-events';
import { budgetCoverage, daysToPayday, debtPositions, openInstallments, remainingAllocations } from './daily-planning';
import { daysBetween } from './report';
import type { Cycle } from '../../engineering/m3_1-native/payday-plan';
import type { PreviewController } from '../native-preview/controller';
import { money } from '../native-preview/presentation';
import { effective, planningFacts } from './notebook';
import type { Workspace } from './notebook';

const short = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const long = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export function dateText(date: string, full = false) { return (full ? long : short).format(new Date(date + 'T00:00:00Z')); }
export function cycleText(cycle: Cycle) {
  const day = addCalendarDays(cycle.end, -1);
  return dateText(cycle.start) + ' – ' + dateText(day.ok ? day.value : cycle.end);
}
export const endOf = (cycle: Cycle) => {
  const day = addCalendarDays(cycle.end, -1);
  return day.ok ? day.value : cycle.end;
};

export function ScreenHead({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) {
  return <header className="v-head page-head">
    <div><h1 tabIndex={-1}>{title}</h1><p>{subtitle}</p></div>
    {actions && <div className="v-head-actions">{actions}</div>}
  </header>;
}
export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={'v-panel ' + className}>{children}</section>;
}
export function PanelHead({ title, action }: { title: string; action?: ReactNode }) {
  return <header className="v-panel-head"><h2>{title}</h2>{action}</header>;
}
export function Progress({ actual, target, title }: { actual: string; target: string; title: string }) {
  const limit = BigInt(target);
  const fraction = limit > 0n ? BigInt(actual) * 10000n / limit : 0n;
  return <progress value={Number(fraction < 0n ? 0n : fraction > 10000n ? 10000n : fraction) / 100} max={100} aria-label={title} />;
}

export function activity(state: Workspace, controller: PreviewController) {
  const account = (id: string) => state.native.accounts.find(item => item.id === id)?.label ?? 'Rekening';
  const ordinary = controller.transactions.map(({ event, details, changedBy, replacementOf }) => ({
    id: event.id, date: event.date, kind: event.kind, active: event.status === 'posted',
    title: details.note || details.category.name, category: details.category.name, categoryId: details.category.id,
    accounts: event.kind === 'transfer' ? [event.account, event.destination] : [event.account],
    account: account(event.account) + (event.kind === 'transfer' ? ' → ' + account(event.destination) : ''),
    amount: event.kind === 'transfer' ? event.sent : event.amount,
    status: changedBy?.references.resultingRecordId ? 'Diganti' : changedBy ? 'Dibatalkan' : replacementOf ? 'Pengganti' : '',
    reason: changedBy?.reason ?? replacementOf?.reason, reference: changedBy?.references.resultingRecordId ?? replacementOf?.references.originalRecordId,
    fee: event.kind === 'income' ? '' : event.fee ?? '',
  }));
  const ordinaryIds = new Set(ordinary.map(row => row.id));
  const other = effective(state.native).flatMap(event => {
    if (event.date < state.native.baseline.date || event.date > state.native.today ||
        (event.status !== 'posted' && event.status !== 'imported') || ordinaryIds.has(event.id) ||
        event.kind === 'debt_registration' || event.kind === 'allocation') return [];
    const debt = 'debtId' in event ? state.debts.find(row => row.id === event.debtId) : undefined;
    const transfer = event.kind === 'transfer' || event.kind === 'combined_transfer';
    const repayment = event.kind === 'observed_repayment' || event.kind === 'repayment';
    const kind = event.kind === 'combined_transfer' ? 'transfer' : repayment ? 'payment' :
      event.kind === 'financing_fee' ? 'fee' : event.kind;
    const category = event.kind === 'disbursement' ? 'Pencairan utang' : repayment ? 'Cicilan' :
      event.kind === 'adjustment' ? 'Penyesuaian saldo' : transfer ? 'Transfer internal' : 'Tanpa snapshot kategori';
    const flow = classifyFlows(event);
    const amount = event.kind === 'observed_repayment' ? event.observedDebit : event.kind === 'repayment' ?
      String((flow.principalRepayment ?? 0n) + (flow.financingFees ?? 0n)) :
      event.kind === 'adjustment' ? event.delta : event.kind === 'disbursement' ? event.observedNet :
      event.kind === 'transfer' ? event.sent : event.kind === 'combined_transfer' ? event.storedPrincipal : event.amount;
    const accounts = transfer ? [event.account, event.destination] : [event.account];
    return [{ id: event.id, date: event.date, kind, active: true, title: debt?.name ?? category,
      category, categoryId: event.kind, account: accounts.map(account).join(' → '), accounts, amount,
      status: event.kind === 'observed_repayment' && !event.allocation ? 'Pembagian belum diketahui' : '',
      fee: String(flow.transactionFees ?? 0n), reason: undefined, reference: undefined,
      editable: false }];
  });
  return [...ordinary.map(row => ({ ...row, editable: true })), ...other].sort((a, b) => b.date.localeCompare(a.date));
}

export function Feed({ rows, actions, grouped, empty, contributions }: {
  rows: ReturnType<typeof activity>; actions?: (id: string, action: 'correct' | 'cancel') => void;
  grouped?: boolean; empty?: string; contributions?: ReadonlyMap<string, bigint>;
}) {
  if (!rows.length) return <p className="v-empty">{empty ?? 'Tidak ada transaksi yang cocok.'}</p>;
  if (grouped) {
    const groups = new Map<string, typeof rows>();
    for (const row of rows) {
      const entries = groups.get(row.date) ?? [];
      entries.push(row);
      groups.set(row.date, entries);
    }
    return <div className="v-feed-groups">{[...groups].map(([date, entries]) => <section key={date}>
      <h2>{dateText(date, true)}</h2><Feed rows={entries} actions={actions} contributions={contributions} />
    </section>)}</div>;
  }
  return <ul className="v-feed">{rows.map(row => {
    const positive = row.kind === 'income' || row.kind === 'disbursement';
    const transfer = row.kind === 'transfer';
    const adjustment = row.kind === 'adjustment';
    return <li key={row.id} className={row.active ? '' : 'v-muted-row'}>
      <div className={'v-feed-icon ' + (positive ? 'income' : transfer ? 'transfer' : 'expense')}>
        <Icon name={positive ? 'arrow-down-bold-duotone' : transfer ? 'transfer-horizontal-bold-duotone' : 'arrow-up-bold-duotone'} />
      </div>
      <div className="v-feed-text">
        <strong>{row.title}</strong><small>{row.category} · {row.account}</small>
        {row.status && <span className="v-chip">{row.status}</span>}
        {row.reason && <details className="v-audit"><summary>Jejak perubahan</summary>
          <p>{row.reason}{row.reference && ' · ' + row.reference}</p></details>}
        {actions && row.active && row.editable && <div className="v-feed-actions">
          <button type="button" onClick={() => actions(row.id, 'correct')}>Koreksi</button>
          <button type="button" onClick={() => actions(row.id, 'cancel')}>Batalkan</button>
        </div>}
      </div>
      <div className={'v-feed-amount' + (positive ? ' v-positive' : '')}>
        <strong>{positive ? '+' : transfer || adjustment ? '' : '−'}{money(row.amount, adjustment)}</strong>
        <small>{dateText(row.date)}{BigInt(row.fee || '0') > 0n && ' · biaya ' + money(row.fee)}</small>
        {contributions?.has(row.id) && <small className="v-feed-contribution">Di kategori ini {money(String(contributions.get(row.id)))}</small>}
      </div>
    </li>;
  })}</ul>;
}

export function Overview({ state, controller, onEntry, select, blocked, recent, activityRows }: {
  state: Workspace; controller: PreviewController; onEntry: () => void; select: (screen: string) => void; blocked?: boolean;
  recent?: { label: string; open: () => void }; activityRows: ReturnType<typeof activity>;
}) {
  const { cycle, actual, plan, events } = planningFacts(state);
  const ledger = controller.projection;
  const balance = ledger.ok && ledger.value.cashStatus === 'confirmed' ? ledger.value.balances : null;
  const installments = openInstallments(debtPositions(state, events));
  const upcoming = installments.filter(row => !row.debt.hidden).slice(0, 2);
  const hiddenBeforePayday = installments.filter(row => row.debt.hidden && row.due < cycle.end).length;
  const remaining = remainingAllocations({ actual, plan });
  const budget = budgetCoverage(actual);
  const periodDays = daysBetween(cycle.start, cycle.end);
  const passedDays = daysBetween(cycle.start, state.native.today) + 1;
  const daysLeft = daysToPayday(state.native.today, cycle.end);

  return <>
    <ScreenHead title="Ringkasan" subtitle={dateText(state.native.today, true)} actions={
      <div className="v-actions v-overview-entry">
        <Button variant="primary" onClick={onEntry} disabled={blocked}><Icon name="add-circle-bold-duotone" />Catat transaksi</Button>
        {recent && <Button variant="quiet" onClick={recent.open} disabled={blocked}>Catat · {recent.label}</Button>}
      </div>} />
    <div className="v-overview-top">
      <section className="v-hero" aria-label="Saldo kas">
        <div className="v-hero-heading"><Icon name="wallet-broken" /><span>Total kas tercatat</span></div>
        <strong className="v-hero-number" data-testid="v050-cash">{balance ? money(balance.tracked) : 'Belum terkonfirmasi'}</strong>
        <div className="v-hero-breakdown">
          <div><span>Operasional</span><strong>{balance ? money(balance.operational) : '—'}</strong></div>
          <div><span>Tabungan</span><strong>{balance ? money(balance.savings) : '—'}</strong></div>
        </div>
      </section>
      <Panel className="v-cycle">
        <div className="v-cycle-top">
          <span className="v-square"><Icon name="calendar-broken" /></span>
          <div><h2>Siklus gajian</h2><p>{cycleText(cycle)}</p></div>
        </div>
        <div className="v-cycle-progress"><progress max={periodDays} value={passedDays} aria-label="Hari berjalan pada siklus" />
          <small>Hari {passedDays} dari {periodDays} · {daysLeft} hari lagi ke {dateText(cycle.end)}</small></div>
        <Button onClick={() => select('rencana')} variant="quiet">Buka Rencana <span aria-hidden="true">→</span></Button>
      </Panel>
    </div>
    <section className="v-flow-strip" aria-label="Arus kas siklus berjalan">
      <div><span className="v-flow-icon income"><Icon name="arrow-down-bold-duotone" /></span><div><small>Pemasukan</small>
        <strong>{actual ? money(actual.income) : '—'}</strong></div></div>
      <div><span className="v-flow-icon expense"><Icon name="arrow-up-bold-duotone" /></span><div><small>Pengeluaran</small>
        <strong>{actual ? money(actual.expense) : '—'}</strong></div></div>
      <div><span className="v-flow-icon transfer"><Icon name="transfer-horizontal-bold-duotone" /></span><div><small>Tabungan neto</small>
        <strong>{actual ? money(actual.savings, true) : '—'}</strong></div></div>
    </section>
    <div className="v-grid v-overview-bottom">
      <Panel className="v-overview-budget">
        <PanelHead title="Sisa alokasi siklus" action={<Button variant="quiet" onClick={() => select('rencana')}>Buka anggaran</Button>} />
        {remaining ? <ul className="v-breakdown">{remaining.map(row => <li key={row.label}>
          <div><span>{row.label}</span><strong className={row.remaining < 0n ? 'v-shortfall' : undefined}>{money(String(row.remaining))}</strong></div>
          <Progress actual={String(row.used)} target={String(row.target)} title={'Realisasi ' + row.label} />
          <small>{money(String(row.used))} {row.label === 'Tabungan' ? 'disetor neto dari' : 'terpakai dari'} {money(String(row.target))}</small>
        </li>)}</ul> : <p className="v-empty">{plan ? 'Sisa alokasi menunggu cakupan ledger.' : 'Belum ada anggaran untuk siklus ini.'}</p>}
        {remaining && budget && (budget.unmapped > 0n || budget.unknown > 0n) &&
          <p className="v-note v-budget-note"><strong>Anggaran sebagian.</strong> {budget.unmapped > 0n && money(String(budget.unmapped)) + ' belum dipetakan. '}
            {budget.unknown > 0n && money(String(budget.unknown)) + ' menunggu klasifikasi.'}</p>}
      </Panel>
      <Panel className="v-overview-due">
        <PanelHead title="Cicilan terdekat" action={<Button variant="quiet" onClick={() => select('utang')}>Lihat jadwal</Button>} />
        {upcoming.length ? <ul className="v-simple-list">{upcoming.map(row => <li key={row.debt.id + row.due}>
          <div><strong>{row.debt.name}</strong><small>{dateText(row.due, true)}{row.due < state.native.today && ' · lewat jatuh tempo'}</small></div>
          <strong>{row.remaining === null ? 'Belum pasti' : money(String(row.remaining))}</strong>
        </li>)}</ul> : <p className="v-empty">Belum ada jadwal pada daftar utang terlihat.</p>}
        {hiddenBeforePayday > 0 && <p className="v-note">{hiddenBeforePayday} cicilan tersembunyi sebelum gajian.</p>}
        <Button variant="quiet" onClick={() => select('laporan')}>Lihat laporan arus kas <span aria-hidden="true">→</span></Button>
      </Panel>
    </div>
    <Panel><PanelHead title="Transaksi terbaru" action={<Button variant="quiet" onClick={() => select('riwayat')}>Lihat semua</Button>} />
      <Feed rows={activityRows.filter(item => item.active).slice(0, 5)} empty="Belum ada transaksi tercatat." />
    </Panel>
  </>;
}
