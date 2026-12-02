import { useState } from 'react';
import type { ReactNode } from 'react';
import { allocate, basisFor, budgetTotals, budgetNeedsReview, budgetPresets, cyclesThrough } from '../../engineering/m3_1-native/payday-plan';
import type { BudgetPreset, BudgetShares } from '../../engineering/m3_1-native/payday-plan';
import { Button, Dialog, Feedback, Icon, Select } from '../m2/ui';
import { parseIdr } from '../../engineering/m3_1-native/money';
import { CurrencyInput } from '../native-preview/CurrencyInput';
import { allocationLabels as labels, budgetCoverage, remainingAllocations } from './daily-planning';
import { money } from '../native-preview/presentation';
import { planningFacts } from './notebook';
import type { Action, Workspace } from './notebook';
import { salaryOptions, shareOptions } from './connected/presets';
import { cycleText, dateText, Panel, PanelHead, Progress, ScreenHead } from './views';

export type Write = (action: Action) => Promise<boolean>;
type Props = { state: Workspace; write: Write; busy: boolean; fault: string; daily?: ReactNode; calendar?: ReactNode; freeInput?: boolean };
const sourceLabel = { salary: 'Gaji tercatat', estimate: 'Estimasi gaji', missing: 'Basis belum tersedia' };

