import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { repository, dailyScope } from '../../layout4-connected/approval';
import { checkPilotApproval, PilotRun } from '../../layout4-connected/pilot-approval';
import { pilotBudgets, pilotMinutes, pilotRequestGapMs, pilotScope, productPilotScope } from '../../layout4-connected/pilot-policy';

const codes = { A: 'test-only-device-A-0000000000000', B: 'test-only-device-B-0000000000000' };
const workbook = 'f'.repeat(64);

it('requires a new owner approval with an exact candidate SHA and separate actual-pilot scope', () => {
  const id = 7379741387;
  const url = 'https://github.com/' + repository + '/issues/41#issuecomment-' + id;
  const sha = 'a'.repeat(40);
  const comment = { id, user: { id: 161348226 }, issue_url: 'https://api.github.com/repos/' + repository + '/issues/41',
    body: pilotScope + '\nCandidate SHA: ' + sha };
  expect(checkPilotApproval(url, sha, () => comment)).toBe(String(id));
  expect(() => checkPilotApproval(url, 'b'.repeat(40), () => comment)).toThrow();
  expect(() => checkPilotApproval(url.replace(String(id), '7379741386'), sha, () => comment)).toThrow();
  for (const invalid of [{ ...comment, body: dailyScope }, { ...comment, body: pilotScope }, { ...comment, id: id + 1 },
    { ...comment, user: { id: 2 } }, { ...comment, issue_url: comment.issue_url.replace('/41', '/42') }]) {
    expect(() => checkPilotApproval(url, sha, () => invalid)).toThrow();
  }
  const productComment = { ...comment, body: productPilotScope + '\nCandidate SHA: ' + sha };
  expect(checkPilotApproval(url, sha, () => productComment, productPilotScope)).toBe(String(id));
  expect(() => checkPilotApproval(url, sha, () => comment, productPilotScope)).toThrow(/scope/);
  expect(() => checkPilotApproval(url, sha, () => productComment)).toThrow(/scope/);
  expect(() => checkPilotApproval('', sha, () => { throw new Error('Lookup tidak boleh dipanggil.'); }, productPilotScope))
    .toThrow(/persetujuan baru/);
});

it('consumes one approval, binds only the writer and enforces pace, budgets and reader restrictions', () => {
  const directory = mkdtempSync(join(tmpdir(), 'gt2-bounded-pilot-test-'));
  let now = 1000;
  try {
    const run = new PilotRun(directory, '2', codes, () => now);
    expect(() => run.activate({ code: codes.B })).toThrow();
    expect(() => run.activate({ code: 'bad' })).toThrow();
    const a = run.activate({ code: codes.A });
    const b = run.activate({ code: codes.B });
    expect([a.role, b.role]).toEqual(['A', 'B']);
    expect(run.activate({ ticket: a.ticket })).toEqual(a);
    expect(() => run.activate({ code: codes.A })).toThrow();
    expect(() => new PilotRun(directory, '2', codes, () => now).activate({ code: codes.A })).toThrow();
    expect(() => run.permit(b.ticket, { kind: 'create', channel: 'drive' })).toThrow();
    expect(() => run.permit(a.ticket, { kind: 'file', channel: 'writes', target: workbook })).toThrow();
    run.permit(a.ticket, { kind: 'create', channel: 'drive' });
    expect(() => run.permit(a.ticket, { kind: 'create', channel: 'drive' })).toThrow();
    expect(() => run.bind(b.ticket, workbook)).toThrow();
    run.bind(a.ticket, workbook);
    expect(() => run.bind(a.ticket, 'b'.repeat(64))).toThrow();
    expect(() => run.permit(a.ticket, { kind: 'file', channel: 'reads', target: 'b'.repeat(64) })).toThrow();
    expect(() => run.permit(a.ticket, { kind: 'file', channel: 'reads', target: workbook })).toThrow(/laju/);
    expect(() => run.permit(b.ticket, { kind: 'file', channel: 'writes', target: workbook })).toThrow(/Anggaran/);

    for (let i = 0; i < pilotBudgets.A.writes; i++) {
      now += pilotRequestGapMs;
      run.permit(a.ticket, { kind: 'file', channel: 'writes', target: workbook });
    }
    now += pilotRequestGapMs;
    expect(() => run.permit(a.ticket, { kind: 'file', channel: 'writes', target: workbook })).toThrow(/Anggaran/);
    expect(run.usage(b.ticket)).toEqual({ role: 'B', drive: 1, reads: 0, writes: 13 });
    now = a.deadline;
    expect(a.deadline).toBe(1000 + pilotMinutes * 60_000);
    expect(() => run.activate({ ticket: a.ticket })).toThrow(/berakhir/);
    now -= 1;
    run.halt(b.ticket);
    expect(() => run.usage(a.ticket)).toThrow(/dihentikan/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

it('enforces one rolling 55-call limit across both device tickets', () => {
  const directory = mkdtempSync(join(tmpdir(), 'gt2-pilot-pace-test-'));
  let now = 1000;
  try {
    const run = new PilotRun(directory, '3', codes, () => now);
    const a = run.activate({ code: codes.A });
    const b = run.activate({ code: codes.B });
    run.permit(a.ticket, { kind: 'create', channel: 'drive' });
    run.bind(a.ticket, workbook);
    for (let i = 0; i < 28; i++) {
      if (i > 0) run.permit(a.ticket, { kind: 'file', channel: 'reads', target: workbook });
      if (i === 27) {
        expect(() => run.permit(b.ticket, { kind: 'file', channel: 'reads', target: workbook })).toThrow(/Anggaran/);
      } else {
        run.permit(b.ticket, i < 12 ? { kind: 'about', channel: 'drive' } : { kind: 'file', channel: 'reads', target: workbook });
      }
      now += pilotRequestGapMs;
    }
    expect(run.usage(a.ticket)).toEqual({ role: 'A', drive: 13, reads: 42, writes: 0 });
    now = 61000;
    run.permit(b.ticket, { kind: 'file', channel: 'reads', target: workbook });
    expect(run.usage(a.ticket)).toEqual({ role: 'A', drive: 13, reads: 43, writes: 0 });
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
