import test from 'node:test';
import assert from 'node:assert/strict';
import { BallStore } from '../server/src/simulator/store.js';
import { scorecardFor } from '../server/src/scoring/scorecard.js';

test('scorecards retain both innings, batting, bowling and results across rounds', () => {
  const store = new BallStore();
  try {
    store.append({ runs: 4 });
    store.append({ extraType: 'wide' });
    for (let i = 0; i < 10; i++) store.append({ isWicket: true });
    store.append({ runs: 6 });
    const card = scorecardFor(store, 'demo');
    assert.equal(card.innings.length, 2);
    assert.deepEqual(card.innings[0].score, { runs: 5, wickets: 10 });
    assert.equal(card.innings[0].batting[0].runs, 4);
    assert.equal(card.innings[0].extras, 1);
    assert.equal(card.innings[0].bowling.reduce((n,b) => n + b.runs, 0), 5);
    assert.equal(card.result, 'Pakistan won by 10 wickets');
    store.append({});
    assert.equal(scorecardFor(store, 'demo', 1).result, 'Pakistan won by 10 wickets');
    assert.equal(scorecardFor(store, 'demo').round, 2);
  } finally { store.close(); }
});
