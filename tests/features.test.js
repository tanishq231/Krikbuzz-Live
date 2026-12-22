import test from 'node:test';
import assert from 'node:assert/strict';
import { BallStore } from '../server/src/simulator/store.js';
import { pointsFor } from '../server/src/predictions/features.js';

test('bucket points', () => {
  assert.equal(pointsFor('0-5', '0-5'), 10);
  assert.equal(pointsFor('0-5', '6-10'), 3);
  assert.equal(pointsFor('0-5', '11+'), 0);
});

test('picks lock at first delivery, duplicates fail and over settles', () => {
  const store = new BallStore();
  const fan = { id: '1', name: 'Maya' };
  try {
    assert.equal(store.features.predict(fan, 'demo', 1, 1, '6-10').status, 201);
    assert.equal(store.features.predict(fan, 'demo', 1, 1, '0-5').status, 409);
    store.append({ extraType: 'wide' });
    assert.equal(store.features.predict({ id: '2', name: 'Raj' }, 'demo', 1, 1, '0-5').status, 409);
    for (let i = 0; i < 6; i++) store.append({ runs: 1 });
    assert.deepEqual(store.features.leaderboard('demo'), [{ name: 'Maya', points: 10, rank: 1 }]);
    assert.equal(store.features.predict(fan, 'demo', 1, 2, '0-5').status, 201);
  } finally { store.close(); }
});

test('chat allows five messages per rolling ten seconds', () => {
  const store = new BallStore();
  const fan = { id: '1', name: 'Maya' };
  try {
    for (let i = 0; i < 5; i++) assert.equal(store.features.chat(fan, 'demo', 'Hello', 10000 + i).status, 201);
    assert.equal(store.features.chat(fan, 'demo', 'Again', 10005).status, 429);
    assert.equal(store.features.chat(fan, 'demo', 'Later', 20000).status, 201);
    assert.equal(store.features.chat(fan, 'demo', '   ').status, 400);
  } finally { store.close(); }
});
