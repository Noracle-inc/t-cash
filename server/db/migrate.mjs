import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createDatabasePool } from './pool.mjs';

const root = dirname(fileURLToPath(import.meta.url));
try {
  const localEnv = await readFile(join(root, '../../.env'), 'utf8');
  for (const line of localEnv.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch { /* DATABASE_URL may be provided by the process environment. */ }
const pool = await createDatabasePool({ ...process.env, DATABASE_URL: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL });
try {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migration (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const names = (await readdir(join(root, '../migrations'))).filter((name) => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort();
  for (const name of names) {
    const exists = await pool.query('SELECT 1 FROM schema_migration WHERE name=$1', [name]);
    if (exists.rowCount) continue;
    await pool.query(await readFile(join(root, '../migrations', name), 'utf8'));
    await pool.query('INSERT INTO schema_migration(name) VALUES($1) ON CONFLICT DO NOTHING', [name]);
    console.log(`Applied ${name}`);
  }
} finally { await pool.end(); }
