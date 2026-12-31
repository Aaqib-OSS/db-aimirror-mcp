import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { numberSetting } from '../setting.js';
import { QUESTIONS } from './questions.js';

export const NAME = 'Demo AI';
const MOST = Number(process.env.DEMO_VISITORS || 100); // questions at the same time
const PAUSE = Number(process.env.DEMO_PAUSE_MS || 1900);
const PER_MINUTE = Math.max(0, Math.floor(numberSetting('DEMO_PER_MINUTE', 20)));
const WINDOW_MS = 60_000;
const busy = new Set();
const recent = new Map(); // address -> question timestamps within the window
let lastSweep = 0;
const rest = (ms) => new Promise((r) => setTimeout(r, ms));

export const validVisitor = (v) => /^[0-9a-f]{8}$/.test(v ?? '');

function freshTimes(address, now) {
  const times = (recent.get(address) ?? []).filter((time) => now - time < WINDOW_MS);
  if (times.length) recent.set(address, times);
  else recent.delete(address);
  return times;
}

// Drop addresses whose questions have all aged out. This runs at most once per
// window, so a long-running demo does not keep old visitors forever.
function sweep(now) {
  if (now - lastSweep < WINDOW_MS) return;
  for (const address of [...recent.keys()]) freshTimes(address, now);
  lastSweep = now;
}

// Asks through a real MCP connection, so the mirror sees what it always sees.
export async function askDemo(createMcpServer, number, visitor, address = 'unknown') {
  const question = Number.isInteger(number) ? QUESTIONS[number] : undefined;
  if (!question || !validVisitor(visitor)) return { status: 400, error: 'That is not one of the questions.' };

  const clientAddress = address || 'unknown';
  const now = Date.now();
  sweep(now);
  const times = freshTimes(clientAddress, now);
  if (times.length >= PER_MINUTE) {
    return { status: 429, error: 'That was quick. Try again in a minute.' };
  }
  if (busy.has(visitor)) return { status: 429, error: 'One question at a time, please.' };
  if (busy.size >= MOST) return { status: 503, error: 'Many people are trying this right now. Try again in a moment.' };
  busy.add(visitor);
  recent.set(clientAddress, [...times, now]);
  const client = new Client({ name: NAME, version: '1' });
  try {
    const [near, far] = InMemoryTransport.createLinkedPair();
    far.sessionId = visitor;
    await createMcpServer().connect(far);
    await client.connect(near);
    const results = [];
    for (const { tool, args, why, stops } of question.steps) {
      const r = await client.callTool({ name: tool, arguments: { ...args, why } });
      if (Boolean(r.isError) !== Boolean(stops)) throw new Error(`demo step failed: ${r.content[0].text}`);
      results.push(r.isError ? undefined : JSON.parse(r.content[0].text).rows);
      await rest(PAUSE);
    }
    return { status: 200, answer: question.answer(results) };
  } finally {
    busy.delete(visitor);
    await client.close().catch(() => {});
  }
}
