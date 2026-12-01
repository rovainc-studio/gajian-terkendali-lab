import type { PreviewController, PreviewIssue, PreviewSnapshot } from '../../controller';
import { hydrateConnectedPreview } from '../../controller';
import type { AccountCommand } from '../../controller';
import type { CategoryCommand } from '../../categories';
import { check } from '../archive';
import type { Checkpoint, Intent } from '../incremental/model';
import type { IncrementalAlpha } from '../incremental/adapter';
import type { MutationResult } from './control';
import { accountNames, adjustmentReason, amounts, cancelReason, categoryNames, correctReason, fees, fixtureBaseline,
  fixtureClock, fixtureDay, observations, opening, postNote, savingsLabel } from './presets';

export type Opened = Awaited<ReturnType<IncrementalAlpha['open']>>;

export function controllerFor(snapshot: PreviewSnapshot, datasetId: string, setup?: PreviewController['setup']) {
  return hydrateConnectedPreview(snapshot, datasetId, fixtureClock(snapshot.version), setup);
}

function verifyTransaction(event: Extract<Intent, { kind: 'post' }>['payload']['event'], note: string) {
  const allowed = amounts[event.kind];
  check(event.date === fixtureDay && allowed.includes(event.kind === 'transfer' ? event.sent : event.amount) &&
    (event.kind === 'income' || !!event.fee && fees.some(fee => fee === event.fee)) && note === postNote,
  'Gunakan preset nominal, tanggal, biaya dan catatan sintetis.');
}

/** Convert the single mutation accepted by the existing controller to an unchanged layout 2 intent. */
export function makeIntent<T, E extends PreviewIssue>(current: PreviewController, head: Checkpoint, mutate: (working: PreviewController) => MutationResult<T, E>) {
  const before = current.snapshot;
  check(before.version === head.version, 'Versi formulir usang. Buka ulang dummy.');
  const candidate = controllerFor(before, head.datasetId, current.setup);
  const result = mutate(candidate);
  if (!result.ok) return result;
  const { revisions } = candidate.exportArchive();
  const row = revisions[0];
  check(revisions.length === 1 && row.previous === head.version && row.version === head.version + 1,
    'Tidak ada satu perubahan baru untuk disimpan.');
  const { id, kind, payload } = row;
  const stamp = { id, actorId: 'aktor-sintetis', recordedAt: fixtureClock(before.version)().toISOString() };
  switch (kind) {
    case 'baseline': {
      const { accounts, baseline } = candidate.snapshot;
      check(baseline.status === 'confirmed' && baseline.date === fixtureBaseline && accounts.length === 2 &&
        accounts.some(row => row.id === 'rekening-awal' && row.label === 'Operasional' && row.type === 'operational') &&
        accounts.some(row => row.label === savingsLabel && row.type === 'savings') &&
        baseline.confirmation.balances.every(row => row.amount === opening[accounts.find(account => account.id === row.accountId)!.type]),
      'Gunakan pilihan saldo dan rekening awal sintetis.');
      return { ...result, intent: { ...stamp, kind, payload: { date: baseline.date,
        accounts: accounts.map(({ id, label, type }) => ({ id, label, type })), balances: baseline.confirmation.balances,
      } } satisfies Intent };
    }
    case 'account': {
      const command = payload as AccountCommand & { accountId: string };
      if (command.kind !== 'visibility') {
        const type = command.kind === 'open' ? command.type : before.accounts.find(item => item.id === command.id)?.type;
        check(type && accountNames[type].includes(command.label), 'Pilih nama rekening sintetis.');
      }
      return { ...result, intent: { ...stamp, kind, payload: command } satisfies Intent };
    }
    case 'category': {
      const command = payload as CategoryCommand & { categoryId: string };
      if (command.action === 'create' || command.action === 'edit') {
        check(categoryNames.some(name => command.style.name === name) && command.style.budgetGroup === '',
          'Pilih nama kategori sintetis.');
      }
      return { ...result, intent: { ...stamp, kind, payload: command } satisfies Intent };
    }
    case 'post': {
      const { event, details } = payload as Extract<Intent, { kind: 'post' }>['payload'];
      verifyTransaction(event, details.note);
      return { ...result, intent: { ...stamp, kind, payload: { event, details } } satisfies Intent };
    }
    case 'operation': {
      const { command, details } = payload as Extract<Intent, { kind: 'operation' }>['payload'];
      const receipt = candidate.snapshot.audit.at(-1)!;
      const operation = command.payload;
      switch (operation.kind) {
        case 'correct_transaction':
          check(command.reason === correctReason && details, 'Pilih alasan koreksi sintetis.');
          verifyTransaction(operation.replacement, details.note);
          break;
        case 'cancel_transaction':
          check(command.reason === cancelReason, 'Pilih alasan pembatalan sintetis.');
          break;
        case 'revise_opening':
        case 'reconcile_balance':
          check(command.reason === adjustmentReason && observations.some(value => value === operation.observed) &&
            operation.effectiveOn === (operation.kind === 'revise_opening' ? fixtureBaseline : fixtureDay),
          'Pilih saldo dan alasan penyesuaian sintetis.');
          break;
        default: throw new Error('Operasi di luar cakupan dummy.');
      }
      return { ...result, intent: { ...stamp, kind, recordedAt: receipt.recordedAt,
        payload: { command, receipt, ...(details ? { details } : {}) },
      } satisfies Intent };
    }
    default: throw new Error('Jenis mutasi tidak tersedia pada dummy.');
  }
}
