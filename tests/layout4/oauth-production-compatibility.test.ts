import { expect, it } from 'vitest';
import { Layout4, MemoryDevice } from '../../engineering/layout4/client';
import { findHostedWorkbook } from '../../engineering/layout4/sheets-proof/protocol';
import type { Call } from '../../engineering/layout4/sheets-proof/protocol';
import { RestProofWorkbook } from '../../engineering/layout4/sheets-proof/workbook';
import { FILE, OWNER, RUN, SheetsProvider } from '../../layout4-daily-rest/provider-fixture';
import { clock, expense, opening } from './fixtures';

it('reads the same legacy file with its creating project and fails closed if PROJECT guards are invisible', async () => {
  const fixture = new SheetsProvider('hosted-alpha');
  const { workbook, invitation } = await RestProofWorkbook.create(RUN, opening, fixture.send, OWNER,
    undefined, undefined, 'hosted-alpha');
  const writer = new Layout4(workbook, new MemoryDevice(), clock);
  await writer.pair(invitation.witness);
  const saved = await writer.commit({ ...writer.stamp('fictional-expense'), kind: 'post', payload: expense('25000') });
  const oldArchive = await writer.exportArchive();
  fixture.calls.length = 0;

  const readOnly = (sameProject: boolean, emptyMetadata = false) => async (call: Call) => {
    const readByFilter = call.channel === 'reads' && new URL(call.url).pathname.endsWith(':getByDataFilter');
    expect(call.channel).not.toBe('writes');
    expect(call.body === undefined || readByFilter).toBe(true);
    const result = await fixture.send(call);
    if (!sameProject && readByFilter) {
      // Assume the new project already has file and discovery access. Google still hides PROJECT metadata.
      const book = result as { developerMetadata?: unknown };
      if (emptyMetadata) book.developerMetadata = []; else delete book.developerMetadata;
    }
    return result;
  };

  const original = readOnly(true);
  expect(await findHostedWorkbook(original, RUN)).toBe(FILE);
  const reopened = new Layout4(await RestProofWorkbook.openHosted(FILE, RUN, original, OWNER), new MemoryDevice(), clock);
  await expect(reopened.pair(saved.proof)).resolves.toMatchObject({ tracked: '954977', difference: '0' });
  await expect(reopened.exportArchive()).resolves.toBe(oldArchive);

  for (const detail of ['RESPONS', 'JUMLAH']) {
    const otherProject = readOnly(false, detail === 'JUMLAH');
    expect(await findHostedWorkbook(otherProject, RUN)).toBe(FILE);
    const candidate = new Layout4(await RestProofWorkbook.openHosted(FILE, RUN, otherProject, OWNER), new MemoryDevice(), clock);
    await expect(candidate.pair(saved.proof)).rejects.toMatchObject({ code: 'GT2-GUARD', detail });
    expect(candidate.device.read().state).toBeUndefined();
  }
  expect(fixture.calls.some(call => call.channel === 'writes')).toBe(false);
});
