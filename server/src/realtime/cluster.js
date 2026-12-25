// Runs the match centre on more than one instance. All instances share one SQLite file
// (the source of truth) and use Redis pub/sub only to pass live messages to each other.
import { randomUUID } from 'node:crypto';
import { createClient } from 'redis';

const CHANNEL = 'krikbuzz:feed';
const LEASE_MS = 5000;

export function createCluster(store, { redisUrl, deliver, catchUp = () => {}, watching = () => 0, onLead = () => {} }) {
  // Without Redis this is a single instance: it always bowls and delivers locally.
  if (!redisUrl) {
    onLead();
    return { publish: deliver, isLeader: () => true, watched: () => false, close: async () => {} };
  }
  const db = store.db;
  db.exec(`CREATE TABLE IF NOT EXISTS leases (name TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  db.prepare("INSERT OR IGNORE INTO settings VALUES ('db_id', ?)").run(randomUUID());
  const dbId = db.prepare("SELECT value FROM settings WHERE key = 'db_id'").get().value;
  const me = randomUUID();

  // The lease lives in the database, so a Redis outage can never stop the simulator.
  const take = db.prepare(`INSERT INTO leases VALUES (?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET owner = excluded.owner, expires = excluded.expires
    WHERE leases.owner = excluded.owner OR leases.expires < ?`);
  let leader = false;
  function elect() {
    const now = Date.now();
    const won = take.run('simulator', me, now + LEASE_MS, now).changes > 0;
    if (won !== leader) console.log(`Cluster: this instance is now ${won ? 'the leader (bowling)' : 'a follower'}`);
    leader = won;
    if (won) onLead();
  }

  const pub = createClient({ url: redisUrl, disableOfflineQueue: true });
  const sub = createClient({ url: redisUrl });
  let warned = false, closed = false, foreign = false;
  for (const client of [pub, sub]) {
    client.on('error', error => {
      if (!warned && !closed) console.warn(`Redis unavailable, reading new balls from the database: ${error.message || error.code}`);
      warned = true;
    });
    client.on('ready', () => { warned = false; });
  }
  pub.connect().catch(() => {});
  sub.connect().then(() => sub.subscribe(CHANNEL, raw => {
    try {
      const { from, database, matchId, message } = JSON.parse(raw);
      if (from === me) return;
      if (database !== dbId) {
        if (!foreign) console.warn('Cluster: ignoring an instance that uses a different database');
        foreign = true;
        return;
      }
      deliver(message, matchId);
    } catch (error) { console.error('Cluster message failed:', error.message); }
  })).catch(error => { if (!closed) console.error('Redis subscribe failed:', error.message); });

  elect();
  const timer = setInterval(() => {
    try {
      elect();
      // Tell the leader that fans are watching here, so it keeps writing AI commentary.
      if (!leader && watching('demo') > 0) db.prepare('INSERT OR REPLACE INTO leases VALUES (?, ?, ?)')
        .run('watching:demo', me, Date.now() + LEASE_MS);
      if (!sub.isReady) catchUp();
    } catch (error) { console.error('Cluster tick failed:', error.message); }
  }, 1000);

  return {
    publish(message, matchId = 'demo') {
      deliver(message, matchId);
      if (pub.isReady) pub.publish(CHANNEL, JSON.stringify({ from: me, database: dbId, matchId, message })).catch(() => {});
    },
    isLeader: () => leader,
    watched: matchId => !!db.prepare('SELECT 1 FROM leases WHERE name = ? AND expires > ?').get(`watching:${matchId}`, Date.now()),
    async close() {
      closed = true;
      clearInterval(timer);
      // Hand over at once instead of waiting for the lease to run out.
      db.prepare('DELETE FROM leases WHERE name = ? AND owner = ?').run('simulator', me);
      leader = false;
      await Promise.allSettled([pub.disconnect(), sub.disconnect()]);
    }
  };
}
