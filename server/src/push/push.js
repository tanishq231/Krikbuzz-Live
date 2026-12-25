// Web Push alerts for wickets.
import webpush from 'web-push';

// The server posts to the endpoint a browser gives it, so only real push services are allowed.
const hosts = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com|([a-z0-9-]+\.)*push\.apple\.com)$/;
const bytes = value => typeof value === 'string' && /^[A-Za-z0-9_-]+=*$/.test(value) ? Buffer.from(value, 'base64url').length : 0;

export function validSubscription(sub) {
  try {
    const url = new URL(sub.endpoint);
    return url.protocol === 'https:' && !url.port && hosts.test(url.hostname) && sub.endpoint.length <= 1000 &&
      bytes(sub.keys.p256dh) === 65 && bytes(sub.keys.auth) === 16;
  } catch { return false; }
}

export function createPush(db, { publicKey = process.env.VAPID_PUBLIC_KEY, privateKey = process.env.VAPID_PRIVATE_KEY,
  subject = process.env.VAPID_SUBJECT || `mailto:${process.env.ADMIN_EMAIL || 'admin@example.com'}`,
  send = webpush.sendNotification, cooldown = 30000 } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint TEXT NOT NULL, match_id TEXT NOT NULL,
      user_id TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (endpoint, match_id))`);
  if (!publicKey || !privateKey) {
    // Made once and saved, so subscriptions survive restarts without any setup.
    db.prepare("INSERT OR IGNORE INTO settings VALUES ('vapid', ?)").run(JSON.stringify(webpush.generateVAPIDKeys()));
    ({ publicKey, privateKey } = JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'vapid'").get().value));
  }
  const sentAt = new Map();
  const drop = db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?');

  return {
    publicKey,
    subscribe(userId, matchId, sub) {
      if (!validSubscription(sub)) return false;
      db.prepare('INSERT OR REPLACE INTO push_subscriptions VALUES (?, ?, ?, ?)').run(sub.endpoint, matchId, userId,
        JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }));
      // At most five devices per fan.
      db.prepare(`DELETE FROM push_subscriptions WHERE user_id = ?1 AND endpoint NOT IN
        (SELECT endpoint FROM push_subscriptions WHERE user_id = ?1 GROUP BY endpoint ORDER BY MAX(rowid) DESC LIMIT 5)`).run(userId);
      return true;
    },
    unsubscribe(matchId, endpoint) {
      db.prepare('DELETE FROM push_subscriptions WHERE match_id = ? AND endpoint = ?').run(matchId, String(endpoint));
    },
    // Called after a ball is published, so a slow push service never delays the live feed.
    async notify(matchId, ball, now = Date.now()) {
      if (!ball.isWicket || now - (sentAt.get(matchId) ?? 0) < cooldown) return 0;
      const rows = db.prepare('SELECT payload FROM push_subscriptions WHERE match_id = ?').all(matchId);
      if (!rows.length) return 0;
      sentAt.set(matchId, now);
      const message = JSON.stringify({
        title: `Wicket! ${ball.teams?.[ball.innings - 1] ?? 'Score'} ${ball.score.runs}/${ball.score.wickets}`,
        body: `${ball.batter} is out. Bowler: ${ball.bowler}.`,
        url: `/?match=${matchId}`, tag: `wicket-${matchId}`
      });
      const options = { TTL: 120, urgency: 'high', timeout: 5000, vapidDetails: { subject, publicKey, privateKey } };
      for (let i = 0; i < rows.length; i += 100) {
        await Promise.all(rows.slice(i, i + 100).map(async row => {
          const sub = JSON.parse(row.payload);
          const service = new URL(sub.endpoint).hostname;
          try {
            await send(sub, message, options);
          } catch (error) {
            console.warn(`Push: ${service} refused it: ${error.statusCode ?? error.code ?? error.message}`);
            // The browser unsubscribed, or the server keys changed.
            if ([403, 404, 410].includes(error.statusCode)) drop.run(sub.endpoint);
          }
        }));
      }
      return rows.length;
    }
  };
}
