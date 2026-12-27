import pg from 'pg';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')));
CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL, seq INTEGER NOT NULL, cycle INTEGER NOT NULL, innings INTEGER NOT NULL,
  over_no INTEGER NOT NULL, script_index INTEGER NOT NULL, data JSONB NOT NULL,
  PRIMARY KEY (match_id, seq));
CREATE INDEX IF NOT EXISTS balls_over ON balls (match_id, cycle, innings, over_no);
CREATE TABLE IF NOT EXISTS predictions (
  id SERIAL PRIMARY KEY, match_id TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  cycle INTEGER NOT NULL, innings INTEGER NOT NULL, over_no INTEGER NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5','6-10','11+')), points INTEGER,
  UNIQUE (match_id, user_id, cycle, innings, over_no));
CREATE TABLE IF NOT EXISTS chat (
  id SERIAL PRIMARY KEY, match_id TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  text TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS commentary_cache (key TEXT PRIMARY KEY, line TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS summaries (
  match_id TEXT NOT NULL, cycle INTEGER NOT NULL, innings INTEGER NOT NULL, data JSONB NOT NULL,
  PRIMARY KEY (match_id, cycle, innings));
`;

export async function createDb(url) {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  pool.on('error', (e) => console.error('db pool error:', e.message));
  await pool.query(SCHEMA);
  return pool;
}
