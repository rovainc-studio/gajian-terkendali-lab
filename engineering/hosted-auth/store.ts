export type Value = string | number | null;
type Result = { success: boolean; meta: { changes: number } };
export interface SessionStatement {
  bind(...values: Value[]): SessionStatement;
  first<T>(): Promise<T | null>;
  run(): Promise<Result>;
}
type SessionQuery = {
  prepare(sql: string): SessionStatement;
  batch(statements: SessionStatement[]): Promise<Result[]>;
};
export interface SessionDatabase {
  withSession(bookmark: 'first-primary'): SessionQuery;
}

export type Flow = {
  id: string; identity: string; state: string; verifier: string; previous: string | null; expires: number;
};
export type Session = {
  id: string; identity: string; owner: string; csrf: string; sealed: string; expires: number;
};

export function authStore(binding: SessionDatabase) {
  // Read from primary so a cookie cannot resurrect the state deleted by another isolate.
  const db = binding.withSession('first-primary');
  const sql = (query: string, ...values: Value[]) => db.prepare(query).bind(...values);

  return {
    async checkSchema() {
      await sql('SELECT id, identity, state, verifier, previous, expires FROM gt2_auth_flows LIMIT 0').first();
      await sql('SELECT id, identity, owner, csrf, sealed, expires, lock, lock_until FROM gt2_auth_sessions LIMIT 0').first();
    },

    async start(flow: Flow, now: number) {
      const results = await db.batch([
        sql('DELETE FROM gt2_auth_flows WHERE id IN (SELECT id FROM gt2_auth_flows WHERE expires <= ? LIMIT 25)', now),
        sql('DELETE FROM gt2_auth_sessions WHERE id IN (SELECT id FROM gt2_auth_sessions WHERE expires <= ? LIMIT 25)', now),
        sql('INSERT INTO gt2_auth_flows (id, identity, state, verifier, previous, expires) VALUES (?, ?, ?, ?, ?, ?)',
          flow.id, flow.identity, flow.state, flow.verifier, flow.previous, flow.expires),
      ]);
      return results.every(result => result.success) && results[2].meta.changes === 1;
    },

    consumeFlow(id: string, identity: string, state: string, previous: string | null, now: number) {
      return sql('DELETE FROM gt2_auth_flows WHERE id = ? AND identity = ? AND state = ? AND previous IS ? AND expires > ? RETURNING *',
        id, identity, state, previous, now).first<Flow>();
    },

    session(id: string, identity: string, now: number) {
      return sql('SELECT * FROM gt2_auth_sessions WHERE id = ? AND identity = ? AND expires > ?', id, identity, now).first<Session>();
    },

    customerSession(id: string, now: number) {
      return sql('SELECT * FROM gt2_auth_sessions WHERE id = ? AND expires > ?', id, now).first<Session>();
    },

    async rotate(next: Session, previous: string | null, now: number) {
      const inserted = sql(`INSERT INTO gt2_auth_sessions (id, identity, owner, csrf, sealed, expires)
        SELECT ?, ?, ?, ?, ?, ? WHERE ? IS NULL OR EXISTS (
          SELECT 1 FROM gt2_auth_sessions WHERE id = ? AND identity = ? AND expires > ?
        )`, next.id, next.identity, next.owner, next.csrf, next.sealed, next.expires, previous, previous, next.identity, now);
      const removed = sql(`DELETE FROM gt2_auth_sessions WHERE id = ? AND identity = ? AND
        EXISTS (SELECT 1 FROM gt2_auth_sessions WHERE id = ?)`, previous, next.identity, next.id);
      const results = await db.batch([inserted, removed]);
      return results.every(result => result.success) && results[0].meta.changes === 1;
    },

    lock(id: string, identity: string, lock: string, now: number) {
      // A stale lock is not eligible for retry because Google may have rotated the prior token.
      return sql(`UPDATE gt2_auth_sessions SET lock = ?, lock_until = ?
        WHERE id = ? AND identity = ? AND expires > ? AND lock IS NULL RETURNING *`,
      lock, now + 30000, id, identity, now).first<Session>();
    },

    async publishRefresh(session: Session, lock: string, sealed: string, now: number) {
      const result = await sql(`UPDATE gt2_auth_sessions SET sealed = ?, lock = NULL, lock_until = 0
        WHERE id = ? AND identity = ? AND lock = ? AND expires > ? AND lock_until > ?`,
      sealed, session.id, session.identity, lock, now, now).run();
      return result.success && result.meta.changes === 1;
    },

    async discardRejected(session: Session, sealed: string) {
      await sql('DELETE FROM gt2_auth_sessions WHERE id = ? AND identity = ? AND sealed = ? AND lock IS NULL',
        session.id, session.identity, sealed).run();
    },

    async discardLocked(id: string, identity: string, lock: string) {
      await sql('DELETE FROM gt2_auth_sessions WHERE id = ? AND identity = ? AND lock = ?', id, identity, lock).run();
    },

    async discardStaleLock(id: string, identity: string, now: number) {
      const result = await sql(`DELETE FROM gt2_auth_sessions WHERE id = ? AND identity = ? AND lock IS NOT NULL
        AND lock_until <= ?`, id, identity, now).run();
      return result.success && result.meta.changes === 1;
    },

    async logout(id: string, identity: string) {
      const results = await db.batch([
        sql('DELETE FROM gt2_auth_sessions WHERE id = ? AND identity = ?', id, identity),
        sql('DELETE FROM gt2_auth_flows WHERE previous = ? AND identity = ?', id, identity),
      ]);
      return results.every(result => result.success);
    },
  };
}
