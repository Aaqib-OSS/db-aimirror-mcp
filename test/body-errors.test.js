import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

// These requests never reach the database, so no PostgreSQL is needed.
const KEY = 'test-key-not-secret';
const PORT = '24105';
const child = spawn(process.execPath, ['src/server.js'], {
  env: { ...process.env, ALLOW_WRITE: '', DATABASE_URL: 'postgres://127.0.0.1:1/none', MCP_API_KEY: KEY, PORT },
  stdio: 'ignore',
});
after(() => child.kill());

async function waitForHealth() {
  for (let i = 0; i < 300; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

function post(body) {
  return fetch(`http://127.0.0.1:${PORT}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'x-api-key': KEY },
    body,
  });
}

test('/mcp answers oversize and broken JSON with a JSON-RPC error', async () => {
  await waitForHealth();

  // 2.5 million characters: over the body limit.
  const big = await post(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'x', params: { sql: 'a'.repeat(2_500_000) } }));
  assert.match(big.headers.get('content-type') ?? '', /application\/json/);
  assert.equal(big.status, 413);
  assert.equal((await big.json()).jsonrpc, '2.0');

  const broken = await post('{"jsonrpc": "2.0", "id":');
  assert.match(broken.headers.get('content-type') ?? '', /application\/json/);
  assert.equal(broken.status, 400);
  const body = await broken.json();
  assert.equal(body.jsonrpc, '2.0');
  assert.ok(body.error);
});
