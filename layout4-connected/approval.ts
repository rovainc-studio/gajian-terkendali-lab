import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { CAP } from '../engineering/layout4/sheets-proof/protocol';
import type { Channel } from '../engineering/layout4/sheets-proof/protocol';

export const dailyScope = 'GT2_CONNECTED_DAILY_ONE_RUN: one new fictional owner-only My Drive workbook, M1 drive.file, two profiles, 64 mutations, 60 minutes, Sheets 240 reads/90 writes, Drive 30 calls, Rp0, abort on uncertainty, no restore.';
export const repository = 'rovainc-studio/gajian-terkendali-lab';

export function checkDailyApproval(url: string, lookup: (id: string) => unknown) {
  const match = /^https:\/\/github\.com\/rovainc-studio\/gajian-terkendali-lab\/issues\/41#issuecomment-([1-9][0-9]*)$/.exec(url);
  if (!match || BigInt(match[1]) <= 7371132694n) throw new Error('Connected Daily membutuhkan komentar persetujuan baru.');
  const id = match[1];
  const comment = lookup(id) as { id?: number; user?: { id?: number }; issue_url?: string; body?: string };
  if (String(comment?.id) !== id || comment.user?.id !== 161348226 ||
      comment.issue_url !== 'https://api.github.com/repos/' + repository + '/issues/41' || comment.body?.trim() !== dailyScope) {
    throw new Error('Persetujuan Connected Daily tidak cocok.');
  }
  return id;
}

type Permit = { kind: 'about' | 'create' | 'file'; channel: Channel; target?: string };

export class DailyRun {
  readonly run = randomUUID();
  readonly counts = { drive: 0, reads: 0, writes: 0 };
  private deadline?: number;
  private created = false;
  private stopped = false;
  private target?: string;
  private attempts: number[] = [];

  constructor(private readonly directory: string, private readonly approval: string, private readonly clock = Date.now) {}

  start() {
    if (this.deadline === undefined) {
      const deadline = this.clock() + CAP.minutes * 60_000;
      mkdirSync(this.directory, { mode: 0o700, recursive: true });
      writeFileSync(join(this.directory, this.approval), JSON.stringify({ deadline }), { mode: 0o600, flag: 'wx' });
      this.deadline = deadline;
    }
    this.checkTime();
    return { deadline: this.deadline, run: this.run };
  }

  halt() { this.stopped = true; }

  private checkTime() {
    if (this.stopped) throw new Error('Run Connected Daily dihentikan pada pemeriksaan kepemilikan.');
    if (this.deadline === undefined || this.clock() >= this.deadline) throw new Error('Run Connected Daily berakhir atau belum aktif.');
  }

  bind(target: unknown) {
    this.checkTime();
    if (!this.created || this.target || typeof target !== 'string' || !/^[a-f0-9]{64}$/.test(target)) {
      throw new Error('Identitas workbook dummy belum dapat diikat.');
    }
    this.target = target;
  }

  permit(request: Permit) {
    this.checkTime();
    const { kind, channel, target } = request ?? {};
    if (kind === 'about' ? channel !== 'drive' : kind === 'create' ? channel !== 'drive' || this.created
      : kind !== 'file' || !this.target || target !== this.target || !Object.hasOwn(this.counts, channel)) {
      throw new Error('Permintaan berada di luar workbook dummy yang diikat.');
    }
    const now = this.clock();
    this.attempts = this.attempts.filter(time => now - time < 60_000);
    if (this.counts[channel] >= 2 * CAP[channel] || this.attempts.length >= 55) {
      throw new Error('Anggaran panggilan run Connected Daily tercapai.');
    }
    this.attempts.push(now);
    this.counts[channel]++;
    if (kind === 'create') this.created = true;
  }
}
