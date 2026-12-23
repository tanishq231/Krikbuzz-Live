import { createCommentaryProvider } from './ai/commentary.js';
import { mkdirSync } from 'node:fs';
import { createAuth } from './auth/auth.js';
import { createApp } from './app.js';
import { BallStore } from './simulator/store.js';
import { startSimulator, createBowler } from './simulator/simulator.js';
import { attachHub } from './realtime/hub.js';

mkdirSync('data', { recursive: true });
const store = new BallStore(process.env.BALL_DB_PATH || 'data/krikbuzz.sqlite');
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32) throw new Error('Set JWT_SECRET to at least 32 random characters');
const auth = createAuth(store.db, { secret, admin: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } });
let hub, bowl;
const publish = message => hub.publish(message);
const server = createApp(store, { auth, publish, bowl: () => bowl() });
hub = attachHub(server, store);
bowl = createBowler(store, publish, createCommentaryProvider());
const stop = startSimulator(bowl, Number(process.env.SIM_TICK_MS || 2500));
const port = Number(process.env.PORT || 4000);
server.listen(port, () => console.log(`Krikbuzz Live API listening on port ${port}`));
function shutdown() {
  stop();
  hub.close();
  server.close(() => { store.close(); });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

