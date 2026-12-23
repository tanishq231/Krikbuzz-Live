import test from 'node:test';
import assert from 'node:assert/strict';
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
