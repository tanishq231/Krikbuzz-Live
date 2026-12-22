import test from 'node:test';
import assert from 'node:assert/strict';
import { BallStore } from '../server/src/simulator/store.js';
import { answerQuestion, inningsSummary, locallyAbusive } from '../server/src/ai/grounding.js';
import { createCommentaryProvider } from '../server/src/ai/commentary.js';

test('answers use stored runs and refuse unsupported questions', () => {
  const store = new BallStore();
  try {
    store.append({ runs: 4 });
    store.append({ runs: 2 });
    assert.match(answerQuestion(store, 'demo', 'What is the score?').answer, /6\/0/);
    assert.match(answerQuestion(store, 'demo', 'Who is the top scorer?').answer, /6 runs/);
    assert.equal(answerQuestion(store, 'demo', 'Who will win tomorrow?').answer, "The match data can't answer that.");
  } finally { store.close(); }
});

test('summary and moderation work without AI', async () => {
  const store = new BallStore();
  try {
    let ball;
    for (let i = 0; i < 10; i++) ball = store.append({ isWicket: true });
    assert.equal(inningsSummary(store, 'demo', ball).highlights.length, 3);
    assert.equal(locallyAbusive('bhenchod'), true);
    assert.equal(store.features.chat({ id: '1', name: 'Maya' }, 'demo', 'shit').status, 422);
    assert.equal(await createCommentaryProvider({ key: '' })(ball), null);
  } finally { store.close(); }
});
