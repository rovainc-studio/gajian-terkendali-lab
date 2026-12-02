import { useMemo, useState } from 'react';
import { Feedback, Select } from '../m2/ui';
import { money } from '../native-preview/presentation';
import { daysToPayday, openInstallments, remainingAllocations, scenario } from './daily-planning';
import { controllerFor, effective, planningFacts } from './notebook';
import type { Workspace } from './notebook';
import { dateText, Panel, PanelHead } from './views';

export function LocalScenario({ state }: { state: Workspace }) {
  const [daily, setDaily] = useState('50000');
  const [save, setSave] = useState(false);
  const { cycle, actual, plan } = useMemo(() => planningFacts(state), [state]);
  const balances = useMemo(() => controllerFor(state.native).projection, [state.native]);
  const operational = balances.ok && balances.value.cashStatus === 'confirmed' ? balances.value.balances.operational : null;
  const days = daysToPayday(state.native.today, cycle.end);
  const obligations = useMemo(() => openInstallments(state, effective(state.native)).filter(row => row.due < cycle.end), [state, cycle.end]);
  const remainingSavings = remainingAllocations({ actual, plan })?.[2].remaining;
  const reserve = !save ? 0n : remainingSavings === undefined ? null : remainingSavings > 0n ? remainingSavings : 0n;
  const result = scenario({ days, operational, covered: Boolean(actual),
    outflowsKnown: balances.ok && balances.value.classificationStatus === 'confirmed',
    obligations: obligations.map(row => row.remaining), reserve, daily: daily ? BigInt(daily) : null });
  return <Panel className="v-scenario">
    <PanelHead title="Simulasi hingga gajian" />
    <p className="v-note">Eksperimen lokal dengan data contoh. Perkiraan untuk {days} hari hingga {dateText(cycle.end, true)}.</p>
    <div className="v-scenario-controls">
      <Select label="Asumsi belanja lain per hari" value={daily} onChange={event => setDaily(event.target.value)}>
        <option value="">Belum ditentukan</option>
        {['0', '25000', '50000', '100000', '300000'].map(value => <option key={value} value={value}>{money(value)}</option>)}
      </Select>
      <label className="v-check"><input type="checkbox" checked={save} onChange={event => setSave(event.target.checked)} />Sisihkan sisa target tabungan</label>
    </div>
    <dl className="v-facts">
      <div><dt>Saldo operasional aktual</dt><dd>{operational === null ? 'Belum terkonfirmasi' : money(operational)}</dd></div>
      <div><dt>Sisa cicilan tercatat sebelum gajian</dt><dd>{result ? money(String(result.due)) : 'Belum terhitung'}</dd></div>
      <div><dt>Cadangan tabungan dalam skenario</dt><dd>{reserve === null ? 'Belum diketahui' : money(String(reserve))}</dd></div>
    </dl>
    {result ? <div className="v-report-balance">
      <div><span>Ruang dana setelah cadangan</span><strong>{money(String(result.free))}</strong></div>
      <div><span>Ruang dana per hari</span><strong>{money(String(result.dailyLimit))}</strong></div>
      <div><span>Sisa setelah asumsi belanja</span><strong>{money(String(result.forecast))}</strong></div>
    </div> : <Feedback tone="pending">Hasil ditahan sampai asumsi diisi serta cakupan dan sisa kewajiban dapat dikonfirmasi.</Feedback>}
    <details className="v-guide">
      <summary>Asumsi perhitungan</summary>
      <p>Simulasi mengurangi saldo operasional dengan sisa jadwal cicilan sebelum hari gajian, termasuk tunggakan, lalu cadangan tabungan pilihan. Belanja lain mencakup kebutuhan dan keinginan di luar cicilan dan cadangan tabungan. Cicilan tersembunyi tetap termasuk. Pengeluaran dan setoran yang sudah tercatat sudah tercermin di saldo. Simulasi memakai hari kalender Asia/Jakarta dari hari ini sampai sehari sebelum gajian dan membulatkan batas harian ke bawah. Proyeksi memakai Rp0 pemasukan mendatang dan mengecualikan saldo tabungan.</p>
    </details>
  </Panel>;
}
