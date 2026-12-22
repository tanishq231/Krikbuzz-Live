import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, applyDelivery, nextState } from '../server/src/scoring/cricket.js';
import { BallStore } from '../server/src/simulator/store.js';

test('extras do not count as legal balls and an over swaps strike', () => {
  let state = initialState();
  state = applyDelivery(state, { extraType: 'wide' }).state;
  assert.equal(state.runs, 1);
  assert.equal(state.legal, 0);
  state = applyDelivery(state, { extraType: 'no-ball', runs: 4 }).state;
  assert.equal(state.runs, 6);
  for (let i = 0; i < 6; i++) state = applyDelivery(state, {}).state;
  assert.equal(state.legal, 6);
  assert.equal(state.striker, 1);
});

test('innings end and rounds preserve sequence', () => {
  const store = new BallStore();
  try {
    for (let i = 0; i < 10; i++) store.append({ isWicket: true });
    assert.equal(store.state().finished, true);
    assert.equal(nextState(store.state()).target, 1);
    const chase = store.append({ runs: 1 });
    assert.equal(chase.innings, 2);
    assert.equal(chase.inningsEnded, true);
    const next = store.append({});
    assert.equal(next.round, 2);
    assert.equal(next.seq, 12);
  } finally { store.close(); }
});

test('odd runs rotate strike', () => {
  assert.equal(applyDelivery(initialState(), { runs: 1 }).state.striker, 1);
});
