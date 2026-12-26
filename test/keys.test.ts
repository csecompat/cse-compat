/** Issued keys run against real SQLite (the engine behind D1), not a mock of the SQL. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';
import { consumeKey, sha256Hex, type KeysDB } from '../src/keys';

const builtin = (name: string): any => (globalThis as any).process.getBuiltinModule(name);
const { DatabaseSync } = builtin('node:sqlite');
const KEY = 'csec_' + 'a'.repeat(32);
let raw: any;
let db: KeysDB;

beforeEach(async () => {
  raw = new DatabaseSync(':memory:');
  raw.exec(builtin('node:fs').readFileSync('schema.sql', 'utf8'));
  db = {
    prepare: (sql) => ({
      bind: (...v) => ({
        first: async <T,>() => (raw.prepare(sql).get(...(v as any[])) ?? null) as T | null,
      }),
    }),
  };
  raw.prepare('INSERT INTO keys (key_hash, label, monthly_limit) VALUES (?, ?, ?)').run(await sha256Hex(KEY), 'Acme', 3);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ organic: [{ title: 'T', link: 'https://a.example/', snippet: 's' }] }))),
  );
});
afterEach(() => vi.unstubAllGlobals());

const call = (key: string | null, extra = '', env: Partial<Env> = {}) =>
  worker.fetch(new Request(`https://x/customsearch/v1?cx=c&q=hi${key ? `&key=${key}` : ''}${extra}`), {
    PROXY_KEYS: 'demo,mine',
    SERPER_API_KEY: 's',
    KEYS_DB: db,
    ...env,
  } as Env);
const used = () => raw.prepare('SELECT SUM(used) n FROM usage').get().n ?? 0;

describe('issued keys', () => {
  it('serves up to the limit, then a Google-style 429 without calling upstream', async () => {
    for (let i = 0; i < 3; i++) expect((await call(KEY)).status).toBe(200);
    const res = await call(KEY);
    expect(res.status).toBe(429);
    expect(((await res.json()) as any).error.status).toBe('RESOURCE_EXHAUSTED');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(used()).toBe(3);
  });

  it('starts fresh in a new UTC month', async () => {
    const dec = new Date('2026-12-31T23:59:00Z');
    for (let i = 0; i < 3; i++) await consumeKey(db, KEY, dec);
    expect(await consumeKey(db, KEY, dec)).toEqual({ status: 'over', limit: 3 });
    expect(await consumeKey(db, KEY, new Date('2027-01-01T00:00:00Z'))).toEqual({ status: 'ok' });
  });

  it('rejects unknown, malformed and revoked keys', async () => {
    expect((await call('csec_' + 'b'.repeat(32))).status).toBe(400);
    expect((await call('nope')).status).toBe(400);
    raw.exec('UPDATE keys SET active = 0');
    expect((await call(KEY)).status).toBe(400);
    expect((await call(null)).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not charge for invalid requests, or meter PROXY_KEYS', async () => {
    expect((await call(KEY, '&num=11')).status).toBe(400);
    expect((await call('mine')).status).toBe(200);
    expect(used()).toBe(0);
  });

  it('is never open to any key when only KEYS_DB is set', async () => {
    expect((await call('anything', '', { PROXY_KEYS: undefined })).status).toBe(400);
  });

  it('fails closed when the database is down', async () => {
    const down = { prepare: () => { throw new Error('down'); } } as unknown as KeysDB;
    expect((await call(KEY, '', { KEYS_DB: down })).status).toBe(500);
    expect((await call('mine', '', { KEYS_DB: down })).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
