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

  // Checks and writes happen together, even when another instance shares the database.
  atomic(work) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  // The single source of truth for which over is open. Null when none is.
  nextSlot(matchId) {
    const state = JSON.parse(this.db.prepare('SELECT state FROM match_state WHERE id = ?').get(matchId).state);
    if (state.finished) return state.innings === 1
      ? { round: state.round, innings: 2, over: 1 } : { round: state.round + 1, innings: 1, over: 1 };
    let over = Math.floor(state.legal / 6) + 1;
    const started = this.db.prepare(`SELECT 1 FROM balls WHERE match_id = ? AND json_extract(payload, '$.round') = ?
      AND json_extract(payload, '$.innings') = ? AND json_extract(payload, '$.over') = ? LIMIT 1`)
      .get(matchId, state.round, state.innings, over);
    if (started) over++;
    return over > 20 ? null : { round: state.round, innings: state.innings, over };
  }

  history(userId, matchId) {
    const next = this.nextSlot(matchId);
    const state = JSON.parse(this.db.prepare('SELECT state FROM match_state WHERE id = ?').get(matchId).state);
    const rows = this.db.prepare(`SELECT round, innings, over_no AS over, bucket, points FROM predictions
      WHERE user_id = ? AND match_id = ? ORDER BY round DESC, innings DESC, over_no DESC`).all(userId, matchId);
    const runs = this.db.prepare(`SELECT SUM(json_extract(payload, '$.runs') + json_extract(payload, '$.extras')) AS total
      FROM balls WHERE match_id = ? AND json_extract(payload, '$.round') = ?
      AND json_extract(payload, '$.innings') = ? AND json_extract(payload, '$.over') = ?`);
    const picks = rows.slice(0, 20).map(row => {
      // An unscored pick is void once its innings has ended.
      const gone = row.round < state.round || (row.round === state.round &&
        (row.innings < state.innings || (row.innings === state.innings && state.finished)));
      const status = row.points !== null ? 'scored' : gone ? 'void' : 'pending';
      return { ...row, status, runs: status === 'scored' ? runs.get(matchId, row.round, row.innings, row.over).total : null };
    });
    return { next, picks, total: rows.reduce((sum, row) => sum + (row.points ?? 0), 0) };
  }

  // The caller supplies a verified internal user identity.
  predict(...args) { return this.atomic(() => this.savePick(...args)); }

  savePick(user, matchId, innings, over, bucket, round) {
    if (!user?.id || !user.name || !Number.isInteger(innings) || ![1, 2].includes(innings) ||
        !Number.isInteger(over) || over < 1 || over > 20 || !buckets.includes(bucket) ||
        (round !== undefined && !Number.isInteger(round)))
      return { status: 400 };
    if (!this.db.prepare('SELECT 1 FROM match_state WHERE id = ?').get(matchId)) return { status: 404 };
    const next = this.nextSlot(matchId);
    if (!next) return { status: 409 };
    // Older clients omit the round. When it is sent, a stale one is rejected.
    if (round !== undefined && round !== next.round) return { status: 409 };
    const { innings: currentInnings, over: nextOver } = next;
    round = next.round;
    if (innings !== currentInnings || over !== nextOver) return { status: 409 };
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

  // One match by default. Pass null for the total across all matches.
  leaderboard(matchId) {
    return this.db.prepare(`
      SELECT user_id, MAX(name) AS name, SUM(COALESCE(points,0)) AS points
      FROM predictions WHERE ?1 IS NULL OR match_id = ?1 GROUP BY user_id ORDER BY points DESC, name, user_id
    `).all(matchId).map(({ name, points }, index) => ({ name, points, rank: index + 1 }));
  }

  chat(...args) { return this.atomic(() => this.saveMessage(...args)); }

  saveMessage(user, matchId, text, now = Date.now()) {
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

