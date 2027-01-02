import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Database, Statement } from '../../worker/env';

/** The SQLite of Node behind the interface of D1, with the migrations applied. */
export class TestDatabase implements Database {
  readonly sqlite = new DatabaseSync(':memory:');

  constructor() {
    const dir = join(import.meta.dirname, '../../worker/migrations');
    for (const file of readdirSync(dir).sort()) this.sqlite.exec(readFileSync(join(dir, file), 'utf8'));
  }

  prepare(sql: string): Statement {
    return new TestStatement(this.sqlite, sql, []);
  }

  async batch<T>(statements: Statement[]): Promise<{ results: T[] }[]> {
    this.sqlite.exec('BEGIN');
    try {
      const out = statements.map((s) => ({ results: (s as TestStatement).rows<T>() }));
      this.sqlite.exec('COMMIT');
      return out;
    } catch (e) {
      this.sqlite.exec('ROLLBACK');
      throw e;
    }
  }

  all<T = Record<string, unknown>>(sql: string): T[] {
    return this.sqlite.prepare(sql).all() as T[];
  }
}

class TestStatement implements Statement {
  constructor(private readonly sqlite: DatabaseSync, readonly sql: string, private readonly values: unknown[]) {}

  bind(...values: unknown[]): Statement {
    // D1 refuses these, SQLite would let them pass.
    if (values.some((v) => v === undefined)) throw new Error('D1_TYPE_ERROR');
    return new TestStatement(this.sqlite, this.sql, values);
  }

  rows<T>(): T[] {
    const rows = this.sqlite.prepare(this.sql).all(...(this.values as SQLInputValue[])) as Record<string, unknown>[];
    // D1 gives a blob back as a list of numbers.
    return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Uint8Array ? Array.from(v) : v])) as T);
  }

  async first<T>(): Promise<T | null> {
    return this.rows<T>()[0] ?? null;
  }

  async run(): Promise<unknown> {
    return { results: this.rows() };
  }
}
