import { createCommentaryProvider } from './ai/commentary.js';
import { mkdirSync } from 'node:fs';
import { fixtures } from './scoring/cricket.js';
import { createAuth } from './auth/auth.js';
import { createApp } from './app.js';
import { BallStore } from './simulator/store.js';
import { startSimulator, createBowler, randomDelivery } from './simulator/simulator.js';
import { attachHub } from './realtime/hub.js';

mkdirSync('data', { recursive: true });
const store = new BallStore(process.env.BALL_DB_PATH || 'data/krikbuzz.sqlite');
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32) throw new Error('Set JWT_SECRET to at least 32 random characters');
const auth = createAuth(store.db, { secret, admin: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } });
let hub;
const bowlers = {};
const publish = (message, id) => hub.publish(message, id);
const server = createApp(store, { auth, publish, bowl: id => bowlers[id]() });
hub = attachHub(server, store);
Object.keys(fixtures).forEach((id, index) => {
  // Other matches start part-way through, so the home page is never empty.
  if (id !== 'demo' && !store.last(id)) for (let i = 0; i < index * 45; i++) store.append(randomDelivery(), id);
  // AI commentary only on the demo match, to protect the quota.
  bowlers[id] = createBowler(store, publish, id === 'demo' ? createCommentaryProvider() : undefined, id);
});
const stops = Object.values(bowlers).map(bowl => startSimulator(bowl, Number(process.env.SIM_TICK_MS || 2500)));
const port = Number(process.env.PORT || 4000);
server.listen(port, () => console.log(`Krikbuzz Live API listening on port ${port}`));
function shutdown() {
  stops.forEach(stop => stop());
  hub.close();
  server.close(() => { store.close(); });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

