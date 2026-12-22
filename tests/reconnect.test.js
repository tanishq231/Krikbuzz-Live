import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createApp } from '../server/src/app.js';
import { BallStore } from '../server/src/simulator/store.js';
import { attachHub } from '../server/src/realtime/hub.js';

test('reconnect replays missed deliveries before live ones', async () => {
  const store = new BallStore();
  const server = createApp(store);
  const hub = attachHub(server, store);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let socket;
  try {
    for (let i = 0; i < 3; i++) store.append({ runs: 1 });
    const received = new Promise((resolve, reject) => {
      socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?matchId=demo&since=1`);
      const seqs = [];
      const timeout = setTimeout(() => reject(new Error('Replay timed out')), 2000);
      socket.on('error', error => { clearTimeout(timeout); reject(error); });
      socket.on('message', data => {
        seqs.push(JSON.parse(data.toString()).seq);
        if (seqs.length === 3) { clearTimeout(timeout); resolve(seqs); }
      });
      socket.on('open', () => hub.publish(store.append({ runs: 4 })));
    });
    assert.deepEqual(await received, [2, 3, 4]);
  } finally {
    socket?.terminate();
    hub.close();
    await new Promise(resolve => server.close(resolve));
    store.close();
  }
});
