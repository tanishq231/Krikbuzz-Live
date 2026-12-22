import test from 'node:test';
import assert from 'node:assert/strict';
import { BallStore } from '../server/src/simulator/store.js';
import { submitModeratedChat, createModerationProvider } from '../server/src/ai/moderation.js';

test('moderation blocks abuse and publishes accepted chat', async () => {
  const store = new BallStore();
  const user = { id: '1', name: 'Maya' };
  const published = [];
  try {
    assert.equal((await submitModeratedChat(store.features, user, 'demo', 'hello', async () => 'abuse')).status, 422);
    assert.equal((await submitModeratedChat(store.features, user, 'demo', 'shit', async () => 'ok')).status, 422);
    assert.equal((await submitModeratedChat(store.features, user, 'demo', 'Nice shot', async () => 'ok', m => published.push(m))).status, 201);
    assert.equal(published[0].type, 'chat');
    assert.equal(await createModerationProvider({ key: '' })('Nice shot'), 'unavailable');
    assert.equal((await submitModeratedChat(store.features, user, 'demo', 'Good over', async () => { throw Error(); })).status, 201);
  } finally { store.close(); }
});
