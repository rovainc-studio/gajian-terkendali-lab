import { admissionLimits, isAggregateAdmission } from './admission';
import type { AdmissionLane } from './admission';
import { FLOW_SECONDS, noncePattern, SESSION_SECONDS } from './security';

type Row = { expires: number; hits: number };
type Counter = { id: string; expires: number; limit: number; rolling?: boolean };
interface Storage {
  sql: {
    exec<T extends Record<string, number>>(query: string, ...args: (string | number)[]): Iterable<T>;
  };
  transactionSync<T>(callback: () => T): T;
}

export class CustomerAdmission {
  constructor(private readonly state: { storage: Storage }) {
    state.storage.sql.exec('CREATE TABLE IF NOT EXISTS counters (id TEXT PRIMARY KEY, expires INTEGER NOT NULL, hits INTEGER NOT NULL) WITHOUT ROWID');
  }

  take(lane: AdmissionLane, subject: string, now: number) {
    const { storage } = this.state;
    const { sql } = storage;
    const minute = (Math.floor(now / 60_000) + 1) * 60_000;
    const day = (Math.floor(now / 86_400_000) + 1) * 86_400_000;
    const counters: Counter[] = [];
    if (lane !== 'proxy') counters.push(
      { id: lane + ':day', expires: day, limit: admissionLimits[lane].daily },
      { id: lane + ':minute', expires: minute, limit: admissionLimits[lane].minute },
    );
    if (lane === 'start' || lane === 'proxy') {
      counters.push({ id: lane + ':' + subject, expires: minute, limit: admissionLimits[lane].subject });
    }
    const limit = admissionLimits[lane];
    if ('perSession' in limit) {
      counters.push({ id: lane + ':' + subject, expires: now + SESSION_SECONDS * 1000,
        limit: limit.perSession, rolling: true });
    }
    return storage.transactionSync(() => {
      // A public start yields one callback reservation, even across minute or UTC-day boundaries.
      const flow = lane === 'verified-flow' ? lane + ':' + subject : undefined;
      if (flow) {
        const [row] = sql.exec<Row>('SELECT expires, hits FROM counters WHERE id = ?', flow);
        if (row && row.expires > now) return false;
      }
      let cleanup = false;
      for (const [index, counter] of counters.entries()) {
        const [row] = sql.exec<Row>('SELECT expires, hits FROM counters WHERE id = ?', counter.id);
        // Keep a session's first window across minute and UTC-day boundaries.
        if (counter.rolling && row && row.expires > now) counter.expires = row.expires;
        if (row?.expires === counter.expires && row.hits >= counter.limit) return false;
        if (index === 1 && row?.expires !== minute) cleanup = true;
      }
      // Only the first admitted request in a new aggregate window sweeps expired subjects.
      if (cleanup) sql.exec('DELETE FROM counters WHERE expires <= ?', now);
      for (const counter of counters) {
        sql.exec(`INSERT INTO counters (id, expires, hits) VALUES (?, ?, 1)
          ON CONFLICT(id) DO UPDATE SET hits = CASE WHEN expires = excluded.expires THEN hits + 1 ELSE 1 END,
          expires = excluded.expires`, counter.id, counter.expires);
      }
      if (flow) sql.exec('INSERT OR REPLACE INTO counters (id, expires, hits) VALUES (?, ?, 1)', flow, now + FLOW_SECONDS * 1000);
      return true;
    });
  }

  async fetch(request: Request) {
    const lane = new URL(request.url).pathname.slice(1) as AdmissionLane;
    if (request.method !== 'POST' || !Object.hasOwn(admissionLimits, lane)) {
      return new Response(null, { status: 404 });
    }
    const subject = await request.text();
    const aggregate = isAggregateAdmission(lane);
    if (aggregate ? subject !== '' : !noncePattern.test(subject)) return new Response(null, { status: 400 });
    return new Response(null, { status: this.take(lane, subject, Date.now()) ? 204 : 429 });
  }
}

export default { fetch: () => new Response(null, { status: 404 }) };
