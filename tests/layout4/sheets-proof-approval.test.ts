import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { bindInvitation, checkedApproval, claimRole } from '../../engineering/layout4/sheets-proof/local-approval';

const id = '7364958712';
const url = 'https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-' + id;
const comment = {
  id: Number(id), user: { id: 161348226 }, issue_url: 'https://api.github.com/repos/rovainc-studio/gajian-terkendali-lab/issues/41',
  body: 'GT2_SHEETS_DUMMY_ONE_RUN: owner-only My Drive, one new fictional workbook, drive.file, two profiles, 64 mutations, 60 minutes, Sheets 240 reads/90 writes, Drive 30 calls, Rp0, abort on uncertainty, no restore.',
};

describe('Actual-run approval and one-time local roles', () => {
  it('requires a later exact-scope comment by the owner on Issue #41', () => {
    expect(checkedApproval(url, () => comment)).toBe(id);
    const lookup = vi.fn();
    expect(() => checkedApproval(url.replace(id, '7364958711'), lookup)).toThrow(/setelah checkpoint/);
    expect(lookup).not.toHaveBeenCalled();
    for (const invalid of [{ ...comment, user: { id: 1 } }, { ...comment, issue_url: comment.issue_url.replace('41', '61') },
      { ...comment, body: 'Keep preparing the proof.' }, { ...comment, body: 'Denied.\n' + comment.body },
      { ...comment, body: '```\n' + comment.body + '\n```' }, { ...comment, id: 61 }]) {
      expect(() => checkedApproval(url, () => invalid)).toThrow(/belum memuat persetujuan/);
    }
  });

  it('permits each role once and keeps the deadline across profiles', () => {
    const directory = mkdtempSync(join(tmpdir(), 'gt2-proof-'));
    try {
      const now = 10_000;
      expect(() => claimRole(directory, id, 'B', 0, now, 60)).toThrow();
      expect(() => claimRole(directory, id, 'A', now + 1, now, 60)).toThrow(/tidak sah/);
      const { deadline, key } = claimRole(directory, id, 'A', now - 500, now, 60);
      const invitation = 'a'.repeat(64);
      expect(() => claimRole(directory, id, 'A', now, now, 60)).toThrow();
      expect(() => claimRole(directory, id, 'B', 0, deadline, 60)).toThrow(/tidak sah/);
      expect(() => claimRole(directory, id, 'B', 0, now, 60, invitation)).toThrow();
      expect(() => bindInvitation(directory, id, 'b'.repeat(64), invitation, now)).toThrow();
      bindInvitation(directory, id, key, invitation, now);
      expect(() => bindInvitation(directory, id, key, 'b'.repeat(64), now)).toThrow();
      expect(() => claimRole(directory, id, 'B', 0, now, 60, 'b'.repeat(64))).toThrow(/Undangan/);
      expect(claimRole(directory, id, 'B', now + 3, now + 1, 60, invitation)).toEqual({ deadline });
      expect(() => claimRole(directory, id, 'B', now + 4, now + 4, 60, invitation)).toThrow();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
