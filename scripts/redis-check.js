// Starts two real instances on one database and checks 50 fans split between them.
// Needs a running Redis: REDIS_URL=redis://localhost:6379 node scripts/redis-check.js
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';

const folder = mkdtempSync(join(tmpdir(), 'krikbuzz-'));
const ports = [4201, 4202];
const children = [], sockets = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function start(port) {
  const child = spawn(process.execPath, ['server/src/index.js'], {
    env: { ...process.env, PORT: String(port), BALL_DB_PATH: join(folder, 'db.sqlite'), SIM_TICK_MS: '500',
      AI_API_KEY: '', REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',
      JWT_SECRET: 'redis-check-only-secret-0123456789abcdef' },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  children.push(child);
  await new Promise((resolve, reject) => {
    child.stdout.on('data', data => { if (String(data).includes('listening')) resolve(); });
    child.once('exit', code => reject(Error(`Server exited: ${code}`)));
  });
}
function fan(port) {
  const got = new Map();
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
  sockets.push(socket);
  socket.on('message', data => {
    const m = JSON.parse(data);
    if (m.type !== 'ball') return;
    assert.ok(!got.has(m.seq), `ball ${m.seq} arrived twice`);
    assert.ok(!got.size || m.seq === [...got.keys()].at(-1) + 1, `gap or wrong order at ${m.seq}`);
    got.set(m.seq, Date.now());
  });
  return got;
}

try {
  for (const port of ports) await start(port);
  const fans = Array.from({ length: 50 }, (_, i) => fan(ports[i % 2]));
  await wait(4000);
  const common = [...fans[0].keys()].filter(seq => seq > 1 && fans.every(f => f.has(seq)));
  assert.ok(common.length >= 5, 'fans on both instances should receive live balls');
  const spread = Math.max(...common.map(seq => {
    const times = fans.map(f => f.get(seq));
    return Math.max(...times) - Math.min(...times);
  }));
  assert.ok(spread < 1000, `slowest fan was ${spread} ms behind`);
  console.log(`50 fans on 2 instances: ${common.length} balls each, in order, at most ${spread} ms apart`);

  // Stop the leader. The other instance must take over.
  const before = Math.max(...fans[1].keys());
  children[0].kill('SIGKILL');
  await wait(8000);
  const after = Math.max(...fans[1].keys());
  assert.ok(after > before + 2, 'the follower did not take over');
  console.log(`Leader killed: follower took over, balls ${before} to ${after}`);
} finally {
  sockets.forEach(s => s.terminate());
  children.forEach(c => c.kill('SIGKILL'));
  rmSync(folder, { recursive: true, force: true });
}
