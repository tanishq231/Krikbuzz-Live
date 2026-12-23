import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';

const port = 4199;
const child = spawn(process.execPath, ['server/src/index.js'], {
  env: { ...process.env, PORT: String(port), BALL_DB_PATH: ':memory:', SIM_TICK_MS: '250', JWT_SECRET: 'smoke-test-only-secret-0123456789abcdef' },
  stdio: ['ignore', 'pipe', 'pipe']
});
let socket;
try {
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('Startup timed out')), 5000);
    child.stdout.on('data', data => {
      if (data.toString().includes('listening')) { clearTimeout(timeout); resolve(); }
    });
    child.once('exit', code => { clearTimeout(timeout); reject(Error(`Server exited: ${code}`)); });
  });
  const base = `http://127.0.0.1:${port}`;
  assert.deepEqual(await (await fetch(base + '/api/health')).json(), { status: 'ok' });
  assert.match(await (await fetch(base)).text(), /Match centre/);
  const { matches } = await (await fetch(base + '/api/matches')).json();
  assert.equal(matches[0].teamA, 'India');
  assert.equal(matches[0].rosters[1].length, 11);
  await new Promise((resolve, reject) => {
    socket = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    const timeout = setTimeout(() => reject(Error('Ball timed out')), 3000);
    socket.once('error', error => { clearTimeout(timeout); reject(error); });
    socket.on('message', data => {
      const ball = JSON.parse(data.toString());
      if (ball.type === 'ball') { clearTimeout(timeout); assert.equal(ball.seq, 1); resolve(); }
    });
  });
  console.log('Fresh instance: health, dashboard, roster and live ball passed.');
} finally {
  socket?.terminate();
  child.kill();
}
