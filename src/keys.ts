/**
 * Issued customer keys with a hard monthly search limit, stored in D1.
 *
 * Only a SHA-256 of each key is stored. The check and the count are one SQL
 * statement, so simultaneous requests cannot push a key past its limit.
 * Every accepted search counts, including one the upstream then fails.
 */
export interface KeysDB {
  prepare(sql: string): { bind(...values: unknown[]): { first<T>(): Promise<T | null> } };
}

export type KeyCheck = { status: 'ok' } | { status: 'bad' } | { status: 'over'; limit: number };

const KEY_FORMAT = /^csec_[A-Za-z0-9]{32}$/;

const CONSUME = `INSERT INTO usage (key_hash, month, used)
SELECT key_hash, ?2, 1 FROM keys WHERE key_hash = ?1 AND active = 1 AND monthly_limit > 0
ON CONFLICT (key_hash, month) DO UPDATE SET used = used + 1
WHERE used < (SELECT monthly_limit FROM keys WHERE key_hash = excluded.key_hash)
RETURNING used`;

const LOOKUP = 'SELECT monthly_limit FROM keys WHERE key_hash = ?1 AND active = 1';

export async function consumeKey(db: KeysDB, key: string, now: Date = new Date()): Promise<KeyCheck> {
  if (!KEY_FORMAT.test(key)) return { status: 'bad' };
  const hash = await sha256Hex(key);
  const month = now.toISOString().slice(0, 7); // UTC calendar month
  if (await db.prepare(CONSUME).bind(hash, month).first()) return { status: 'ok' };
  const row = await db.prepare(LOOKUP).bind(hash).first<{ monthly_limit: number }>();
  return row ? { status: 'over', limit: row.monthly_limit } : { status: 'bad' };
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
