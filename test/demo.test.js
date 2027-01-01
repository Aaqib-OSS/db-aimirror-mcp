import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';

const sqlite = await import('node:sqlite').catch(() => undefined);
const skip = sqlite ? false : 'needs Node.js 22.13 or later';
const PORT = 3985;
const at = `http://127.0.0.1:${PORT}`;
const askAt = async (base, question, visitor, headers = {}) => {
  const res = await fetch(`${base}/mirror/ask`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ question, visitor }) });
  return { status: res.status, ...(await res.json()) };
};
const ask = (question, visitor, headers) => askAt(at, question, visitor, headers);
async function waitFor(base) {
  for (let i = 0; i < 300; i++) {
    try { await fetch(`${base}/health`); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error(`server at ${base} did not start`);
}
async function steps(visitor) {
  const stop = new AbortController();
  const res = await fetch(`${at}/mirror/steps?visitor=${visitor}`, { signal: stop.signal });
  const { value } = await res.body.getReader().read();
  stop.abort();
  return new TextDecoder().decode(value).split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

let server;
before(async () => {
  if (skip) return;
  // Settings for a real database must have no effect.
  server = spawn('node', ['src/server.js', '--demo'], { env: { ...process.env, DATABASE_URL: 'postgres://real.invalid/db', SOURCES: 'x=sqlite:///real.db', ALLOW_WRITE: 'true', MCP_API_KEY: '', PORT: String(PORT), DEMO_PAUSE_MS: '10', DEMO_PROXIES: '1' }, stdio: 'ignore' });
  await waitFor(at);
});
after(() => server?.kill());

test('demo: opens without a key and shows only the invented shop', { skip }, async () => {
  const graph = await (await fetch(`${at}/mirror/graph`)).json();
  assert.equal(graph.demo.length, 4);
  assert.ok(graph.tables.length === 11 && graph.tables.every((t) => t.id.startsWith('main:')));
  assert.equal((await fetch(`${at}/mcp`, { method: 'POST' })).status, 401, 'agents still need a key');
});

test('demo: the first page is the hall, and everything it needs is there', { skip }, async () => {
  const page = await fetch(`${at}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  const html = await page.text();
  const css = await (await fetch(`${at}/hall/hall.css`)).text();
  const js = await (await fetch(`${at}/hall/hall.js`)).text();
  const glass = [...js.matchAll(/'((?:db|ssh)\d)'/g)].map((m) => `hall/${m[1]}.jpg`);
  assert.equal(glass.length, 10);
  const files = [...html.matchAll(/(?:src|href)="(hall\/[^"]+)"/g), ...css.matchAll(/url\(()([^)]+)\)/g)].map((m) => m[1] || `hall/${m[2]}`);
  for (const file of [...new Set([...files, ...glass, 'hall/ssh.html', 'hall/share.jpg', 'mirror/wolf.js', 'mirror/'])]) {
    assert.equal((await fetch(`${at}/${file}`)).status, 200, file);
  }
  const simulation = await fetch(`${at}/hall/ssh.html`);
  assert.match(simulation.headers.get('content-security-policy'), /default-src 'none'.*frame-ancestors 'self'/);
});

test('demo: every question is answered from real results', { skip }, async () => {
  const [refunds, best, restock, remove] = await Promise.all([0, 1, 2, 3].map((n) => ask(n, `0000000${n}`)));
  assert.match(refunds.answer, /Travel umbrella.*handle broke.*Cloudcover/);
  assert.match(best.answer, /is number one, with \$[\d,]+ over \d+ orders/);
  assert.match(restock.answer, /Trail bottle/);
  const [, left, before] = remove.answer.match(/all (\d+) of the (\d+)/);
  assert.equal(left, before);
});

test('demo: visitors do not see each other’s steps', { skip }, async () => {
  const mine = await steps('00000003');
  assert.deepEqual([...new Set(mine.map((s) => s.session))], ['00000003']);
  assert.ok(mine.some((s) => s.state === 'stopped'));
});

test('demo: only the prepared questions, one at a time', { skip }, async () => {
  assert.equal((await ask(9, '0000000a')).status, 400);
  assert.equal((await ask('__proto__', '0000000a')).status, 400);
  assert.equal((await ask(0, 'not a visitor')).status, 400);
  const both = await Promise.all([ask(0, '0000000b'), ask(0, '0000000b')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 429]);
});

test('demo: many visitors at once all get an answer', { skip }, async () => {
  const all = await Promise.all(Array.from({ length: 60 }, (_, i) => ask(i % 4, (0xc000 + i).toString(16).padStart(8, '0'), { 'x-forwarded-for': `198.51.100.${i + 1}` })));
  assert.deepEqual([...new Set(all.map((r) => r.status))], [200]);
});

test('demo: one address can ask 20 questions a minute, another address is not affected', { skip }, async () => {
  const address = '203.0.113.10';
  const visitor = (i) => (0xe000 + i).toString(16).padStart(8, '0');
  const accepted = [];
  for (let i = 0; i < 20; i++) accepted.push(await ask(2, visitor(i), { 'x-forwarded-for': address }));
  assert.deepEqual([...new Set(accepted.map((r) => r.status))], [200]);

  const limited = await ask(2, visitor(20), { 'x-forwarded-for': address });
  assert.equal(limited.status, 429);
  assert.match(limited.error, /That was quick\. Try again in a minute\./);

  const other = await ask(2, visitor(21), { 'x-forwarded-for': '203.0.113.11' });
  assert.equal(other.status, 200);
});

test('demo: a false X-Forwarded-For does not bypass the limit', { skip }, async () => {
  const port = PORT + 10;
  const base = `http://127.0.0.1:${port}`;
  const fake = spawn('node', ['src/server.js', '--demo'], { env: { ...process.env, DEMO_PER_MINUTE: '2', DEMO_PROXIES: '', DEMO_PAUSE_MS: '10', PORT: String(port) }, stdio: 'ignore' });
  try {
    await waitFor(base);
    const results = [];
    for (let i = 0; i < 3; i++) {
      results.push(await askAt(base, 2, (0xf000 + i).toString(16).padStart(8, '0'), { 'x-forwarded-for': `198.51.100.${i + 1}` }));
    }
    assert.deepEqual(results.map((r) => r.status), [200, 200, 429]);
    assert.match(results[2].error, /Try again in a minute/);
  } finally {
    if (fake.exitCode === null) {
      fake.kill();
      await new Promise((resolve) => fake.once('exit', resolve));
    }
  }
});

test('a port that is taken: says so and exits with 1', { skip }, () => {
  const r = spawnSync(process.execPath, ['src/server.js', '--demo'], { env: { ...process.env, PORT: String(PORT) }, encoding: 'utf8', timeout: 10_000 });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, new RegExp(`Port ${PORT} is already in use.*PORT=${PORT + 1}`));
  assert.doesNotMatch(r.stdout, /listening/);
});
