import type { FinanceOperation } from '../../engineering/m3_1-native/adjustment-engine';
import type { PostedTransaction } from '../../engineering/m3_1-native/ledger-events';
import { keys, validId } from '../native-preview/alpha/incremental/model';
import type { Revision } from '../native-preview/alpha/archive';
import { canonicalJson, check } from '../native-preview/alpha/archive';
import type { CategoryCommand } from '../native-preview/categories';
import type { AccountCommand, PreviewController, TransactionDetails, TransactionDraft } from '../native-preview/controller';

type Post = { event: PostedTransaction; details: TransactionDetails; expectedVersion: number };
type Operation = { command: FinanceOperation; details?: TransactionDetails };
export type NativeCommand = { id: string } & (
  | { kind: 'account'; payload: AccountCommand & { accountId: string } }
  | { kind: 'category'; payload: CategoryCommand & { categoryId: string } }
  | { kind: 'post'; payload: Post }
  | { kind: 'operation'; payload: Operation }
);

export function captureNative(controller: PreviewController): NativeCommand {
  const { revisions } = controller.exportArchive();
  const revision = revisions[0];
  check(revisions.length === 1 && revision.version === controller.snapshot.version &&
    ['account', 'category', 'post', 'operation'].includes(revision.kind), 'Formulir harus menghasilkan satu intent Native.');
  return nativeCommandOf(revision);
}

export function nativeCommandOf(revision: Revision): NativeCommand {
  const { id, kind, payload } = revision;
  check(['account', 'category', 'post', 'operation'].includes(kind), 'Jenis mutasi Native tidak tersedia.');
  // Extract the accepted command. The archive snapshot is never part of the submitted intent.
  const command = JSON.parse(canonicalJson({ id, kind, payload })) as NativeCommand;
  if (command.kind === 'category' && (command.payload.action === 'create' || command.payload.action === 'edit')) {
    const { name, color, icon, budgetGroup } = command.payload.style;
    return { ...command, payload: { ...command.payload, style: { name, color, icon, budgetGroup } } };
  }
  return command;
}

function draftFor(event: PostedTransaction, details: TransactionDetails): TransactionDraft {
  return { kind: event.kind, date: event.date, account: event.account, categoryId: details.category.id, note: details.note,
    amount: event.kind === 'transfer' ? event.sent : event.amount, destination: event.kind === 'transfer' ? event.destination : '',
    fee: event.kind === 'income' ? '' : event.fee ?? '0' };
}

export function replayNative(controller: PreviewController, intent: NativeCommand) {
  check(keys(intent, ['id', 'kind', 'payload']) && validId(intent.id), 'Struktur intent Native tidak sah.');
  const ids = [intent.id];
  if (intent.kind === 'account' && intent.payload.kind === 'open') ids.unshift(intent.payload.accountId);
  if (intent.kind === 'category' && intent.payload.action === 'create') ids.unshift(intent.payload.categoryId);
  controller.newId = () => {
    const id = ids.shift();
    check(id, 'ID intent Native tidak lengkap.');
    return id;
  };
  const payload = intent.payload;
  switch (intent.kind) {
    case 'account': {
      const { accountId, ...command } = intent.payload;
      const fields = command.kind === 'open' ? ['label', 'type'] : ['id', command.kind === 'rename' ? 'label' : 'hidden'];
      check(validId(accountId) && keys(command, ['kind', 'expectedVersion', ...fields]) &&
        (command.kind === 'open' || command.kind === 'rename' && accountId === command.id ||
          command.kind === 'visibility' && accountId === command.id && typeof command.hidden === 'boolean'), 'Struktur rekening tidak sah.');
      check(controller.manageAccount(command).ok, 'Perintah rekening tidak sah.');
      break;
    }
    case 'category': {
      const { categoryId, ...command } = intent.payload;
      const fields = command.action === 'create' ? ['kind', 'style'] : command.action === 'edit' ? ['id', 'style'] : ['id'];
      check(validId(categoryId) && keys(command, ['action', 'expectedVersion', ...fields]) &&
        (command.action === 'create' || command.id === categoryId), 'Struktur kategori tidak sah.');
      check(controller.manageCategory(command).ok, 'Perintah kategori tidak sah.');
      break;
    }
    case 'post': {
      const { event, details, expectedVersion } = intent.payload;
      check(controller.post({ id: intent.id, expectedVersion, draft: draftFor(event, details) }).ok, 'Posting Native tidak sah.');
      break;
    }
    case 'operation': {
      const { command, details } = intent.payload;
      check(keys(command, ['operationId', 'actorId', 'recordedAt', 'expectedVersion', 'reason', 'payload']) &&
        command.operationId === intent.id, 'Identitas audit Native tidak sah.');
      const operation = command.payload;
      if (operation.kind === 'correct_transaction' || operation.kind === 'cancel_transaction') {
        const review = controller.startTransactionChange(operation.target.event.id);
        check(review.ok, 'Target transaksi tidak tersedia.');
        check(operation.kind === 'cancel_transaction' || details, 'Snapshot kategori pengganti diperlukan.');
        const draft = operation.kind === 'correct_transaction' ? draftFor(operation.replacement, details!) : undefined;
        check(controller.changeTransaction(review.value, command.reason, draft).ok, 'Operasi transaksi tidak sah.');
      } else {
        check(operation.kind === 'revise_opening' || operation.kind === 'reconcile_balance', 'Operasi audit di luar cakupan Native.');
        const result = controller.adjust({ ...command, payload: operation });
        check(result.ok && result.value.status === 'applied' && canonicalJson(result.value.receipt.payload) === canonicalJson(operation),
          'Penyesuaian saldo atau fakta audit tidak sah.');
      }
      break;
    }
    default: throw new Error('Jenis intent Native tidak sah.');
  }
  check(canonicalJson(captureNative(controller)) === canonicalJson({ id: intent.id, kind: intent.kind, payload }),
    'Intent Native berbeda dari fakta, versi, atau kategori yang dihasilkan engine.');
  return controller.snapshot;
}
