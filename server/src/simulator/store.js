import { FanFeatures } from '../predictions/features.js';
import { DatabaseSync } from 'node:sqlite';
import { initialState, applyDelivery, nextState, fixtures, namesFor, sidesOf, squads } from '../scoring/cricket.js';

export class BallStore {
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS match_state (id TEXT PRIMARY KEY, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS balls (match_id TEXT NOT NULL, seq INTEGER NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY (match_id, seq));
    `);
    this.features = new FanFeatures(this.db);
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
  last(id) {
    const row = this.db.prepare('SELECT payload FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT 1').get(id);
    return row ? JSON.parse(row.payload) : null;
  }
  // A new match takes two teams that are not playing elsewhere, preferring pairs that met least.
  draw(id) {
    const others = Object.keys(fixtures).filter(other => other !== id);
    const busy = new Set(others.flatMap(other => this.state(other).teams ?? namesFor(other)));
    const free = squads.map(team => team.name).filter(name => !busy.has(name));
    const met = this.db.prepare(`SELECT COUNT(DISTINCT match_id || json_extract(payload, '$.round')) AS n FROM balls
      WHERE instr(json_extract(payload, '$.teams'), ?) AND instr(json_extract(payload, '$.teams'), ?)`);
    const pairs = free.flatMap((a, i) => free.slice(i + 1).map(b => ({ teams: [a, b], met: met.get(a, b).n, tie: Math.random() })));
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


