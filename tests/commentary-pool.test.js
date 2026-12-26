import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommentaryProvider } from '../server/src/ai/commentary.js';

const ball = (seq, extra = {}) => ({ seq, batter: 'Phil Salt', bowler: 'Jofra Archer', runs: 4, extras: 0, isWicket: false, ...extra });

test('one AI call serves many balls and unsupported lines are dropped', async t => {
  let calls = 0;
  const lines = { 4: ['{batter} finds the boundary off {bowler}.', 'What a fifty for {batter}.'], 0: ['A dot ball from {bowler}.'] };
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(lines) }] } }] }) };
  });
  const comment = createCommentaryProvider({ key: 'test' });
  const results = await Promise.all(Array.from({ length: 50 }, (_, seq) => comment(ball(seq))));
  assert.deepEqual([...new Set(results)], ['Phil Salt finds the boundary off Jofra Archer.']);
  assert.equal(await comment(ball(51, { runs: 0 })), 'A dot ball from Jofra Archer.');
  assert.equal(await comment(ball(52, { runs: 6 })), null);
  assert.equal(calls, 1);
});

test('a quota error is not retried on every ball', async t => {
  let calls = 0;
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async () => { calls++; return { ok: false, status: 429, json: async () => null }; });
  const comment = createCommentaryProvider({ key: 'test' });
  for (let seq = 0; seq < 20; seq++) assert.equal(await comment(ball(seq)), null);
  assert.equal(calls, 1);
});
