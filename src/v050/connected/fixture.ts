import { same } from '../../native-preview/alpha/incremental/model';
import { check } from '../../native-preview/alpha/archive';
import { initialCategories } from '../../native-preview/categories';
import { accountNames, adjustmentReason, amounts, cancelReason, categoryNames, correctReason, fees, observations, postNote } from '../../native-preview/alpha/connected/presets';
import type { Binding } from '../../native-preview/alpha/sheets/schema';
import { applyReviewChange, sealReview, verifyReview } from '../incremental-format';
import type { ReviewChange, ReviewEntry, ReviewRoot } from '../incremental-format';
import { nativeCommandOf } from '../native-intent';
import { actorId, exampleDisbursement, exampleFixture, planningFacts, recordedAt, today } from '../notebook';
import type { Action, Workspace } from '../notebook';
import { historicalDay, paymentOptions, profiles, salaryOptions, shareOptions } from './presets';

const note = 'Perubahan contoh GT2';
const allocationReason = 'Rincian tagihan sintetis telah dikonfirmasi';

export function changeFor(action: Action, id = action.kind === 'native' ? action.command.id : 'gt2-' + crypto.randomUUID()): ReviewChange {
  const reason = action.kind === 'allocate' ? action.reason :
    action.kind === 'native' && action.command.kind === 'operation' ? action.command.payload.command.reason : note;
  return { action, id, actorId, recordedAt, reason };
}

function makeFoundation() {
  const example = exampleFixture();
  const confirmation = example.native.baseline;
  check(confirmation.status === 'confirmed', 'Fixture baseline tidak siap.');
  const root: readonly [ReviewRoot, ReviewRoot] = [
    { id: 'genesis', actorId, recordedAt, kind: 'genesis', payload: { categories: initialCategories } },
    { id: confirmation.confirmation.operationId, actorId, recordedAt, kind: 'baseline', payload: {
      date: confirmation.date, accounts: example.native.accounts.map(({ id, label, type }) => ({ id, label, type })),
      balances: confirmation.confirmation.balances,
    } },
  ];
  const amendments = [
    ...example.revisions.slice(2).map(revision => changeFor({ kind: 'native', command: nativeCommandOf(revision) })),
    ...example.actions.map(([id, action]) => changeFor(action, id)),
  ];
  return { root, amendments };
}

let foundation: ReturnType<typeof makeFoundation> | undefined;
const getFoundation = () => foundation ??= makeFoundation();

export function checkFoundation(entries: readonly ReviewEntry[]) {
  const { root, amendments } = getFoundation();
  check(entries.length >= root.length + amendments.length && root.every((intent, index) => same(entries[index].intent, intent)),
    'Bootstrap fixture ini tidak lengkap atau berbeda.');
}

export async function connectedFixture(binding: Binding) {
  const { root, amendments } = getFoundation();
  const genesis = await sealReview(binding, null, root[0]);
  const baseline = await sealReview(binding, genesis, root[1]);
  const entries = [genesis, baseline];
  let { workspace } = await verifyReview(binding, entries);
  for (const change of amendments) {
    const { state } = applyReviewChange(workspace, change);
    entries.push(await sealReview(binding, entries.at(-1)!, {
      ...change, kind: 'change', expectedVersion: workspace.native.version,
    }));
    workspace = state;
  }
  await verifyReview(binding, entries, validateConnectedChange);
  return entries;
}

export function validateConnectedChange(before: Workspace, change: ReviewChange) {
  const { id, action } = change;
  const sample = getFoundation().amendments[before.native.version - 1];
  if (sample) {
    check(same(changeFor(action, id), sample) && change.actorId === sample.actorId &&
      change.recordedAt === sample.recordedAt && change.reason === sample.reason, 'Fakta fixture tidak cocok.');
    return;
  }
  check(change.actorId === actorId && change.recordedAt === recordedAt && change.reason === changeFor(action, id).reason,
    'Gunakan aktor, waktu skenario dan alasan sintetis.');
  const permitted = () => {
    switch (action.kind) {
      case 'cycle': return action.estimate === null || salaryOptions.includes(action.estimate);
      case 'budget': {
        if (action.preset !== 'manual') return action.shares === undefined;
        const { plan } = planningFacts(before);
        return action.shares?.every((amount, index) => shareOptions.includes(amount) || amount === plan?.shares[index]);
      }
      case 'register': {
        const { id: debtId, openedOn, hidden, ...profile } = action.debt;
        return /^utang-[0-9a-f-]{36}$/.test(debtId) && openedOn === today && hidden === false &&
          profiles.some(sample => same(sample, profile));
      }
      case 'history': {
        const p = action.payment;
        return /^bukti-[0-9a-f-]{36}$/.test(p.id) && p.date === historicalDay && paymentOptions.slice(0, 3)
          .some(option => option.debit === p.debit && (p.split === null || same(p.split, option.split)));
      }
      case 'pay':
        return [today, '2026-01-01', '2025-12-31'].includes(action.date) && paymentOptions.slice(0, 3)
          .some(option => option.debit === action.debit && (action.split === null || same(action.split, option.split)));
      case 'allocate':
        return action.reason === allocationReason && paymentOptions.some(option => same(action.split, option.split));
      case 'disburse': {
        const debt = before.debts.find(row => row.id === action.debtId);
        return debt && action.date === today && same(exampleDisbursement(debt), { gross: action.gross, net: action.net, fee: action.fee });
      }
      case 'link':
      case 'visibility':
      case 'remove': return true; // Only existing verified IDs and schedules can pass the engine.
      case 'native': {
        const command = action.command;
        switch (command.kind) {
          case 'post': return presetTransaction(command.payload.event, command.payload.details.note);
          case 'account': {
            const p = command.payload;
            if (p.kind === 'visibility') return true;
            const type = p.kind === 'open' ? p.type : before.native.accounts.find(account => account.id === p.id)?.type;
            return type && accountNames[type].includes(p.label);
          }
          case 'category': {
            const p = command.payload;
            if (p.action !== 'create' && p.action !== 'edit') return true;
            const current = before.native.categories.find(category => category.id === p.categoryId);
            return categoryNames.some(name => name === p.style.name) || current?.name === p.style.name;
          }
          case 'operation': {
            const { command: operation, details } = command.payload;
            const payload = operation.payload;
            switch (payload.kind) {
              case 'correct_transaction': return operation.reason === correctReason && presetTransaction(payload.replacement, details?.note);
              case 'cancel_transaction': return operation.reason === cancelReason;
              case 'reconcile_balance':
              case 'revise_opening':
                return operation.reason === adjustmentReason && observations.some(value => value === payload.observed) &&
                  payload.effectiveOn === (payload.kind === 'reconcile_balance' ? today : before.native.baseline.date);
              default: return false;
            }
          }
        }
      }
    }
  };
  check(permitted(), 'Gunakan hanya pilihan sintetis yang tersedia.');
}

type Posted = Extract<import('../native-intent').NativeCommand, { kind: 'post' }>['payload']['event'];
function presetTransaction(event: Posted, text: unknown) {
  return event.date === today && amounts[event.kind]?.includes(event.kind === 'transfer' ? event.sent : event.amount) &&
    text === postNote && (event.kind === 'income' || fees.some(value => value === event.fee));
}
