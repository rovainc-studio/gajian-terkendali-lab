import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = 'rovainc-studio/gajian-terkendali-lab';
const approvalText = 'GT2_SHEETS_DUMMY_ONE_RUN: owner-only My Drive, one new fictional workbook, drive.file, two profiles, 64 mutations, 60 minutes, Sheets 240 reads/90 writes, Drive 30 calls, Rp0, abort on uncertainty, no restore.';

export function checkedApproval(ref: string, lookup: (commentId: string) => unknown): string {
  const id = /^https:\/\/github\.com\/rovainc-studio\/gajian-terkendali-lab\/issues\/41#issuecomment-([1-9][0-9]*)$/.exec(ref)?.[1];
  if (!id || BigInt(id) <= 7364958711n) throw new Error('Gunakan komentar persetujuan aktual setelah checkpoint persiapan.');
  const comment = lookup(id) as { user?: { id?: number }; id?: number; issue_url?: string; body?: string };
  if (String(comment?.id) !== id || comment.user?.id !== 161348226 ||
      comment.issue_url !== 'https://api.github.com/repos/' + repo + '/issues/41' ||
      typeof comment.body !== 'string' || comment.body.trim() !== approvalText) {
    throw new Error('Komentar Issue #41 belum memuat persetujuan aktual dari owner.');
  }
  return id;
}

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const digest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const aPath = (directory: string, id: string) => join(directory, id + '-A');
const bindingPath = (directory: string, id: string) => join(directory, id + '-invitation');

function firstClaim(directory: string, id: string) {
  return JSON.parse(readFileSync(aPath(directory, id), 'utf8')) as { deadline: number; keyHash: string };
}

/** One issuance of each role per approval in a Git repository, across tabs, processes and worktrees. */
export function claimRole(directory: string, id: string, role: 'A' | 'B', started: number, now: number, minutes: number, invitation?: unknown) {
  mkdirSync(directory, { mode: 0o700, recursive: true });
  const deadline = role === 'A' ? started + minutes * 60_000 : firstClaim(directory, id).deadline;
  if (!Number.isSafeInteger(deadline) || deadline <= now || deadline > now + minutes * 60_000) throw new Error('Jendela uji tidak sah.');
  if (role === 'A') {
    const key = randomBytes(32).toString('hex');
    writeFileSync(aPath(directory, id), JSON.stringify({ deadline, keyHash: hash(key) }), { flag: 'wx', mode: 0o600 });
    return { deadline, key };
  }
  if (!digest(invitation) || readFileSync(bindingPath(directory, id), 'utf8') !== invitation) throw new Error('Undangan tidak cocok.');
  writeFileSync(join(directory, id + '-B'), String(deadline), { flag: 'wx', mode: 0o600 });
  return { deadline };
}

export function bindInvitation(directory: string, id: string, key: unknown, invitation: unknown, now: number) {
  const claim = firstClaim(directory, id);
  if (!digest(key) || !digest(invitation) || claim.deadline <= now || hash(key) !== claim.keyHash) throw new Error('Undangan tidak dapat diikat.');
  writeFileSync(bindingPath(directory, id), invitation, { flag: 'wx', mode: 0o600 });
}
