import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Small namespaced durable record store for MCP services that own compact specs. */
export class SqliteRecordStore<T> {
  private readonly db: DatabaseSync;
  private readonly records = new Map<string, T>();
  private closed = false;

  constructor(path: string, namespace: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS plugin_records (
        namespace TEXT NOT NULL,
        id TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (namespace, id)
      );
      CREATE INDEX IF NOT EXISTS plugin_records_order
        ON plugin_records (namespace, updated_at DESC, id DESC)`);
    const rows = this.db.prepare(
      'SELECT id, data FROM plugin_records WHERE namespace = ? ORDER BY updated_at ASC, id ASC',
    ).all(namespace) as Array<{ id: string; data: string }>;
    for (const row of rows) this.records.set(row.id, JSON.parse(row.data) as T);
    this.namespace = namespace;
  }

  private readonly namespace: string;

  private assertOpen() {
    if (this.closed) throw new Error('Record store is closed.');
  }

  get(id: string): T | undefined {
    this.assertOpen();
    const value = this.records.get(id);
    return value === undefined ? undefined : structuredClone(value);
  }

  values(): Array<[string, T]> {
    this.assertOpen();
    return [...this.records.entries()].map(([id, value]): [string, T] => [id, structuredClone(value)]);
  }

  set(id: string, value: T): void {
    this.assertOpen();
    const serialized = JSON.stringify(value);
    const updatedAt = new Date().toISOString();
    this.db.prepare(`INSERT INTO plugin_records (namespace, id, data, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(namespace, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
      .run(this.namespace, id, serialized, updatedAt);
    this.records.set(id, structuredClone(value));
  }

  delete(id: string): void {
    this.assertOpen();
    this.db.prepare('DELETE FROM plugin_records WHERE namespace = ? AND id = ?').run(this.namespace, id);
    this.records.delete(id);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}