export function Planning({ state, write, busy, fault, daily, calendar, freeInput = false }: Props) {
  const editable = import.meta.env.DEV && freeInput;
  const [period, setPeriod] = useState('');
  const [editor, setEditor] = useState<'cycle' | 'budget'>();
  const [day, setDay] = useState('25');
  const [estimate, setEstimate] = useState('');
  const [extra, setExtra] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [preset, setPreset] = useState<BudgetPreset | 'manual'>('60/25/15');
  const [shares, setShares] = useState<BudgetShares>(['3600000', '1400000', '900000']);
  const current = planningFacts(state);
  const periods = cyclesThrough(state.native.today, state.payday);
  const { cycle, actual, plan } = period ? planningFacts(state, period) : current;
  const isCurrent = cycle.start === current.cycle.start;
  const proposal = basisFor(current.actual, state.estimate, extra);
  const invalidShares = editable && preset === 'manual' && shares.some(value => !parseIdr(value, 'nonnegative').ok);
  const invalidEstimate = editable && estimate !== '' && !parseIdr(estimate, 'positive').ok;
  const draftTotals = proposal.total && !invalidShares ? budgetTotals(proposal.total,
    preset === 'manual' ? shares : allocate(proposal.total, preset)) : undefined;
  const savedTotals = plan?.basis.total ? budgetTotals(plan.basis.total, plan.shares) : undefined;
  const needsReview = isCurrent && plan && budgetNeedsReview(plan, basisFor(actual, state.estimate, plan.includeExtra));
  const rule = state.payday.filter(item => item.from <= state.native.today).at(-1);
  const future = state.payday.find(item => item.from > state.native.today);
  const remaining = remainingAllocations({ actual, plan });
  const coverage = budgetCoverage(actual);
  const actualShares = actual ? [(BigInt(actual.needs) + BigInt(actual.installments)).toString(), actual.wants, actual.savings] : null;
  async function save(action: Action) { if (await write(action)) setEditor(undefined); }

  return <>
    <ScreenHead title="Rencana" subtitle={daily ? 'Lihat proyeksi harian dan kelola anggaran siklus.' : 'Kelola alokasi untuk satu siklus gajian.'} actions={
      <div className="v-actions">{calendar}<Button disabled={busy} onClick={() => {
        setDay(String(future?.day ?? rule?.day ?? 25));
        setEstimate(state.estimate ?? '');
        setEditor('cycle');
      }}>Atur siklus</Button></div>} />
    {daily}
    <Panel className="v-period">
      <div><span className="v-kicker">SIKLUS GAJIAN</span><h2>{cycleText(cycle)}</h2>
        <p>{future ? 'Hari ' + future.day + ' berlaku mulai ' + dateText(future.from, true) :
          'Hari ' + rule?.day + ' · tanggal menyesuaikan akhir bulan'}</p></div>
      <Select label="Periode" value={period} onChange={event => setPeriod(event.target.value)}>
        <option value="">Siklus berjalan</option>
        {periods.slice(1).map(item => <option key={item.start} value={item.start}>{cycleText(item)}</option>)}
      </Select>
    </Panel>
    <Panel>
      <PanelHead title="Anggaran siklus" action={isCurrent && <Button variant="primary" disabled={busy} onClick={() => {
        setExtra(plan?.includeExtra ?? false); setPreset(plan?.preset ?? '60/25/15');
        if (plan) setShares(plan.shares);
        else if (editable) setShares(['0', '0', '0']);
        setAcknowledged(false);
        setEditor('budget');
      }}>{plan ? 'Ubah rencana' : 'Susun rencana'}</Button>} />
      {plan ? <p className="v-note">{sourceLabel[plan.basis.origin]} · {money(plan.basis.total ?? '0')} · {plan.preset === 'manual' ? 'Manual' : plan.preset}
        {plan.includeExtra ? ' · termasuk tambahan' : ''}</p> : <p className="v-note">Belum ada rencana tersimpan untuk siklus ini.</p>}
      {savedTotals && <PlanTotals totals={savedTotals} />}
      {needsReview && <Feedback tone="validation">Basis berubah. Tinjau dan konfirmasi ulang agar alokasi ikut berubah.</Feedback>}
      {coverage && (coverage.unknown > 0n || coverage.unmapped > 0n) &&
        <Feedback tone="pending">Realisasi anggaran sebagian. {coverage.unmapped > 0n && money(String(coverage.unmapped)) + ' belum dipetakan. '}
          {coverage.unknown > 0n && money(String(coverage.unknown)) + ' masih menunggu klasifikasi.'}</Feedback>}
      {!actual && <Feedback tone="pending">Realisasi belum tersedia karena cakupan ledger belum lengkap.</Feedback>}
      <div className="v-budget-grid">
        {labels.map((label, index) => <article className="v-budget-tile" key={label}>
          <h3>{label}</h3>
          <strong className={remaining && remaining[index].remaining < 0n ? 'v-shortfall' : undefined}>
            {remaining ? money(String(remaining[index].remaining)) : actualShares ? money(actualShares[index], index === 2) : '—'}
          </strong>
          <p>{remaining ? (index === 2 ? 'Sisa target · ' : 'Sisa alokasi · ') + money(String(remaining[index].used)) +
            (index === 2 ? ' disetor neto dari ' : ' terpakai dari ') + money(String(remaining[index].target)) :
            plan ? 'Target ' + money(plan.shares[index]) : 'Realisasi tercatat'}</p>
          {plan && actualShares && <Progress actual={actualShares[index]} target={plan.shares[index]} title={'Realisasi ' + label} />}
          {index === 0 && actual && <small>Termasuk cicilan {money(actual.installments)}</small>}
        </article>)}
      </div>
    </Panel>
    <Panel>
      <PanelHead title="Rincian arus kas" />
      <dl className="v-facts">
        <div><dt>Gaji tercatat</dt><dd>{actual ? money(actual.salary) : '—'}</dd></div>
        <div><dt>Pemasukan tambahan</dt><dd>{actual ? money(actual.extra) : '—'}</dd></div>
        <div><dt>Belum dipetakan ke anggaran</dt><dd>{actual ? money(actual.unmapped) : '—'}</dd></div>
        <div><dt>Arus keluar belum terklasifikasi</dt><dd>{actual ? money(actual.unknown) : '—'}</dd></div>
        <div><dt>Pokok dibayar</dt><dd>{actual ? money(actual.principal) : '—'}</dd></div>
        <div><dt>Pencairan pinjaman</dt><dd>{actual ? money(actual.financing) : '—'}</dd></div>
        <div><dt>Penyesuaian saldo</dt><dd>{actual ? money(actual.adjustment, true) : '—'}</dd></div>
      </dl>
    </Panel>
    {editor === 'cycle' && <Dialog drawer title="Atur siklus gajian" onClose={() => setEditor(undefined)} busy={busy}>
      <form className="entry-form" onSubmit={event => { event.preventDefault(); if (invalidEstimate) return; void save({ kind: 'cycle', day: Number(day), estimate: estimate || null }); }}>
        <Select label="Hari gajian" value={day} onChange={event => setDay(event.target.value)}>
          {Array.from({ length: 31 }, (_, i) => <option key={i}>{i + 1}</option>)}
        </Select>
        {editable ? <CurrencyInput label="Estimasi gaji (Rp, opsional)" value={estimate} onValueChange={setEstimate}
          error={invalidEstimate ? 'Masukkan rupiah bulat lebih dari Rp0 atau kosongkan.' : undefined} />
          : <Select label="Estimasi gaji contoh" value={estimate} onChange={event => setEstimate(event.target.value)}>
            <option value="">Tanpa estimasi</option>{salaryOptions.map(value => <option key={value} value={value}>{money(value)}</option>)}
          </Select>}
        <p className="v-note">Jika tanggal jatuh setelah akhir bulan, siklus dimulai pada hari terakhir bulan itu. Perubahan berlaku setelah siklus berjalan berakhir.</p>
        {fault && <Feedback tone="error">{fault}</Feedback>}
        <Button variant="primary" type="submit" disabled={busy || invalidEstimate}>Simpan pengaturan</Button>
      </form>
    </Dialog>}
    {editor === 'budget' && <Dialog drawer title="Rencana anggaran" onClose={() => setEditor(undefined)} busy={busy}>
      <form className="entry-form" onSubmit={event => { event.preventDefault(); if (invalidShares || draftTotals?.deficit && !acknowledged) return;
        void save({ kind: 'budget', preset, includeExtra: extra, ...(preset === 'manual' ? { shares } : {}),
          ...(draftTotals?.deficit && acknowledged ? { overageAcknowledged: true } : {}) }); }}>
        <div className="v-inline"><Icon name="info-circle-bold-duotone" />
          <div><strong>{proposal.total ? money(proposal.total) : 'Belum tersedia'}</strong><small>{sourceLabel[proposal.origin]}</small></div>
        </div>
        <label className="v-check"><input type="checkbox" checked={extra} onChange={event => { setExtra(event.target.checked); setAcknowledged(false); }} /> Sertakan pemasukan tambahan</label>
        <Select label="Pembagian" value={preset} onChange={event => { setPreset(event.target.value as typeof preset); setAcknowledged(false); }}>
          {Object.keys(budgetPresets).map(value => <option key={value}>{value}</option>)}<option value="manual">{editable ? 'Manual' : 'Manual (contoh)'}</option>
        </Select>
        {preset === 'manual' && labels.map((label, index) => {
          function change(value: string) {
            const next: [string, string, string] = [...shares];
            next[index] = value;
            setShares(next);
            setAcknowledged(false);
          }
          return editable ? <CurrencyInput key={label} label={label + ' (Rp)'} value={shares[index]} onValueChange={change}
            error={!parseIdr(shares[index], 'nonnegative').ok ? 'Masukkan rupiah bulat minimal Rp0.' : undefined} />
            : <Select key={label} label={'Pilihan ' + label} value={shares[index]} onChange={event => change(event.target.value)}>
              {[...new Set([shares[index], ...shareOptions])].map(value => <option key={value} value={value}>{money(value)}</option>)}
            </Select>;
        })}
        {draftTotals && <PlanTotals totals={draftTotals} />}
        {draftTotals?.deficit && <>
          <Feedback tone="validation">Alokasi melebihi basis. Konfirmasi ini berlaku untuk rencana contoh dan tidak mengubah kas.</Feedback>
          <label className="v-check"><input type="checkbox" checked={acknowledged}
            onChange={event => setAcknowledged(event.target.checked)} /> Saya memahami defisit rencana ini</label>
        </>}
        {fault && <Feedback tone="error">{fault}</Feedback>}
        <Button variant="primary" type="submit" disabled={busy || invalidShares || !proposal.total || Boolean(draftTotals?.deficit && !acknowledged)}>Konfirmasi rencana</Button>
      </form>
    </Dialog>}
  </>;
}

function PlanTotals({ totals }: { totals: ReturnType<typeof budgetTotals> }) {
  return <dl className="v-facts" aria-live="polite">
    <div><dt>Total dialokasikan</dt><dd>{money(totals.allocated)}</dd></div>
    <div><dt>{totals.deficit ? 'Defisit rencana' : 'Sisa basis'}</dt><dd>{money(totals.deficit ?? totals.remaining!)}</dd></div>
  </dl>;
}
