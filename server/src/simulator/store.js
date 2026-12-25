import { FanFeatures } from '../predictions/features.js';
import { DatabaseSync } from 'node:sqlite';
import { initialState, applyDelivery, nextState, fixtures, namesFor, sidesOf, squads } from '../scoring/cricket.js';

export class BallStore {
  constructor(path = ':memory:', { keepMatches = 0 } = {}) {
    this.db = new DatabaseSync(path);
    // Two instances may share this file, so wait for the other one to finish writing.
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS match_state (id TEXT PRIMARY KEY, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS balls (match_id TEXT NOT NULL, seq INTEGER NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY (match_id, seq));
      CREATE INDEX IF NOT EXISTS balls_slot ON balls(match_id, json_extract(payload, '$.round'),
        json_extract(payload, '$.innings'), json_extract(payload, '$.over'));
    `);
    this.keepMatches = keepMatches;
    this.features = new FanFeatures(this.db);
    // Slots were once named after their first pairing. Move saved data to the neutral IDs.
    for (const [from, to] of [['aus-eng', 'match-2'], ['rsa-nz', 'match-3'], ['wi-sl', 'match-4']]) {
      this.db.prepare('UPDATE OR IGNORE match_state SET id = ? WHERE id = ?').run(to, from);
      for (const table of ['balls', 'predictions', 'messages'])
        this.db.prepare(`UPDATE OR IGNORE ${table} SET match_id = ? WHERE match_id = ?`).run(to, from);
    }
    this.db.prepare('INSERT OR IGNORE INTO match_state VALUES (?, ?)').run('demo', JSON.stringify(initialState()));
    for (const id of Object.keys(fixtures))
      this.db.prepare('INSERT OR IGNORE INTO match_state VALUES (?, ?)').run(id, JSON.stringify(initialState()));
    // Start a fresh round for the national-team roster while retaining old deliveries.
    const existing = this.state('demo');
    if (existing.rosterVersion !== 2) {
      this.db.prepare('UPDATE match_state SET state = ? WHERE id = ?')
        .run(JSON.stringify(initialState(existing.round + 1)), 'demo');
    }
  }
  state(id = 'demo') {
    const row = this.db.prepare('SELECT state FROM match_state WHERE id = ?').get(id);
    return row ? JSON.parse(row.state) : null;
  }
  balls(id, since = 0) {
    return this.db.prepare('SELECT payload FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq').all(id, since)
      .map(row => JSON.parse(row.payload));
  }
  replayRows(id, since, limit) {
    return this.db.prepare('SELECT seq, payload FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq LIMIT ?')
      .all(id, since, limit);
  }
  roundBalls(id, round) {
    return this.db.prepare(`SELECT payload FROM balls WHERE match_id = ? AND json_extract(payload, '$.round') = ? ORDER BY seq`)
      .all(id, round).map(row => JSON.parse(row.payload));
  }
  rounds(id) {
    return this.db.prepare(`SELECT DISTINCT json_extract(payload, '$.round') AS round FROM balls
      WHERE match_id = ? ORDER BY round DESC`).all(id).map(row => row.round);
  }
  last(id) {
    const row = this.db.prepare('SELECT payload FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT 1').get(id);
    return row ? JSON.parse(row.payload) : null;
  }
  // A new match takes two teams that are not playing elsewhere, preferring pairs that met least.
  draw(id) {
    const others = Object.keys(fixtures).filter(other => other !== id);
    const busy = new Set(others.flatMap(other => this.state(other).teams ?? namesFor(other)));
    const free = squads.map(team => team.name).filter(name => !busy.has(name));
    // One pass over past matches, then count pairings in memory.
    const past = this.db.prepare(`SELECT json_extract(payload, '$.teams') AS teams FROM balls
      GROUP BY match_id, json_extract(payload, '$.round')`).all().map(row => JSON.parse(row.teams ?? '[]'));
    const met = (a, b) => past.filter(teams => teams.includes(a) && teams.includes(b)).length;
    const pairs = free.flatMap((a, i) => free.slice(i + 1).map(b => ({ teams: [a, b], met: met(a, b), tie: Math.random() })));
    return pairs.sort((x, y) => x.met - y.met || x.tie - y.tie)[0].teams;
  }
  matchNo(id) { return this.state(id).matchNo ?? Object.keys(fixtures).indexOf(id) + 1; }
  append(delivery, id = 'demo') {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const prior = this.state(id);
      if (!prior) throw new Error('Unknown match');
      const current = nextState(prior);
      const newMatch = current.round !== prior.round;
      current.teams ??= newMatch ? this.draw(id) : namesFor(id);
      current.matchNo ??= newMatch ? Math.max(...Object.keys(fixtures).map(other => this.matchNo(other))) + 1 : this.matchNo(id);
      const { state, event } = applyDelivery(current, delivery, sidesOf(current.teams));
      const seq = this.db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM balls WHERE match_id = ?').get(id).seq;
      const ball = { type: 'ball', seq, round: state.round, teams: state.teams, matchNo: state.matchNo, ...event };
      this.db.prepare('INSERT INTO balls VALUES (?, ?, ?)').run(id, seq, JSON.stringify(ball));
      this.db.prepare('UPDATE match_state SET state = ? WHERE id = ?').run(JSON.stringify(state), id);
      this.features.settle(id, ball);
      // Drop the oldest matches so replay, page load and disk stay bounded. 0 keeps everything.
      if (newMatch && this.keepMatches > 0)
        this.db.prepare(`DELETE FROM balls WHERE match_id = ? AND json_extract(payload, '$.round') <= ?`)
          .run(id, state.round - this.keepMatches);
      this.db.exec('COMMIT');
      return ball;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  saveCommentary(id, seq, commentary) {
    this.db.prepare("UPDATE balls SET payload = json_set(payload, '$.commentary', ?) WHERE match_id = ? AND seq = ?")
      .run(commentary, id, seq);
  }
  close() { this.db.close(); }
}


