import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/src/app.js';
import { createAuth } from '../server/src/auth/auth.js';
import { pointsFor, bucketFor } from '../server/src/predictions/features.js';
import { BallStore } from '../server/src/simulator/store.js';

const fan = { id: 'f1', name: 'Priya' };
const allOut = store => { for (let i = 0; i < 10; i++) store.append({ isWicket: true }); };
const pick = (store, slot) => store.features.predict(fan, 'demo', slot.innings, slot.over, '0-5').status;

test('an over locks at its first delivery, even a wide', () => {
  const store = new BallStore();
  const first = store.features.nextSlot('demo');
  assert.deepEqual(first, { round: 1, innings: 1, over: 1 });
  store.append({ extraType: 'wide' });
  assert.equal(pick(store, first), 409);
  assert.equal(store.features.nextSlot('demo').over, 2);
  store.close();
});

test('innings transition opens innings 2 and voids the unplayed over', () => {
  const store = new BallStore();
  // Nine wickets leave over 2 in progress, so over 3 is open. The tenth ends the innings first.
  for (let i = 0; i < 9; i++) store.append({ isWicket: true });
  assert.equal(pick(store, { innings: 1, over: 3 }), 201);
  store.append({ isWicket: true });
  assert.deepEqual(store.features.nextSlot('demo'), { round: 1, innings: 2, over: 1 });
  assert.equal(store.features.history(fan.id, 'demo').picks[0].status, 'void');
  store.close();
});

test('round rollover saves the pick under the new round and scores it', () => {
  const store = new BallStore();
  allOut(store);
  allOut(store);
  const slot = store.features.nextSlot('demo');
  assert.deepEqual(slot, { round: 2, innings: 1, over: 1 });
  assert.equal(pick(store, slot), 201);
  assert.equal(pick(store, slot), 409);
  for (let i = 0; i < 6; i++) store.append({});
  const { picks, total } = store.features.history(fan.id, 'demo');
  assert.deepEqual([picks[0].round, picks[0].status, picks[0].runs, picks[0].points, total], [2, 'scored', 0, 10, 10]);
  store.close();
});

test('bucket edges and points', () => {
  assert.deepEqual([0, 5, 6, 10, 11].map(bucketFor), ['0-5', '0-5', '6-10', '6-10', '11+']);
  assert.deepEqual(['0-5', '6-10', '11+'].map(actual => pointsFor('0-5', actual)), [10, 3, 0]);
});

test('extras lock but do not complete an over', () => {
  const store = new BallStore();
  const over2 = { innings: 1, over: 2 };
  store.append({ extraType: 'no-ball' });
  assert.equal(pick(store, { innings: 1, over: 1 }), 409);
  assert.equal(pick(store, over2), 201);
  assert.equal(pick(store, over2), 409);
  for (let i = 0; i < 5; i++) store.append({});
  store.append({ extraType: 'wide' });
  assert.equal(store.features.history(fan.id, 'demo').picks[0].status, 'pending');
  store.append({});
  assert.equal(store.features.nextSlot('demo').over, 2);
  store.close();
});

test('points and history stay with their match; overall adds them', () => {
  const store = new BallStore();
  for (const id of ['demo', 'aus-eng']) {
    assert.equal(store.features.predict(fan, id, 1, 1, '0-5', 1).status, 201);
    for (let i = 0; i < 6; i++) store.append({}, id);
  }
  assert.equal(store.features.leaderboard('demo')[0].points, 10);
  assert.equal(store.features.history(fan.id, 'demo').picks.length, 1);
  assert.equal(store.features.leaderboard(null)[0].points, 20);
  store.close();
});

test('HTTP: a stale round is refused and the original body still works', async () => {
  const store = new BallStore(), auth = createAuth(store.db);
  const server = createApp(store, { auth });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const { token } = auth.signup({ email: 'p@x.com', password: 'password-1', name: 'P' });
  const post = async body => (await fetch(`http://127.0.0.1:${server.address().port}/api/matches/demo/predictions`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) })).status;
  try {
    const body = { innings: 1, over: 1, bucket: '0-5' };
    assert.equal(await post({ ...body, round: 0 }), 409);
    assert.equal(await post({ ...body, round: '1' }), 400);
    assert.equal(await post(body), 201);
  } finally {
    await new Promise(done => server.close(done));
    store.close();
  }
});
