import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/src/app.js';
import { createAuth } from '../server/src/auth/auth.js';
import { BallStore } from '../server/src/simulator/store.js';

test('auth, roles and fan routes', async () => {
  const store = new BallStore();
  const auth = createAuth(store.db, { admin: { email: 'a@x.com', password: 'admin-pass-1' } });
  const server = createApp(store, { auth, moderate: async () => 'ok' });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const call = async (path, body, token) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, { method: 'POST',
      body: JSON.stringify(body), headers: token ? { Authorization: `Bearer ${token}` } : {} });
    return { status: res.status, ...await res.json() };
  };
  try {
    assert.equal((await call('matches/demo/ask', { question: 'score?' })).status, 200);
    const fan = await call('auth/signup', { email: 'f@x.com', password: 'fan-pass-1', name: 'Priya', role: 'admin' });
    assert.equal(fan.user.role, 'fan');
    assert.equal((await call('auth/login', { email: 'f@x.com', password: 'wrong-pass' })).status, 401);
    assert.equal((await call('matches/demo/chat', { text: 'hi' })).status, 401);
    assert.equal((await call('matches/demo/chat', { text: 'hi' }, fan.token + 'x')).status, 401);
    assert.equal((await call('matches/demo/simulate', {}, fan.token)).status, 403);
    const admin = await call('auth/login', { email: 'a@x.com', password: 'admin-pass-1' });
    assert.equal((await call('matches/demo/simulate', {}, admin.token)).status, 200);
    const pick = { innings: 1, over: 2, bucket: '6-10' };
    assert.equal((await call('matches/demo/predictions', pick, fan.token)).status, 201);
    assert.equal((await call('matches/demo/predictions', pick, fan.token)).status, 409);
    assert.match((await call('matches/demo/ask', { question: 'top scorer?' }, fan.token)).answer, /runs/);
    assert.equal((await call('matches/demo/chat', { text: 'What a shot' }, fan.token)).status, 201);
  } finally {
    await new Promise(done => server.close(done));
    store.close();
  }
});
