import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { CurrencyInput } from './CurrencyInput';
import { Button, Dialog, Feedback, Input, Select } from '../m2/ui';
import type { Account } from '../../engineering/m3_1-native/account-registry';
import type { BalancePreview, OperationAuditEntry } from '../../engineering/m3_1-native/adjustment-engine';
import type { LedgerIssue } from '../../engineering/m3_1-native/ledger-projection';
import { MAX_NOTE_LENGTH } from './controller';
import { defaultCategory } from './categories';
import type { PreviewIssue, PreviewController, ReviewedAdjustment, TransactionCommand, TransactionDraft, TransactionKind } from './controller';
import { issueMessage, money, transactionTypes } from './presentation';

type FormProps = { controller: PreviewController; onClose: () => void; notice?: ReactNode };
type EntryProps = FormProps & {
  command: TransactionCommand;
  onSaved: () => void;
};

export function TransactionForm({ controller, command, onClose, onSaved, notice }: EntryProps) {
  const [draft, setDraft] = useState(command.draft);
  const [error, setError] = useState<PreviewIssue>();
  const saving = useRef(false);
  const { today, baseline, categories } = controller.snapshot;
  const accounts = controller.transactionAccounts(draft.date);
  const accountValue = (id: string) => accounts.some(row => row.account.id === id) ? id : '';
  const options = accounts.map(({ account, status }) => <option key={account.id} value={account.id}>
    {account.label}{status === 'hidden' ? ' (disembunyikan)' : ''}
  </option>);
  const transfer = draft.kind === 'transfer';
  const fieldError = (...fields: string[]) => error && fields.includes(error.field) ? issueMessage(error) : undefined;

  function change<K extends keyof TransactionDraft>(field: K, value: TransactionDraft[K]) {
    const next = { ...draft, [field]: value };
    if (field === 'kind' && next.kind !== draft.kind) next.categoryId = defaultCategory(next.kind);
    setDraft(next);
    controller.updateTransactionDraft(next);
    setError(undefined);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    const result = controller.post({ ...command, draft });
    if (result.ok) onSaved();
    else {
      setError(result.error);
      saving.current = false;
    }
  }

  return <Dialog title="Catat transaksi" drawer onClose={onClose} initialFocus="[name=amount]">
    {notice}
    <p className="muted">Gunakan nominal contoh dalam rupiah bulat.</p>
    <form className="entry-form" noValidate onSubmit={submit}>
      <fieldset>
        <legend>Jenis transaksi</legend>
        <div className="segments">
          {(Object.keys(transactionTypes) as TransactionKind[]).map(kind => <label className="segment" key={kind}>
            <input type="radio" name="kind" checked={draft.kind === kind} onChange={() => change('kind', kind)} />
            {transactionTypes[kind]}
          </label>)}
        </div>
      </fieldset>
      <div className="entry-amount">
        <CurrencyInput label="Nominal (Rp)" name="amount" value={draft.amount} error={fieldError('amount', 'sent')}
          onValueChange={value => change('amount', value)} />
      </div>
      <div className="form-grid">
        <Select label={transfer ? 'Rekening asal' : 'Rekening'} value={accountValue(draft.account)} error={fieldError('account')}
          onChange={event => change('account', event.target.value)}>
          <option value="">Pilih rekening</option>
          {options}
        </Select>
        {transfer && <Select label="Rekening tujuan" value={accountValue(draft.destination)} error={fieldError('destination')}
          onChange={event => change('destination', event.target.value)}>
          <option value="">Pilih rekening</option>
          {options}
        </Select>}
        <Input label="Tanggal transaksi" type="date" min={baseline.date} max={today} value={draft.date}
          error={fieldError('date', 'baseline', 'today')} onChange={event => change('date', event.target.value)} />
        {draft.kind !== 'income' && <CurrencyInput label="Biaya aktual (opsional)" value={draft.fee} error={fieldError('fee')}
          onValueChange={value => change('fee', value)} />}
      </div>
      <div className="form-grid">
        <Select label="Kategori transaksi" value={draft.categoryId} disabled={transfer} error={fieldError('categoryId')}
          onChange={event => change('categoryId', event.target.value)}>
          <option value="">Pilih kategori</option>
          {categories.filter(category => category.kind === draft.kind && (!category.archived || category.id === draft.categoryId))
            .map(category => <option key={category.id} value={category.id} disabled={category.archived}>
              {category.name}{category.archived ? ' (diarsipkan)' : ''}
            </option>)}
        </Select>
        <Input label="Catatan transaksi (opsional)" maxLength={MAX_NOTE_LENGTH} autoComplete="off"
          value={draft.note} error={fieldError('note')} onChange={event => change('note', event.target.value)} />
      </div>
      {transfer && <p className="muted">Rekening tujuan menerima nominal penuh. Biaya tambahan dibebankan ke rekening asal.</p>}
      {error && <Feedback tone="validation">{issueMessage(error)}</Feedback>}
      <div className="modal-actions">
        <Button onClick={onClose}>Tutup dan simpan draf</Button>
        <Button type="submit" variant="primary">Simpan transaksi</Button>
      </div>
    </form>
  </Dialog>;
}

