import assert from 'node:assert/strict';
import { createApp } from '../server/src/app.js';
import { BallStore } from '../server/src/simulator/store.js';
import { attachHub } from '../server/src/realtime/hub.js';

const store = new BallStore();
const server = createApp(store);
const hub = attachHub(server, store);
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `ws://127.0.0.1:${server.address().port}/ws?matchId=demo&since=0`;
const sockets = [];
const received = [];
const opened = [];
try {
  for (let i = 0; i < 50; i++) {
    const socket = new WebSocket(url);
    sockets.push(socket);
    received.push(new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Delivery timed out')), 1000);
      socket.addEventListener('message', event => {
        clearTimeout(timeout);
        const ball = JSON.parse(event.data);
        assert.equal(ball.seq, 1);
        resolve(Date.now() - started);
      }, { once: true });
    }));
    opened.push(new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    }));
  }
  await Promise.all(opened);
  let started = Date.now();
  hub.publish(store.append({ runs: 4 }));
  const delays = await Promise.all(received);
  assert.ok(delays.every(delay => delay < 1000));
  console.log(`50 clients received ball in at most ${Math.max(...delays)} ms`);
} finally {
  for (const socket of sockets) socket.close();
  hub.close();
  await new Promise(resolve => server.close(resolve));
  store.close();
}
