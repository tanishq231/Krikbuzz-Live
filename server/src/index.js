import { createCommentaryProvider } from './ai/commentary.js';
import { mkdirSync } from 'node:fs';
import { createApp } from './app.js';
import { BallStore } from './simulator/store.js';
import { startSimulator } from './simulator/simulator.js';
import { attachHub } from './realtime/hub.js';

mkdirSync('data', { recursive: true });
const store = new BallStore(process.env.BALL_DB_PATH || 'data/krikbuzz.sqlite');
const server = createApp(store);
const hub = attachHub(server, store);
const stop = startSimulator(store, ball => hub.publish(ball), Number(process.env.SIM_TICK_MS || 2500), createCommentaryProvider());
const port = Number(process.env.PORT || 4000);
server.listen(port, () => console.log(`Krikbuzz Live API listening on port ${port}`));
function shutdown() {
  stop();
  hub.close();
  server.close(() => { store.close(); });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

