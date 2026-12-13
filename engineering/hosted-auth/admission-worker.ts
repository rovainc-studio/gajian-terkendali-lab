import { admissionLimits } from './admission';
import type { AdmissionLane } from './admission';
import { noncePattern } from './security';

type Row = { expires: number; hits: number };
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
    const limits = admissionLimits[lane];
    const minute = (Math.floor(now / 60_000) + 1) * 60_000;
    const day = (Math.floor(now / 86_400_000) + 1) * 86_400_000;
    const counters = [
      { id: lane + ':day', expires: day, limit: limits.daily },
      { id: lane + ':minute', expires: minute, limit: limits.minute },
      { id: lane + ':' + subject, expires: minute, limit: limits.subject },
    ];
    return storage.transactionSync(() => {
      for (const counter of counters) {
        const [row] = sql.exec<Row>('SELECT expires, hits FROM counters WHERE id = ?', counter.id);
        if (row?.expires === counter.expires && row.hits >= counter.limit) return false;
      }
      // Cleanup runs only when the first request of a new minute is admitted.
      const [window] = sql.exec<Row>('SELECT expires, hits FROM counters WHERE id = ?', lane + ':minute');
      if (window?.expires !== minute) sql.exec('DELETE FROM counters WHERE expires <= ?', now);
      for (const counter of counters) {
        sql.exec(`INSERT INTO counters (id, expires, hits) VALUES (?, ?, 1)
          ON CONFLICT(id) DO UPDATE SET hits = CASE WHEN expires = excluded.expires THEN hits + 1 ELSE 1 END,
          expires = excluded.expires`, counter.id, counter.expires);
      }
      return true;
    });
  }

  async fetch(request: Request) {
    const lane = new URL(request.url).pathname.slice(1);
    if (request.method !== 'POST' || (lane !== 'start' && lane !== 'proxy')) return new Response(null, { status: 404 });
    const subject = await request.text();
    if (!noncePattern.test(subject)) return new Response(null, { status: 400 });
    return new Response(null, { status: this.take(lane, subject, Date.now()) ? 204 : 429 });
  }
}

export default { fetch: () => new Response(null, { status: 404 }) };
