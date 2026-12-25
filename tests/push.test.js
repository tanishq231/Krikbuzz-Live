import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import webpush from 'web-push';
import { createPush, validSubscription } from '../server/src/push/push.js';
import { createApp } from '../server/src/app.js';
import { createAuth } from '../server/src/auth/auth.js';
import { BallStore } from '../server/src/simulator/store.js';

const device = (name = 'one') => {
  const ecdh = createECDH('prime256v1');
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
    keys: { p256dh: ecdh.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') } };
};
const wicket = { isWicket: true, innings: 1, teams: ['India', 'Pakistan'], score: { runs: 40, wickets: 2 },
  batter: 'Sanju Samson', bowler: 'Abrar Ahmed' };

test('only real push services are accepted', () => {
  assert.equal(validSubscription(device()), true);
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://169.254.169.254/x',
    'https://fcm.googleapis.com.evil.test/x', 'https://fcm.googleapis.com:8443/x'])
    assert.equal(validSubscription({ ...device(), endpoint }), false, endpoint);
});

test('a wicket alerts subscribers once and forgets dead devices', async () => {
  const store = new BallStore();
  const sent = [];
  const push = createPush(store.db, { send: async (sub, body, options) => {
    // Builds the real encrypted request without sending it.
    webpush.generateRequestDetails(sub, body, options.vapidDetails ? { vapidDetails: options.vapidDetails } : {});
    if (sub.endpoint.endsWith('gone')) throw Object.assign(Error('gone'), { statusCode: 410 });
    sent.push(JSON.parse(body));
  } });
  push.subscribe('u1', 'demo', device('one'));
  push.subscribe('u2', 'demo', device('gone'));
  assert.equal(await push.notify('demo', { ...wicket, isWicket: false }), 0);
  assert.equal(await push.notify('demo', wicket, 100000), 2);
  assert.equal(await push.notify('demo', wicket, 101000), 0); // cooldown
  assert.equal(await push.notify('demo', wicket, 200000), 1); // dead device removed
  assert.equal(sent[0].title, 'Wicket! India 40/2');
  assert.equal(createPush(store.db).publicKey, push.publicKey); // keys survive a restart
  store.close();
});

test('alert routes need a login', async () => {
  const store = new BallStore();
  const auth = createAuth(store.db);
  const server = createApp(store, { auth });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const post = (body, token) => fetch(`${base}/matches/demo/push`, { method: 'POST', body: JSON.stringify(body),
    headers: token ? { Authorization: `Bearer ${token}` } : {} });
  try {
    assert.ok((await (await fetch(`${base}/push/key`)).json()).key);
    assert.equal((await post({ subscription: device() })).status, 401);
    const { token } = auth.signup({ email: 'f@x.com', password: 'fan-pass-1', name: 'Asha' });
    assert.equal((await post({ subscription: device() }, token)).status, 201);
    assert.equal((await post({ subscription: {} }, token)).status, 400);
    assert.equal((await post({ enabled: false, endpoint: device().endpoint }, token)).status, 200);
  } finally {
    await new Promise(done => server.close(done));
    store.close();
  }
});
