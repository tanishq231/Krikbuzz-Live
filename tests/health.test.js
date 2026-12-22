import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/src/app.js';
import { BallStore } from '../server/src/simulator/store.js';

test('health and ordered replay endpoints', async () => {
  const store = new BallStore();
  const server = createApp(store);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.deepEqual(await (await fetch(base + '/api/health')).json(), { status: 'ok' });
    store.append({ runs: 4 });
    store.append({ extraType: 'wide' });
    store.append({ runs: 1 });
    const result = await (await fetch(base + '/api/matches/demo/balls?since=1')).json();
    assert.deepEqual(result.balls.map(ball => ball.seq), [2, 3]);
    assert.equal((await fetch(base + '/api/matches/missing/balls')).status, 404);
    assert.equal((await fetch(base + '/api/matches/demo/balls?since=-1')).status, 400);
  } finally {
    await new Promise(resolve => server.close(resolve));
    store.close();
  }
});
