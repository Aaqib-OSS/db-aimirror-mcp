import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const admin = new pg.Client({ connectionString: DATABASE_URL });
const open = [];
const dirs = [];

async function tempDir(prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

async function connect(env = {}) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ['src/server.js', '--stdio'],
    stderr: 'ignore',
    env: { ...process.env, ALLOW_WRITE: '', SCHEMA_SNAPSHOT_DIR: '', SCHEMA_SNAPSHOT_MAX: '', DATABASE_URL, ...env },
  }));
  open.push(client);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    let json;
    try { json = JSON.parse(r.content[0].text); } catch {}
    return { ...r, text: r.content[0].text, json };
  };
  return { client, call };
}

before(async () => {
  await admin.connect();
  await admin.query(`
    DROP SCHEMA IF EXISTS kit_hist CASCADE;
    DROP SCHEMA IF EXISTS kit_hist_other CASCADE;
    CREATE SCHEMA kit_hist;
    CREATE SCHEMA kit_hist_other;
    CREATE TABLE kit_hist.alpha (id int PRIMARY KEY, secret text);
    INSERT INTO kit_hist.alpha VALUES (1, 'super-secret-row-value');
    CREATE TABLE kit_hist.beta (id int PRIMARY KEY);
    CREATE TABLE kit_hist_other.keep (id int PRIMARY KEY);
  `);
});

