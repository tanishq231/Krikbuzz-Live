// Exits with an error if the restored database is damaged.
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const path = process.env.BALL_DB_PATH;
if (existsSync(path)) {
  const db = new DatabaseSync(path);
  const result = db.prepare('PRAGMA quick_check').get().quick_check;
  db.close();
  if (result !== 'ok') { console.error('Database check failed:', result); process.exit(1); }
}
