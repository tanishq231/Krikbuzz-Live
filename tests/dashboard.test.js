import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/src/app.js';
import { BallStore } from '../server/src/simulator/store.js';

test('dashboard and its assets are served', async () => {
  const store = new BallStore();
  const server = createApp(store);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const home = await fetch(base);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Match centre/);
    for (const path of ['/style.css', '/client.js', '/sw.js']) {
      assert.equal((await fetch(base + path)).status, 200);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
    store.close();
  }
});
