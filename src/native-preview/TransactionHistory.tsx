import { useState } from 'react';
import { Button, Card, Empty, Icon, Input, Select } from '../m2/ui';
import type { Account } from '../../engineering/m3_1-native/account-registry';
import { parseBusinessDate } from '../../engineering/m3_1-native/business-date';
import { CategoryBadge } from './CategoryForm';
import { budgetGroups, canArchive } from './categories';
import type { Category } from './categories';
import type { PreviewController, TransactionRecord } from './controller';
import { money, transactionTypes } from './presentation';

function accountName(accounts: readonly Account[], id: string) {
  return accounts.find(account => account.id === id)?.label ?? 'Rekening tidak tersedia';
}

type OnRevision = (id: string, action: 'correct' | 'cancel') => void;

export function TransactionList({ rows, accounts, categories, onRevision }: {
  rows: readonly TransactionRecord[];
  accounts: readonly Account[];
  categories: readonly Category[];
  onRevision?: OnRevision;
}) {
  const archived = new Set(categories.filter(category => category.archived).map(category => category.id));
  return <ul className="transaction-list native-activity">{rows.map(({ event, details, changedBy, replacementOf }) => {
    const { category, feeCategory, note } = details;
    const fee = event.kind !== 'income' && event.fee && event.fee !== '0' ? event.fee : undefined;
    const amount = event.kind === 'transfer' ? event.sent : event.amount;
    return <li key={event.id}>
      <div>
        <div className="transaction-badges">
          <span className={'type-chip ' + event.kind}>{transactionTypes[event.kind]}</span>
          <CategoryBadge category={category} />
          {changedBy && <small className="muted">{changedBy.references.resultingRecordId ? 'Diganti' : 'Dibatalkan'}</small>}
          {replacementOf && <small className="muted">Pengganti</small>}
          {archived.has(category.id) && <small className="muted">Diarsipkan</small>}
        </div>
        <div className="activity-account">
          {accountName(accounts, event.account)}{event.kind === 'transfer' && <> → {accountName(accounts, event.destination)}</>}
        </div>
        {note && <p className="muted transaction-note">{note}</p>}
        {onRevision && <>
          <small>ID {event.id}</small>
          {(changedBy || replacementOf) && <details>
            <summary>Jejak perubahan</summary>
            {replacementOf && <p className="transaction-note">Mengganti {replacementOf.references.previousRecordId} · Asal {replacementOf.references.originalRecordId} · {replacementOf.reason} · <time dateTime={replacementOf.recordedAt}>{replacementOf.recordedAt}</time> · Operasi {replacementOf.operationId}</p>}
            {changedBy && <p className="transaction-note">{changedBy.references.resultingRecordId
              ? 'Diganti oleh ' + changedBy.references.resultingRecordId : 'Dibatalkan'} · {changedBy.reason} · <time dateTime={changedBy.recordedAt}>{changedBy.recordedAt}</time> · Operasi {changedBy.operationId}</p>}
          </details>}
          {event.status === 'posted' && <div className="transaction-badges">
            <Button variant="quiet" onClick={() => onRevision(event.id, 'correct')}>Koreksi</Button>
            <Button variant="quiet" onClick={() => onRevision(event.id, 'cancel')}>Batalkan</Button>
          </div>}
        </>}
      </div>
      <div className="numeric">
        <strong>{event.kind === 'income' ? '+' : event.kind === 'expense' ? '−' : ''}{money(amount)}</strong>
        <small><time dateTime={event.date}>{event.date}</time></small>
        {fee && <small>{feeCategory?.name ?? 'Biaya Admin'} {money(fee)}</small>}
      </div>
    </li>;
  })}</ul>;
}

const initialFilters = { query: '', kind: '', account: '', category: '', from: '', to: '', status: '' };

