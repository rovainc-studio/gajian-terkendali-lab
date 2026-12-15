import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { SessionDatabase, SessionStatement, Value } from '../../engineering/hosted-auth/store';

export function sqliteAuth() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../../engineering/hosted-auth/schema.sql', import.meta.url), 'utf8'));
  const metrics = { selects: 0, mutations: 0, changedRows: 0 };
  const statements = new WeakMap<SessionStatement, () => { success: boolean; meta: { changes: number } }>();
  let failInsert = false;
  const prepare = (sql: string): SessionStatement => {
    const statement = db.prepare(sql);
    let values: Value[] = [];
    function count(changes: number) {
      metrics.mutations++;
      metrics.changedRows += changes;
    }
    const run = () => {
      if (failInsert && sql.startsWith('INSERT INTO gt2_auth_sessions')) {
        failInsert = false;
        throw new Error('fixture insert interruption');
      }
      const changes = Number(statement.run(...values).changes);
      count(changes);
      return { success: true, meta: { changes } };
    };
    const wrapper: SessionStatement = {
      bind(...parameters) { values = parameters; return this; },
      async first<T>() {
        const row = statement.get(...values);
        if (sql.trimStart().startsWith('SELECT')) metrics.selects++;
        else count(Number(!!row));
        return (row ?? null) as T | null;
      },
      async run() { return run(); },
    };
    statements.set(wrapper, run);
    return wrapper;
  };
  const binding: SessionDatabase = {
    withSession(bookmark) {
      if (bookmark !== 'first-primary') throw new Error('Fixture requires the primary');
      return { prepare, async batch(batch) {
        db.exec('BEGIN IMMEDIATE');
        try {
          const results = batch.map(statement => statements.get(statement)!());
          db.exec('COMMIT');
          return results;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      } };
    },
  };
  return { db, binding, metrics, interruptSessionInsert: () => { failInsert = true; } };
}
