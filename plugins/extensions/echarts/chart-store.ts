import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Small, plugin-scoped SQLite record store for bounded chart specifications. */
export class SqliteChartStore<T> {
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(path: string, private readonly namespace: string) {
    if (!namespace.trim()) throw new Error('A chart store namespace is required.');
    mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS chart_records (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,
        namespace TEXT NOT NULL,
        id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        data TEXT NOT NULL,
        UNIQUE (namespace, id)
      );`);
  }

  private assertOpen() {
    if (this.closed) throw new Error('Chart store is closed.');
  }

  values(): Array<[string, T]> {
    this.assertOpen();
    const rows = this.db.prepare(
      'SELECT id, data FROM chart_records WHERE namespace = ? ORDER BY sequence ASC',
    ).all(this.namespace);
    return rows.map(row => [String(row.id), JSON.parse(String(row.data)) as T] as [string, T]);
  }

  set(id: string, value: T) {
    this.assertOpen();
    if (typeof id !== 'string' || id.length === 0 || id.length > 128)
      throw new Error('Invalid chart record id.');
    const data = JSON.stringify(value);
    if (data === undefined) throw new Error('Chart record is not serializable.');
    this.db.prepare(`INSERT INTO chart_records (namespace, id, created_at, data)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (namespace, id) DO UPDATE SET data = excluded.data`)
      .run(this.namespace, id, Date.now(), data);
  }

  delete(id: string) {
    this.assertOpen();
    this.db.prepare('DELETE FROM chart_records WHERE namespace = ? AND id = ?').run(this.namespace, id);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}
