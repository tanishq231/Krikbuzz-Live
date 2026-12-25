import { createCommentaryProvider, createHighlightProvider } from './ai/commentary.js';
import { mkdirSync } from 'node:fs';
import { fixtures } from './scoring/cricket.js';
import { createAuth } from './auth/auth.js';
import { createApp } from './app.js';
import { BallStore } from './simulator/store.js';
import { startSimulator, createBowler } from './simulator/simulator.js';
import { attachHub } from './realtime/hub.js';
import { createCluster } from './realtime/cluster.js';
import { createPush } from './push/push.js';

mkdirSync('data', { recursive: true });
const store = new BallStore(process.env.BALL_DB_PATH || 'data/krikbuzz.sqlite',
  { keepMatches: Number(process.env.KEEP_MATCHES ?? 20) });
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32) throw new Error('Set JWT_SECRET to at least 32 random characters');
const auth = createAuth(store.db, { secret, admin: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } });
const push = createPush(store.db);
let hub, cluster, seeded = false;
const bowlers = {};
const publish = (message, id) => cluster.publish(message, id);
const server = createApp(store, { auth, publish, push, bowl: id => bowlers[id]() });
hub = attachHub(server, store);
// Only the instance that bowled a ball sends its wicket alert, so fans get it once.
const announce = (message, id) => {
  publish(message, id);
  if (message.type === 'ball') push.notify(id, message).catch(error => console.error('Push failed:', error.message));
};
// Other matches start part-way through, so the home page is never empty.
function seed() {
  if (seeded) return;
  seeded = true;
  Object.keys(fixtures).forEach((id, index) => {
    if (id !== 'demo' && !store.last(id)) for (let i = 0; i < index * 45; i++) createBowler(store, () => {}, undefined, id)();
  });
}
cluster = createCluster(store, { redisUrl: process.env.REDIS_URL, onLead: seed,
  deliver: (message, id) => hub.publish(message, id), catchUp: () => hub.catchUp(), watching: id => hub.watchers(id) });
for (const id of Object.keys(fixtures)) {
  // AI commentary only on the demo match, to protect the quota.
  bowlers[id] = id === 'demo'
    ? createBowler(store, announce, createCommentaryProvider({ wanted: () => hub.watchers(id) > 0 || cluster.watched(id) }), id, createHighlightProvider())
    : createBowler(store, announce, undefined, id);
}
const stops = Object.values(bowlers).map(bowl => startSimulator(() => { if (cluster.isLeader()) bowl(); }, Number(process.env.SIM_TICK_MS || 2500)));
const port = Number(process.env.PORT || 4000);
server.listen(port, () => console.log(`Krikbuzz Live API listening on port ${port}`));
function shutdown() {
  stops.forEach(stop => stop());
  cluster.close();
  hub.close();
  server.close(() => { store.close(); });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

