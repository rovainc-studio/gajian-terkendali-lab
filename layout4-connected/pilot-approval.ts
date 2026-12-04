import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repository } from './approval';
import { pilotBudgets, pilotMinutes, pilotRequestGapMs, pilotRollingAttempts, pilotScope } from './pilot-policy';
import type { productPilotScope } from './pilot-policy';
import type { PilotRole } from './pilot-policy';
import type { Channel } from '../engineering/layout4/sheets-proof/protocol';

export function checkPilotApproval(url: string, sha: string, lookup: (id: string) => unknown,
  scope: typeof pilotScope | typeof productPilotScope = pilotScope) {
  const found = /^https:\/\/github\.com\/rovainc-studio\/gajian-terkendali-lab\/issues\/41#issuecomment-([1-9][0-9]*)$/.exec(url);
  if (!found || BigInt(found[1]) <= 7379741386n || !/^[a-f0-9]{40}$/.test(sha)) throw new Error('Pilot membutuhkan persetujuan baru untuk commit kandidat.');
  const id = found[1];
  const comment = lookup(id) as { id?: number; user?: { id?: number }; issue_url?: string; body?: string; updated_at?: string };
  if (String(comment?.id) !== id || comment.user?.id !== 161348226 ||
      comment.issue_url !== 'https://api.github.com/repos/' + repository + '/issues/41' ||
      comment.body?.trim() !== scope + '\nCandidate SHA: ' + sha) {
    throw new Error('Otorisasi pilot tidak cocok dengan scope dan commit.');
  }
  return id;
}

type Permit = { kind: 'about' | 'create' | 'file'; channel: Channel; target?: string };
const hashCode = (code: string) => createHash('sha256').update(code).digest();
const keyFormat = /^[A-Za-z0-9_-]{32,128}$/;
type Ticket = { role: PilotRole; secret: string; counts: Record<Channel, number>; last?: number };

export class PilotRun {
  readonly run = randomUUID();
  private deadline?: number;
  private stopped = false;
  private createPermitted = false;
  private target?: string;
  private attempts: number[] = [];
  private readonly codes: Record<PilotRole, Buffer>;
  private readonly tickets = new Map<PilotRole, Ticket>();

  constructor(private readonly directory: string, private readonly approval: string,
    codes: Record<PilotRole, string>, private readonly clock = Date.now) {
    if (!keyFormat.test(codes.A) || !keyFormat.test(codes.B) || codes.A === codes.B || !/^[1-9][0-9]*$/.test(approval)) {
      throw new Error('Pilot membutuhkan dua kode perangkat yang berbeda dan ID persetujuan yang sah.');
    }
    this.codes = { A: hashCode(codes.A), B: hashCode(codes.B) };
  }

  activate(input: { code?: unknown; ticket?: unknown }) {
    if (input?.ticket !== undefined) {
      const existing = this.ticket(input.ticket);
      return this.activation(existing);
    }
    const { code } = input ?? {};
    if (typeof code !== 'string' || !keyFormat.test(code)) throw new Error('Kode perangkat pilot tidak sah.');
    const hashed = hashCode(code);
    const role = (['A', 'B'] as const).find(candidate => timingSafeEqual(this.codes[candidate], hashed));
    if (!role || this.tickets.has(role) || role === 'B' && this.deadline === undefined) throw new Error('Aktivasi perangkat pilot ditolak.');
    if (this.deadline === undefined) {
      const deadline = this.clock() + pilotMinutes * 60_000;
      mkdirSync(this.directory, { mode: 0o700, recursive: true });
      writeFileSync(join(this.directory, this.approval), JSON.stringify({ deadline }), { mode: 0o600, flag: 'wx' });
      this.deadline = deadline;
    }
    this.checkTime();
    const created: Ticket = { secret: randomBytes(32).toString('base64url'), role, counts: { drive: 0, reads: 0, writes: 0 } };
    this.tickets.set(role, created);
    return this.activation(created);
  }

  private activation(ticket: Ticket) { return { run: this.run, deadline: this.deadline!, role: ticket.role, ticket: ticket.secret }; }

  private checkTime() {
    if (this.stopped || this.deadline === undefined || this.clock() >= this.deadline) throw new Error('Run pilot berakhir atau dihentikan.');
  }

  private ticket(secret: unknown) {
    this.checkTime();
    if (typeof secret !== 'string' || !keyFormat.test(secret)) throw new Error('Tiket perangkat pilot diperlukan.');
    const match = [...this.tickets.values()].find(ticket => timingSafeEqual(hashCode(ticket.secret), hashCode(secret)));
    if (!match) throw new Error('Tiket perangkat pilot ditolak.');
    return match;
  }

  halt(secret: unknown) { this.ticket(secret); this.stopped = true; }

  usage(secret: unknown) {
    const ticket = this.ticket(secret);
    return { role: ticket.role, ...Object.fromEntries((['drive', 'reads', 'writes'] as const)
      .map(key => [key, [...this.tickets.values()].reduce((total, value) => total + value.counts[key], 0)])) };
  }

  bind(secret: unknown, target: unknown) {
    if (this.ticket(secret).role !== 'A' || !this.createPermitted || this.target ||
        typeof target !== 'string' || !/^[a-f0-9]{64}$/.test(target)) throw new Error('Binding pilot ditolak.');
    this.target = target;
  }

  permit(secret: unknown, request: Permit) {
    const ticket = this.ticket(secret);
    const { kind, channel, target } = request ?? {};
    if (kind === 'about' ? channel !== 'drive' : kind === 'create'
      ? channel !== 'drive' || this.createPermitted || ticket.role !== 'A'
      : kind !== 'file' || !this.target || target !== this.target || !Object.hasOwn(ticket.counts, channel)) {
      throw new Error('Target atau operasi pilot ditolak.');
    }
    const now = this.clock();
    this.attempts = this.attempts.filter(time => now - time < 60_000);
    if (ticket.counts[channel] >= pilotBudgets[ticket.role][channel] || this.attempts.length >= pilotRollingAttempts ||
        ticket.last !== undefined && now - ticket.last < pilotRequestGapMs) throw new Error('Anggaran atau laju pilot terlampaui.');
    ticket.last = now;
    this.attempts.push(now);
    ticket.counts[channel]++;
    if (kind === 'create') this.createPermitted = true;
  }
}
