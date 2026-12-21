import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { MIGRATIONS } from './migrations.js';

export type Db = Database.Database;

export interface OpenDatabaseOptions {
  /** File path, or ':memory:' for tests. */
  filePath?: string;
}

export function openDatabase(options: OpenDatabaseOptions = {}): Db {
  const filePath = options.filePath ?? ':memory:';
  if (filePath !== ':memory:') {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new Database(filePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

export function migrate(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
  const applied = new Set(
    db
      .prepare('SELECT id FROM schema_migrations')
      .all()
      .map((row) => (row as { id: string }).id),
  );
  const insert = db.prepare(
    'INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)',
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    db.transaction(() => {
      db.exec(migration.sql);
      insert.run(migration.id, new Date().toISOString());
    })();
  }
}

let lastIsoMs = 0;
let lastIsoSub = 0;

/**
 * Monotonic UTC ISO-8601 timestamp with 3-digit sub-millisecond tie-breaker.
 * Strictly increasing even when many rows are inserted within the same millisecond,
 * while remaining valid ISO-8601 for Date.parse() and portable across SQLite & Postgres.
 */
export function nowIso(): string {
  const now = Date.now();
  if (now > lastIsoMs) {
    lastIsoMs = now;
    lastIsoSub = 0;
  } else {
    lastIsoSub += 1;
    if (lastIsoSub >= 1000) {
      lastIsoMs += 1;
      lastIsoSub = 0;
    }
  }
  const base = new Date(lastIsoMs).toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  return `${base.slice(0, -1)}${String(lastIsoSub).padStart(3, '0')}Z`;
}

export function newId(): string {
  return crypto.randomUUID();
}