after(async () => {
  for (const c of open) await c.close();
  await admin.query('DROP SCHEMA IF EXISTS kit_hist CASCADE; DROP SCHEMA IF EXISTS kit_hist_other CASCADE');
  await admin.end();
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

test('schema_changes does not exist and save is hidden when SCHEMA_SNAPSHOT_DIR is unset', async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  assert.equal(tools.some((t) => t.name === 'schema_changes'), false);
  const snap = tools.find((t) => t.name === 'schema_snapshot');
  assert.ok(snap, 'schema_snapshot should still exist');
  assert.equal('save' in (snap.inputSchema?.properties || {}), false);
  assert.equal(snap.annotations?.readOnlyHint, true);
});

test('schema_snapshot saves names and hashes only, schema_changes diffs and stays read-only', async () => {
  const dir = join(await tempDir('snap-'), 'history');
  const { client, call } = await connect({ SCHEMA_SNAPSHOT_DIR: dir, SCHEMA_SNAPSHOT_MAX: '2' });

  // Tool annotations: schema_changes is read-only; schema_snapshot can write files when enabled.
  const { tools } = await client.listTools();
  const changesTool = tools.find((t) => t.name === 'schema_changes');
  const snapTool = tools.find((t) => t.name === 'schema_snapshot');
  assert.ok(changesTool);
  assert.equal(changesTool.annotations?.readOnlyHint, true);
  assert.equal('save' in (snapTool.inputSchema?.properties || {}), true);
  assert.equal(snapTool.annotations?.readOnlyHint, undefined);

  // Read-only schema_changes with no snapshots yet must not create the directory.
  const none = (await call('schema_changes', { schema: 'kit_hist', since: '2026-12-01' })).json;
  assert.equal(none.compared_to, null);
  assert.match(none.message, /No saved snapshots/);
  await assert.rejects(() => readdir(dir), { code: 'ENOENT' });

  // schema_snapshot without save=true must not write anything.
  const unsaved = (await call('schema_snapshot', { schema: 'kit_hist' })).json;
  assert.equal(unsaved.saved, undefined);
  await assert.rejects(() => readdir(dir), { code: 'ENOENT' });

  // Explicit save writes names + md5 hashes only (no row data).
  const first = (await call('schema_snapshot', { schema: 'kit_hist', save: true })).json;
  assert.ok(first.saved?.file);
  assert.equal(first.saved.kept, 1);
  assert.equal(first.saved.removed, 0);
  const raw = await readFile(join(dir, first.saved.file), 'utf8');
  assert.equal(raw.includes('super-secret-row-value'), false);
  const database = (await admin.query('SELECT current_database() AS name')).rows[0].name;
  const parsed = JSON.parse(raw);
  assert.deepEqual(Object.keys(parsed).sort(), ['database', 'objects', 'saved_at', 'schema']);
  assert.equal(parsed.schema, 'kit_hist');
  assert.equal(parsed.database, database);
  for (const h of Object.values(parsed.objects)) assert.match(h, /^[0-9a-f]{32}$/);

  // Backdate S1 so date selection is deterministic.
  parsed.saved_at = '2026-12-01T10:00:00.000Z';
  await writeFile(join(dir, first.saved.file), JSON.stringify(parsed, null, 2), 'utf8');

  // Unrelated files, another schema's snapshot and another database's snapshot must never be compared or pruned by kit_hist saves.
  await writeFile(join(dir, 'unrelated.json'), '{"note":"keep"}', 'utf8');
  const other = (await call('schema_snapshot', { schema: 'kit_hist_other', save: true })).json;
  const prefix = first.saved.file.split('--')[0];
  const foreignFile = `${prefix}--foreign.json`;
  await writeFile(join(dir, foreignFile), JSON.stringify({
    schema: 'kit_hist',
    database: 'some_other_database',
    saved_at: '2026-12-01T12:00:00.000Z',
    objects: { ghost: '0'.repeat(32) },
  }), 'utf8');
  await writeFile(join(dir, `${prefix}--corrupt.json`), '{not json', 'utf8');

  // Mutate kit_hist: alter alpha, drop beta, add gamma.
  await admin.query('ALTER TABLE kit_hist.alpha ADD COLUMN note text; DROP TABLE kit_hist.beta; CREATE TABLE kit_hist.gamma (id int);');

  const diff = (await call('schema_changes', { schema: 'kit_hist', since: '2026-12-01' })).json;
  assert.deepEqual(diff, {
    schema: 'kit_hist',
    since: '2026-12-01',
    compared_to: '2026-12-01T10:00:00.000Z',
    same: false,
    added: ['gamma'],
    removed: ['beta'],
    changed: ['alpha'],
  });

  // Asking before the earliest snapshot explains cleanly.
  const tooEarly = (await call('schema_changes', { schema: 'kit_hist', since: '2026-11-30' })).json;
  assert.equal(tooEarly.compared_to, null);
  assert.equal(tooEarly.earliest_snapshot, '2026-12-01T10:00:00.000Z');

  // Invalid date formats and nonexistent schema fail clearly.
  assert.ok((await call('schema_changes', { schema: 'kit_hist', since: '2026-02-31' })).isError);
  assert.ok((await call('schema_changes', { schema: 'kit_hist', since: 'last week' })).isError);
  assert.ok((await call('schema_changes', { schema: 'no_such_schema', since: '2026-12-01' })).isError);

  // schema_changes must not have added any file.
  const beforeSecondSave = await readdir(dir);
  assert.equal(beforeSecondSave.filter((f) => f.startsWith(`${prefix}--`) && f !== `${prefix}--corrupt.json` && f !== foreignFile).length, 1);

  // Save two more snapshots (with SCHEMA_SNAPSHOT_MAX=2): oldest kit_hist file is pruned.
  const second = (await call('schema_snapshot', { schema: 'kit_hist', save: true })).json;
  assert.deepEqual([second.saved.kept, second.saved.removed], [2, 0]);
  const third = (await call('schema_snapshot', { schema: 'kit_hist', save: true })).json;
  assert.deepEqual([third.saved.kept, third.saved.removed], [2, 1]);

  const files = await readdir(dir);
  assert.ok(files.includes('unrelated.json'));
  assert.ok(files.includes(other.saved.file));
  assert.ok(files.includes(foreignFile));
  assert.ok(!files.includes(first.saved.file), 'oldest kit_hist snapshot should be removed');
  assert.ok(files.includes(second.saved.file));
  assert.ok(files.includes(third.saved.file));

  // Explicit timestamp selects the matching snapshot (S2 matches S3 because schema did not change).
  const same = (await call('schema_changes', { schema: 'kit_hist', since: second.saved.saved_at })).json;
  assert.deepEqual([same.same, same.added, same.removed, same.changed, same.compared_to], [true, [], [], [], second.saved.saved_at]);

  // compare_with and save=true work together.
  const combined = (await call('schema_snapshot', { schema: 'kit_hist', compare_with: first.objects, save: true })).json;
  assert.deepEqual([combined.same, combined.only_here, combined.only_there, combined.different], [false, ['gamma'], ['beta'], ['alpha']]);
  assert.equal(combined.saved.removed, 1);
});

test('SCHEMA_SNAPSHOT_MAX rejects zero, negative, fractional, and non-numeric values', () => {
  const opsUrl = new URL('../src/toolkit/operations.js', import.meta.url).href;
  const dir = fileURLToPath(new URL('..', import.meta.url));
  for (const bad of ['0', '-1', '1.5', 'abc']) {
    const r = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `await import(${JSON.stringify(opsUrl)})`],
      {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, DATABASE_URL, SCHEMA_SNAPSHOT_DIR: '', SCHEMA_SNAPSHOT_MAX: bad },
        timeout: 15000,
      },
    );
    assert.equal(r.status, 1, `SCHEMA_SNAPSHOT_MAX=${bad} should stop the server`);
    assert.match(r.stderr, /SCHEMA_SNAPSHOT_MAX must be/);
  }
});