export function AdjustmentForm({ account, controller, onClose, onSaved, notice }: FormProps & {
  account: Account;
  onSaved: (receipt: OperationAuditEntry) => void;
}) {
  const { baseline, today } = controller.snapshot;
  const [context] = useState<'opening' | 'running'>(baseline.status === 'confirmed' && !baseline.firstCommittedHistory && account.openedOn <= baseline.date ? 'opening' : 'running');
  const [date, setDate] = useState(context === 'opening' ? baseline.date : today);
  const [observed, setObserved] = useState('');
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<BalancePreview>();
  const [review, setReview] = useState<ReviewedAdjustment>();
  const [error, setError] = useState<LedgerIssue>();
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const saving = useRef(false);

  useEffect(() => {
    if (preview && 'confirmation' in preview) reviewTitle.current?.focus();
  }, [preview]);

  function invalidateReview() {
    setPreview(undefined);
    setReview(undefined);
    setError(undefined);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason.trim()) {
      setError({ code: 'missing', field: 'reason' });
      return;
    }
    const result = controller.previewAdjustment({ context, accountId: account.id, effectiveOn: date, observed });
    setPreview(result);
    if ('confirmation' in result) {
      setError(undefined);
      if (result.status !== 'already_matches') {
        setReview(controller.adjustmentCommand(result.expectedVersion, result.confirmation, reason));
      }
    } else {
      setReview(undefined);
      setError(result.issues[0]);
    }
  }

  function save() {
    if (!review || saving.current) return;
    saving.current = true;
    const result = controller.adjust(review);
    if (result.ok && result.value.status !== 'already_matches') onSaved(result.value.receipt);
    else {
      if (!result.ok) setError(result.error);
      setReview(undefined);
      setPreview(undefined);
      saving.current = false;
    }
  }

  return <Dialog title="Sesuaikan saldo" drawer onClose={onClose} initialFocus="[name=observed]">
    {notice}
    <p className="muted">{account.label} · {context === 'opening' ? 'Perubahan saldo awal' : 'Penyesuaian saldo berjalan'}</p>
    <form className="entry-form" noValidate onSubmit={submit}>
      <div className="form-grid">
        <CurrencyInput signed label="Saldo teramati (Rp)" name="observed" value={observed}
          onValueChange={value => { setObserved(value); invalidateReview(); }}
          error={error?.field === 'observed' ? issueMessage(error) : undefined} />
        <Input label="Tanggal saldo" type="date" readOnly={context === 'opening'} min={account.openedOn} max={today} value={date}
          onChange={event => { setDate(event.target.value); invalidateReview(); }} />
      </div>
      <Input label="Alasan penyesuaian" maxLength={120} value={reason}
        onChange={event => { setReason(event.target.value); invalidateReview(); }}
        error={error?.field === 'reason' ? issueMessage(error) : undefined} />
      <p className="muted">Jika penyebabnya diketahui, catat kejadian yang sebenarnya melalui Catat.</p>
      {error && <Feedback tone="validation">{issueMessage(error)}</Feedback>}
      {preview && 'confirmation' in preview && preview.totals && <section className="review-box" aria-labelledby="review-title">
        <h3 ref={reviewTitle} id="review-title" tabIndex={-1}>Periksa perubahan</h3>
        <dl className="receipt-lines">
          <div><dt>Saldo tercatat</dt><dd>{money(preview.confirmation.recorded)}</dd></div>
          <div><dt>Saldo teramati</dt><dd>{money(preview.confirmation.observed)}</dd></div>
          <div><dt>Selisih</dt><dd>{money(preview.confirmation.delta, true)}</dd></div>
          {preview.totals.opening && <div><dt>Total saldo awal</dt><dd>{money(preview.totals.opening.before.tracked)} → {money(preview.totals.opening.after.tracked)}</dd></div>}
          <div><dt>Total kas akhir hari · {date}</dt><dd>{money(preview.totals.effective.before.tracked)} → {money(preview.totals.effective.after.tracked)}</dd></div>
          {preview.warnings.includes('backdated') && <div><dt>Total kas terkini</dt><dd>{money(preview.totals.latest.before.tracked)} → {money(preview.totals.latest.after.tracked)}</dd></div>}
        </dl>
        {preview.status === 'already_matches' && <Feedback tone="recovery">Saldo sudah cocok.</Feedback>}
      </section>}
      <div className="modal-actions">
        <Button onClick={onClose}>Batal</Button>
        {review
          ? <Button variant="primary" onClick={save}>Simpan perubahan</Button>
          : <Button type="submit" variant="primary">Tinjau perubahan</Button>}
      </div>
    </form>
  </Dialog>;
}
