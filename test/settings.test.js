import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const src = (file) => new URL(`../${file}`, import.meta.url);
const UNSET = { MAX_ROWS: '', MAX_QUERY_COST: '', STATEMENT_TIMEOUT_MS: '', SESSION_IDLE_MINUTES: '', MASK_PII: '' };
const env = (extra) => ({ ...process.env, ...UNSET, DATABASE_URL: 'postgres://user:pass@127.0.0.1:1/none', ...extra });
const run = (args, extra) => spawnSync(process.execPath, args, { env: env(extra), input: '', encoding: 'utf8', timeout: 15000 });
// Loads one module in its own process and prints the value it exports as MASK_PII.
const importModule = (file, extra) => run(['--input-type=module', '-e',
  `const m = await import(${JSON.stringify(src(file).href)}); console.log(String(m.MASK_PII ?? ''));`], extra);

test('settings: a number that cannot be read stops the server, and TRUE turns on MASK_PII', () => {
  const cases = [
    ['src/db.js', 'MAX_ROWS', '1,000'],
    ['src/db.js', 'STATEMENT_TIMEOUT_MS', '30s'],
    ['src/safety/cost.js', 'MAX_QUERY_COST', '1,000'],
  ];
  for (const [file, name, value] of cases) {
    const r = importModule(file, { [name]: value });
    assert.equal(r.status, 1, `${name}=${value} in ${file} should stop the server`);
    assert.match(r.stderr, new RegExp(`${name} must be`), `${name}=${value} should be named in the message`);
  }

  const idle = run([src('src/server.js').pathname, '--stdio'], { SESSION_IDLE_MINUTES: 'an hour' });
  assert.equal(idle.status, 1, 'SESSION_IDLE_MINUTES=an hour should stop the server');
  assert.match(idle.stderr, /SESSION_IDLE_MINUTES must be/);

  const upper = importModule('src/safety/instrument.js', { MASK_PII: 'TRUE' });
  assert.equal(upper.status, 0, upper.stderr);
  assert.equal(upper.stdout.trim(), 'true');

  const off = importModule('src/safety/instrument.js', { MASK_PII: 'false' });
  assert.equal(off.stdout.trim(), 'false');

  for (const [value, expected] of [['1', 'true'], ['yes', 'true'], ['0', 'false'], ['no', 'false']]) {
    const r = importModule('src/safety/instrument.js', { MASK_PII: value });
    assert.equal(r.status, 0, `MASK_PII=${value}: ${r.stderr}`);
    assert.equal(r.stdout.trim(), expected, `MASK_PII=${value}`);
  }

  const garbage = importModule('src/safety/instrument.js', { MASK_PII: 'maybe' });
  assert.equal(garbage.status, 1, 'MASK_PII=maybe should stop the server');
  assert.match(garbage.stderr, /MASK_PII must be/);

  const negative = importModule('src/db.js', { MAX_ROWS: '-1' });
  assert.equal(negative.status, 0, negative.stderr);
});
