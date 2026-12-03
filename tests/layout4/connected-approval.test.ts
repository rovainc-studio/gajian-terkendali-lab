import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { checkDailyApproval, DailyRun, dailyScope, repository } from '../../layout4-connected/approval';

it('requires the new Connected Daily scope on the owner Issue comment', () => {
  const id = 7371132695;
  const url = 'https://github.com/' + repository + '/issues/41#issuecomment-' + id;
  const comment = { id, user: { id: 161348226 }, issue_url: 'https://api.github.com/repos/' + repository + '/issues/41', body: dailyScope };
  expect(checkDailyApproval(url, () => comment)).toBe(String(id));
  for (const invalid of [{ ...comment, body: 'GT2_SHEETS_DUMMY_ONE_RUN' }, { ...comment, user: { id: 1 } },
    { ...comment, issue_url: comment.issue_url.replace('/41', '/42') }]) {
    expect(() => checkDailyApproval(url, () => invalid)).toThrow();
  }
  expect(() => checkDailyApproval(url.replace(String(id), '7370114377'), () => comment)).toThrow();
});

it('bounds one run and target across profiles, refuses restart and meters shared attempts', () => {
  const directory = mkdtempSync(join(tmpdir(), 'gt2-connected-'));
  let now = 1000;
  const target = 'a'.repeat(64);
  try {
    const run = new DailyRun(directory, 'approved', () => now);
    const start = run.start();
    expect(run.start()).toEqual(start);
    expect(() => new DailyRun(directory, 'approved', () => now).start()).toThrow();
    expect(() => run.permit({ channel: 'reads', kind: 'file', target })).toThrow();
    run.permit({ channel: 'drive', kind: 'create' });
    expect(() => run.permit({ channel: 'drive', kind: 'create' })).toThrow();
    run.bind(target);
    expect(() => run.bind(target)).toThrow();
    expect(() => run.permit({ channel: 'reads', kind: 'file', target: 'b'.repeat(64) })).toThrow();
    for (let index = 0; index < 54; index++) run.permit({ channel: 'reads', kind: 'file', target });
    expect(() => run.permit({ channel: 'reads', kind: 'file', target })).toThrow(/Anggaran/);
    now += 60000;
    run.permit({ channel: 'reads', kind: 'file', target });
    expect(run.counts).toEqual({ reads: 55, writes: 0, drive: 1 });
    now = start.deadline!;
    expect(() => run.permit({ channel: 'reads', kind: 'file', target })).toThrow(/berakhir/);
    now -= 60000;
    run.halt();
    expect(() => run.start()).toThrow(/dihentikan/);
    expect(() => run.permit({ channel: 'reads', kind: 'file', target })).toThrow(/dihentikan/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
