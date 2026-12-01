import { describe, expect, it } from 'vitest';
import { controllerFor, makeIntent } from '../src/native-preview/alpha/connected/bridge';
import type { PreviewIssue } from '../src/native-preview/controller';
import { seed } from '../src/native-preview/alpha/connected/fixture';
import { fixtureBaseline, fixtureDay, opening, postNote, savingsLabel } from '../src/native-preview/alpha/connected/presets';
import { seal } from '../src/native-preview/alpha/incremental/model';
import { replay } from '../src/native-preview/alpha/incremental/replay';

const binding = { fileId: 'connected-native-ui-fixture', datasetId: 'gt2-connected-00000000-0000-4000-8000-000000000001' };

async function setup() {
  const genesis = await seal(binding.datasetId, null, seed[0]);
  const controller = controllerFor(replay([genesis]).snapshot, binding.datasetId);
  const proof = { ...binding, version: genesis.version, digest: genesis.digest };
  controller.setSetupDate(fixtureBaseline);
  expect(controller.addAccount(savingsLabel, 'savings').ok).toBe(true);
  for (const account of controller.setup.accounts) controller.setOpening(account.id, opening[account.type]);
  return { genesis, controller, proof };
}

describe('connected native intents', () => {
  it('keeps setup only in memory until a single engine-validated opening intent is prepared', async () => {
    const { genesis, controller, proof } = await setup();
    const opened = makeIntent<unknown, PreviewIssue>(controller, proof, candidate => candidate.confirmSetup(proof.version));
    expect(opened.ok).toBe(true);
    if (!opened.ok) throw new Error('Fixture setup was unexpected.');
    expect(controller.snapshot.baseline.status).toBe('draft');
    const next = await seal(binding.datasetId, genesis, opened.intent);
    expect(replay([genesis, next]).projection).toMatchObject({
      balances: { operational: '-50000', savings: '200000', tracked: '150000' },
      reconciliation: { difference: '0' },
    });
  });

  it('refuses amount or free text outside fixture choices and preserves the displayed replay on prepare', async () => {
    const { genesis, controller, proof } = await setup();
    const setupCommit = makeIntent<unknown, PreviewIssue>(controller, proof, working => working.confirmSetup(0));
    if (!setupCommit.ok) throw new Error('Fixture setup was unexpected.');
    const baseline = await seal(binding.datasetId, genesis, setupCommit.intent);
    const view = controllerFor(replay([genesis, baseline]).snapshot, binding.datasetId);
    const expected = { ...binding, version: baseline.version, digest: baseline.digest };
    const command = view.startTransaction()!;
    const draft = { ...command.draft, kind: 'income' as const, categoryId: 'income-salary', date: fixtureDay,
      account: 'rekening-awal', note: postNote, amount: '12345678901' };
    expect(() => makeIntent<unknown, PreviewIssue>(view, expected, working => working.post({ ...command, draft: { ...draft, amount: '1234' } })))
      .toThrow('sintetis');
    expect(() => makeIntent<unknown, PreviewIssue>(view, expected, working => working.post({ ...command, draft: { ...draft, note: 'arbitrary text' } })))
      .toThrow('sintetis');
    expect(() => makeIntent<unknown, PreviewIssue>(view, { ...expected, version: 0 }, working => working.post({ ...command, draft })))
      .toThrow('Versi formulir usang');
    const prepared = makeIntent<unknown, PreviewIssue>(view, expected, working => working.post({ ...command, draft }));
    if (!prepared.ok) throw new Error('Fixture nominal was unexpected.');
    const posted = await seal(binding.datasetId, baseline, prepared.intent);
    expect(replay([genesis, baseline, posted]).projection).toMatchObject({ balances: { tracked: '12345828901' } });
    expect(view.snapshot.events).toHaveLength(0);
  });

  it('rejects a custom account name before preparing a layout 2 intent', async () => {
    const genesis = await seal(binding.datasetId, null, seed[0]);
    const baseline = await seal(binding.datasetId, genesis, seed[1]);
    const controller = controllerFor(replay([genesis, baseline]).snapshot, binding.datasetId);
    const expected = { ...binding, version: baseline.version, digest: baseline.digest };
    expect(() => makeIntent<unknown, PreviewIssue>(controller, expected, working =>
      working.manageAccount({ kind: 'open', expectedVersion: 1, type: 'operational', label: 'Arbitrary name' })))
      .toThrow('nama rekening sintetis');
  });
});
