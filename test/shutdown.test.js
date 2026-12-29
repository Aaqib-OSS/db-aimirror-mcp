import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
if (!DATABASE_URL) throw new Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database.');

const KEY = 'test-key-not-secret';

// Port 0 makes the OS pick a port that is free now, so a process already on a fixed port cannot break the test.
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  test(`${signal} ends the HTTP server with exit code 0 after closing the database pool, even with an open /sse stream`, async () => {
    const PORT = await freePort();
    const child = spawn(process.execPath, ['src/server.js'], {
      env: { ...process.env, ALLOW_WRITE: '', DATABASE_URL, MCP_API_KEY: KEY, PORT: String(PORT), MIRROR: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    // 'close' comes after the output streams end, so `output` is complete when we read it.
    const exited = new Promise((resolve) => child.on('close', (code, sig) => resolve({ code, signal: sig })));
    let stream;
    try {
      for (let i = 0; i < 300; i++) {
        try { if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) break; } catch {}
        await new Promise((r) => setTimeout(r, 100));
      }
      stream = await fetch(`http://127.0.0.1:${PORT}/sse`, { headers: { 'x-api-key': KEY } });
      assert.equal(stream.status, 200);
      child.kill(signal);
      const result = await Promise.race([exited, new Promise((r) => setTimeout(() => r('still running'), 5000))]);
      assert.notEqual(result, 'still running', `server must exit within 5 s of ${signal}`);
      assert.equal(result.code, 0);
      assert.match(output, /Database pool closed\./, 'the pool must end itself; the 3 s force-exit timer must not be what ends the process');
    } finally {
      await stream?.body?.cancel().catch(() => {});
      child.kill('SIGKILL');
    }
  });
}
