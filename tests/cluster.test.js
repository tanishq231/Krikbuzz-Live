import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createApp } from '../server/src/app.js';
import { BallStore } from '../server/src/simulator/store.js';
import { attachHub } from '../server/src/realtime/hub.js';

test('a repeated ball is sent once and a lost one is filled from the database', async () => {
  const store = new BallStore();
  const server = createApp(store);
  const hub = attachHub(server, store);
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?matchId=demo&since=0`);
  const seqs = [];
  const settle = () => new Promise(done => setTimeout(done, 100));
  socket.on('message', data => seqs.push(JSON.parse(data).seq));
  try {
    await new Promise(done => socket.on('open', done));
    await settle();
    const first = store.append({ runs: 1 });
    hub.publish(first);
    hub.publish(first);
    store.append({ runs: 2 }); // this message never arrives
    hub.publish(store.append({ runs: 4 }));
    await settle();
    assert.deepEqual(seqs, [1, 2, 3]);
    store.append({ runs: 6 });
    hub.catchUp();
    await settle();
    assert.deepEqual(seqs, [1, 2, 3, 4]);
  } finally {
    socket.terminate();
    hub.close();
    await new Promise(done => server.close(done));
    store.close();
  }
});