export function TransactionHistory({ controller, onCategory, onRevision }: {
  controller: PreviewController;
  onCategory: (category?: Category) => void;
  onRevision: OnRevision;
}) {
  const [filters, setFilters] = useState(initialFilters);
  const { accounts, categories } = controller.snapshot;
  const query = filters.query.trim().normalize('NFC').toLocaleLowerCase('id-ID');
  const invalidRange = (filters.from !== '' && !parseBusinessDate(filters.from).ok)
    || (filters.to !== '' && !parseBusinessDate(filters.to).ok)
    || (filters.from !== '' && filters.to !== '' && filters.from > filters.to);
  const rows = invalidRange ? [] : controller.transactions.filter(({ event, details, changedBy, replacementOf }) => {
    const destination = event.kind === 'transfer' ? event.destination : undefined;
    return (!filters.kind || event.kind === filters.kind)
      && (!filters.status || filters.status === (changedBy?.references.resultingRecordId ? 'replaced' : event.status))
      && (!filters.account || event.account === filters.account || destination === filters.account)
      && (!filters.category || details.category.id === filters.category || details.feeCategory?.id === filters.category)
      && (!filters.from || event.date >= filters.from) && (!filters.to || event.date <= filters.to)
      && (!query || [event.id, changedBy?.reason ?? '', replacementOf?.reason ?? '', details.note, details.category.name, details.feeCategory?.name ?? '', transactionTypes[event.kind],
        accountName(accounts, event.account), destination ? accountName(accounts, destination) : '']
        .some(text => text.normalize('NFC').toLocaleLowerCase('id-ID').includes(query)));
  });

  function change(field: keyof typeof initialFilters, value: string) {
    setFilters({ ...filters, [field]: value });
  }

  return <div className="native-stack">
    <Card className="native-panel">
      <div className="section-head">
        <h2>Filter transaksi</h2>
        <Button variant="quiet" onClick={() => setFilters(initialFilters)}>Reset filter</Button>
      </div>
      <Input type="search" label="Cari transaksi" autoComplete="off" placeholder="Catatan, rekening, atau kategori"
        value={filters.query} onChange={event => change('query', event.target.value)} />
      <div className="form-grid history-filters">
        <Select label="Jenis transaksi" value={filters.kind} onChange={event => change('kind', event.target.value)}>
          <option value="">Semua jenis</option>
          {Object.entries(transactionTypes).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        </Select>
        <Select label="Rekening" value={filters.account} onChange={event => change('account', event.target.value)}>
          <option value="">Semua rekening</option>
          {accounts.map(account => <option key={account.id} value={account.id}>{account.label}</option>)}
        </Select>
        <Select label="Kategori" value={filters.category} onChange={event => change('category', event.target.value)}>
          <option value="">Semua kategori</option>
          {categories.map(category => <option key={category.id} value={category.id}>
            {category.name} · {transactionTypes[category.kind]}{category.archived ? ' (diarsipkan)' : ''}
          </option>)}
        </Select>
        <Select label="Status transaksi" value={filters.status} onChange={event => change('status', event.target.value)}>
          <option value="">Semua status</option>
          <option value="posted">Tercatat</option>
          <option value="replaced">Diganti</option>
          <option value="cancelled">Dibatalkan</option>
        </Select>
        <Input type="date" label="Dari tanggal" value={filters.from} onChange={event => change('from', event.target.value)} />
        <Input type="date" label="Sampai tanggal" value={filters.to} onChange={event => change('to', event.target.value)}
          error={invalidRange ? 'Masukkan rentang tanggal yang sah. Tanggal akhir harus sama atau setelah tanggal awal.' : undefined} />
      </div>
    </Card>
    <Card className="native-panel">
      <div className="section-head">
        <h2>Transaksi</h2>
        <p className="muted" role="status">{rows.length} transaksi</p>
      </div>
      {rows.length ? <TransactionList rows={rows} accounts={accounts} categories={categories} onRevision={onRevision} />
        : <Empty title="Tidak ada transaksi">{invalidRange ? 'Periksa rentang tanggal.' : 'Catat transaksi atau sesuaikan filter.'}</Empty>}
    </Card>
    <Card className="native-panel">
      <details>
        <summary>Kelola kategori</summary>
        <div className="native-stack">
          <div><Button variant="secondary" onClick={() => onCategory()}>
            <Icon name="add-circle-bold-duotone" />Tambah kategori
          </Button></div>
          {(['income', 'expense', 'transfer'] as const).map(kind => <section key={kind}>
            <h3>{transactionTypes[kind]}</h3>
            <ul className="native-accounts">
              {categories.filter(category => category.kind === kind).map(category => <li key={category.id} className="category-row">
                <div>
                  <CategoryBadge category={category} />
                  {category.archived && <small className="muted"> Diarsipkan</small>}
                  {kind === 'expense' && <p className="muted">{category.budgetGroup ? budgetGroups[category.budgetGroup] : 'Belum dipetakan'}</p>}
                </div>
                {(canArchive(category) || kind === 'expense') && <Button variant="quiet"
                  aria-label={'Kelola kategori ' + category.name + ' ' + transactionTypes[category.kind]}
                  onClick={() => onCategory(category)}>Kelola</Button>}
              </li>)}
            </ul>
          </section>)}
        </div>
      </details>
    </Card>
  </div>;
}
