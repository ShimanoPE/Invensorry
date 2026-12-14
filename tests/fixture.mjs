import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { mock } from 'node:test';
export const db = new PGlite();
const sql = (parts, ...args) =>
  db.query(
    parts.reduce((s, p, i) => s + '$' + i + p),
    args,
  );
mock.module('@vercel/postgres', { exports: { sql } });
Object.assign(process.env, {
  POSTGRES_URL: 'mock',
  VERCEL: '1',
  POWER_AUTOMATE_URL: '',
  INITIAL_ADMIN_PIN: '1111',
  DEVELOPER_PIN: '2222',
  POWER_AUTOMATE_DATA_TOKEN: 'mock-flow-token',
});
const { default: app } = await import('../server.ts');
app.use(express.static('dist'));
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));

export const base = 'http://127.0.0.1:' + server.address().port + '/';
export const flow = [];
export const client = global.fetch;
export const result = { ok: true };
global.fetch = async (url, opts) => {
  if (url.startsWith('/api/')) return client(base + url.slice(1), opts);
  flow.push(JSON.parse(opts.body));
  return { ok: result.ok, status: result.ok ? 202 : 502 };
};

export async function close() {
  global.fetch = client;
  server.close();
  await db.close();
}
