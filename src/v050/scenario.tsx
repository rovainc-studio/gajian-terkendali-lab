import { useMemo, useState } from 'react';
import { parseIdr } from '../../engineering/m3_1-native/money';
import { Feedback, Icon, Select } from '../m2/ui';
import { CurrencyInput } from '../native-preview/CurrencyInput';
import { money } from '../native-preview/presentation';
import { dailyFacts, immediatePurchase, scenario } from './daily-planning';
import type { Workspace } from './notebook';
import { dateText, Panel, PanelHead } from './views';

const dailyOptions = ['0', '25000', '50000', '100000', '300000'];
const format = (amount: bigint) => money(String(amount));
const negative = (amount: bigint) => amount < 0n ? 'v-shortfall' : undefined;

export function LocalScenario({ state }: { state: Workspace }) {
  const [daily, setDaily] = useState('50000');
  const [save, setSave] = useState(false);
  const [cost, setCost] = useState('');
  const facts = useMemo(() => dailyFacts(state), [state]);
  const { cycle, days, operational, obligations, savingsReserve, missingPrincipalSchedule, stalePlan } = facts;
  const reserve = save ? savingsReserve : 0n;
  const spending = daily ? BigInt(daily) : null;
  const costs = obligations.map(row => row.remaining);
  const unknownObligations = missingPrincipalSchedule || costs.includes(null);
  const due = unknownObligations ? null : costs.reduce<bigint>((sum, value) => sum + (value ?? 0n), 0n);
  const result = scenario({ ...facts, covered: facts.covered && !missingPrincipalSchedule, obligations: costs, reserve, daily: spending });
  const purchase = immediatePurchase(result, cost);
  const invalidCost = !!cost && !parseIdr(cost, 'positive').ok;
  const reasons = [
    !facts.covered || operational === null ? 'Saldo atau cakupan siklus belum terkonfirmasi.' : '',
    !facts.outflowsKnown && operational !== null ? 'Ada transfer yang masih perlu ditinjau.' : '',
    unknownObligations ? 'Sisa kewajiban sebelum gajian belum dapat dipastikan.' : '',
    reserve === null ? stalePlan ? 'Konfirmasi ulang basis anggaran untuk memakai cadangan tabungan.' : 'Target tabungan terkonfirmasi belum tersedia.' : '',
    spending === null ? 'Pilih asumsi belanja per hari.' : '',
  ].filter(Boolean);

  return <Panel className="v-scenario">
    <PanelHead title="Simulasi hingga gajian" />
    <p className="v-note">Data contoh · {days} hari dari {dateText(state.native.today)} sampai sehari sebelum {dateText(cycle.end)}.</p>
    <div className="v-scenario-layout">
      <section aria-labelledby="v-scenario-forecast" className="v-scenario-column">
        <h3 id="v-scenario-forecast">Proyeksi saldo operasional</h3>
        <Select label="Asumsi belanja lain per hari" value={daily} onChange={event => setDaily(event.target.value)}>
          <option value="">Belum ditentukan</option>
          {dailyOptions.map(value => <option key={value} value={value}>{money(value)}</option>)}
        </Select>
        <label className="v-check"><input type="checkbox" checked={save} onChange={event => setSave(event.target.checked)} />Sisihkan sisa target tabungan</label>
        <dl className="v-facts">
          <div><dt>Saldo operasional aktual</dt><dd>{operational === null ? 'Belum terkonfirmasi' : money(operational)}</dd></div>
          <div><dt>Sisa cicilan sebelum gajian</dt><dd>{due === null ? 'Belum pasti' : format(due)}</dd></div>
          <div><dt>Cadangan tabungan pilihan</dt><dd>{reserve === null ? 'Belum diketahui' : format(reserve)}</dd></div>
          {spending !== null && <div><dt>Belanja lain hingga gajian</dt><dd>{format(spending * BigInt(days))}</dd></div>}
        </dl>
        {result ? <div className="v-forecast-result" aria-live="polite">
          <span>Proyeksi sebelum gajian</span>
          <strong data-testid="forecast-before-payday" className={negative(result.forecast)}>{format(result.forecast)}</strong>
          {result.forecast < 0n && <small>Defisit {format(-result.forecast)} dalam skenario ini.</small>}
          <small>Setelah cicilan dan cadangan: {format(result.free)} · {format(result.dailyLimit)}/hari sebelum belanja lain.</small>
        </div> : <Feedback tone="pending">Hasil ditahan. {reasons.join(' ')}</Feedback>}
      </section>
      <section aria-labelledby="v-scenario-purchase" className="v-scenario-column v-purchase">
        <h3 id="v-scenario-purchase"><Icon name="wallet-broken" /> Simulasi kemampuan beli</h3>
        <p className="v-note">Bandingkan saldo proyeksi jika satu pembelian contoh dibayar tunai hari ini.</p>
        <CurrencyInput label="Harga termasuk seluruh biaya (Rp)" value={cost} onValueChange={setCost}
          error={invalidCost ? 'Gunakan nominal contoh dalam rupiah bulat positif.' : undefined} />
        <div className="v-purchase-result" aria-live="polite">
          {purchase ? <>
            <dl className="v-facts">
              <div><dt>Tanpa pembelian</dt><dd>{format(purchase.before)}</dd></div>
              <div><dt>Setelah pembelian</dt><dd className={negative(purchase.after)} data-testid="purchase-after">{format(purchase.after)}</dd></div>
            </dl>
            {purchase.shortfall > 0n ? <Feedback tone="pending">Defisit setelah pembelian {format(purchase.shortfall)}.</Feedback> :
              <p className="v-note">{purchase.after === 0n ? 'Dana tersisa tepat Rp0 dalam skenario ini.' : 'Saldo proyeksi masih positif dalam skenario ini.'}</p>}
          </> : <p className="v-note">{!result ? 'Perbandingan menunggu proyeksi yang lengkap.' : 'Isi harga contoh untuk membandingkan dua saldo proyeksi.'}</p>}
        </div>
        <p className="v-note">Hasil hipotetis. Simulasi ini berjalan dalam memori tab.</p>
      </section>
    </div>
    <details className="v-guide">
      <summary>Jadwal yang diperhitungkan</summary>
      {obligations.length ? <ul className="v-simple-list">{obligations.map(row => <li key={row.debt.id + row.due}>
        <div><strong>{row.debt.hidden ? 'Cicilan tersembunyi' : row.debt.name}</strong>
          <small>{dateText(row.due, true)}{row.due < state.native.today && ' · Tunggakan'}</small></div>
        <strong>{row.remaining === null ? 'Belum pasti' : format(row.remaining)}</strong>
      </li>)}</ul> : <p>Tidak ada cicilan terbuka yang tercatat sebelum gajian.</p>}
      {missingPrincipalSchedule && <p>Jadwal berakhir sebelum gajian dan belum menjelaskan seluruh sisa pokok.</p>}
    </details>
    <details className="v-guide">
      <summary>Asumsi perhitungan</summary>
      <p>Periode memakai hari kalender Asia/Jakarta dari hari ini sampai sehari sebelum gajian. Belanja harian mencakup kebutuhan dan keinginan di luar cicilan dan cadangan tabungan. Pengeluaran dan setoran yang sudah tercatat sudah tercermin di saldo aktual. Saldo tabungan dan estimasi pemasukan mendatang dikecualikan. Pembagian harian dibulatkan ke bawah, termasuk saat defisit.</p>
    </details>
  </Panel>;
}
