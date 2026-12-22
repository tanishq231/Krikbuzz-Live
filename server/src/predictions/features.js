import { locallyAbusive } from '../ai/grounding.js';
export const buckets = ['0-5', '6-10', '11+'];

export function bucketFor(runs) {
  return runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+';
}

export function pointsFor(pick, actual) {
  const distance = Math.abs(buckets.indexOf(pick) - buckets.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}

export class FanFeatures {
  constructor(db) {
    this.db = db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS predictions (
        user_id TEXT NOT NULL, name TEXT NOT NULL, match_id TEXT NOT NULL,
        round INTEGER NOT NULL, innings INTEGER NOT NULL, over_no INTEGER NOT NULL,
        bucket TEXT NOT NULL, points INTEGER,
        PRIMARY KEY(user_id, match_id, round, innings, over_no)
      );
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT, match_id TEXT NOT NULL,
        user_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS messages_fan_time ON messages(match_id, user_id, created_at);
    `);
  }

  // The caller supplies a verified internal user identity.
  predict(user, matchId, innings, over, bucket) {
    if (!user?.id || !user.name || !Number.isInteger(innings) || ![1, 2].includes(innings) ||
        !Number.isInteger(over) || over < 1 || over > 20 || !buckets.includes(bucket))
      return { status: 400 };
    const row = this.db.prepare('SELECT state FROM match_state WHERE id = ?').get(matchId);
    if (!row) return { status: 404 };
    const state = JSON.parse(row.state);
    let round = state.round;
    let currentInnings = state.innings;
    let nextOver = Math.floor(state.legal / 6) + 1;
    if (state.finished) {
      if (currentInnings === 1) { currentInnings = 2; nextOver = 1; }
      else { round++; currentInnings = 1; nextOver = 1; }
    } else {
      const started = this.db.prepare(`
        SELECT 1 FROM balls WHERE match_id = ? AND json_extract(payload, '$.round') = ?
        AND json_extract(payload, '$.innings') = ? AND json_extract(payload, '$.over') = ? LIMIT 1
      `).get(matchId, round, currentInnings, nextOver);
      if (started) nextOver++;
    }
    if (innings !== currentInnings || over !== nextOver || over > 20) return { status: 409 };
    const result = this.db.prepare(`
      INSERT OR IGNORE INTO predictions(user_id,name,match_id,round,innings,over_no,bucket)
      VALUES(?,?,?,?,?,?,?)
    `).run(user.id, user.name, matchId, round, innings, over, bucket);
    return { status: result.changes ? 201 : 409 };
  }

  // Called inside the ball transaction, including when an innings ends mid-over.
  settle(matchId, ball) {
    if (!ball.inningsEnded && (ball.extras || ball.legalBalls % 6 !== 0)) return false;
    const row = this.db.prepare(`
      SELECT COALESCE(SUM(json_extract(payload, '$.runs') + json_extract(payload, '$.extras')),0) AS total
      FROM balls WHERE match_id = ? AND json_extract(payload, '$.round') = ?
      AND json_extract(payload, '$.innings') = ? AND json_extract(payload, '$.over') = ?
    `).get(matchId, ball.round, ball.innings, ball.over);
    const actual = bucketFor(row.total);
    const picks = this.db.prepare(`
      SELECT user_id, bucket FROM predictions WHERE match_id = ? AND round = ?
      AND innings = ? AND over_no = ? AND points IS NULL
    `).all(matchId, ball.round, ball.innings, ball.over);
    const update = this.db.prepare(`
      UPDATE predictions SET points = ? WHERE user_id = ? AND match_id = ?
      AND round = ? AND innings = ? AND over_no = ?
    `);
    for (const pick of picks) update.run(pointsFor(pick.bucket, actual), pick.user_id, matchId, ball.round, ball.innings, ball.over);
    return picks.length > 0;
  }

  leaderboard(matchId) {
    return this.db.prepare(`
      SELECT user_id, MAX(name) AS name, SUM(COALESCE(points,0)) AS points
      FROM predictions WHERE match_id = ? GROUP BY user_id ORDER BY points DESC, name, user_id
    `).all(matchId).map(({ name, points }, index) => ({ name, points, rank: index + 1 }));
  }

  chat(user, matchId, text, now = Date.now()) {
    if (!user?.id || !user.name || typeof text !== 'string' || !text.trim() || text.trim().length > 500)
      return { status: 400 };
    if (!this.db.prepare('SELECT 1 FROM match_state WHERE id = ?').get(matchId)) return { status: 404 };
    const count = this.db.prepare(`
      SELECT COUNT(*) AS count FROM messages WHERE match_id = ? AND user_id = ? AND created_at > ?
    `).get(matchId, user.id, now - 10000).count;
    if (count >= 5) return { status: 429 };
    if (locallyAbusive(text)) return { status: 422 };
    const clean = text.trim();
    const result = this.db.prepare(`
      INSERT INTO messages(match_id,user_id,name,text,created_at) VALUES(?,?,?,?,?)
    `).run(matchId, user.id, user.name, clean, now);
    return { status: 201, message: { type: 'chat', id: Number(result.lastInsertRowid), name: user.name, text: clean, createdAt: now } };
  }
}

