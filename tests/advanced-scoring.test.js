import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, applyDelivery } from '../server/src/scoring/cricket.js';
import { BallStore } from '../server/src/simulator/store.js';
import { scorecardFor } from '../server/src/scoring/scorecard.js';
import { createHighlightProvider } from '../server/src/ai/commentary.js';

test('no-ball carries a free hit through wides', () => {
  let state = applyDelivery(initialState(), { extraType: 'no-ball' }).state;
  assert.equal(state.freeHit, true);
  state = applyDelivery(state, { extraType: 'wide' }).state;
  assert.throws(() => applyDelivery(state, { isWicket: true }));
  state = applyDelivery(state, {}).state;
  assert.equal(state.freeHit, false);
  assert.equal(applyDelivery(state, { isWicket: true }).state.wickets, 1);
});

test('maiden and partnership figures come from deliveries', async () => {
  const store = new BallStore();
  try {
    for (let i = 0; i < 6; i++) store.append({});
    store.append({ runs: 4 });
    const innings = scorecardFor(store, 'demo').innings[0];
    assert.equal(innings.bowling[0].maidens, 1);
    assert.equal(innings.partnership, 4);
    assert.equal(innings.partnershipBalls, 7);
    assert.deepEqual(await createHighlightProvider({ key: '' })(['a','b','c','d']), ['a','b','c']);
  } finally { store.close(); }
});
