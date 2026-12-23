import { fixtures, namesFor, sidesOf, squads } from './scoring/cricket.js';
import { buildScorecard } from './scoring/scorecard.js';

let cache = new WeakMap();
const bump = (map, name, team, field, value) => {
  const row = map.get(name) ?? { name, team, runs: 0, wickets: 0 };
  row[field] += value;
  map.set(name, row);
};

// Results, table and rankings, all worked out from saved balls. Cached for 30 seconds.
export function centerData(store) {
  const saved = cache.get(store);
  if (saved && Date.now() - saved.at < 30000) return saved.data;
  const results = [], batting = new Map(), bowling = new Map(), table = new Map();
  for (const { name } of squads) table.set(name, { name, played: 0, won: 0, lost: 0, tied: 0, points: 0 });
  for (const id of Object.keys(fixtures)) {
    const rounds = Map.groupBy(store.balls(id), b => b.round);
    for (const [round, balls] of rounds) {
      const names = balls[0].teams ?? namesFor(id);
      const card = buildScorecard(balls, round, sidesOf(names));
      if (card.innings.some(i => !names.includes(i.team))) continue;
      card.innings.forEach((innings, index) => {
        for (const b of innings.batting) bump(batting, b.name, innings.team, 'runs', b.runs);
        for (const b of innings.bowling) bump(bowling, b.name, names[1 - index], 'wickets', b.wickets);
      });
      if (!card.result) continue;
      const winner = names.find(name => card.result.startsWith(name));
      for (const name of names) {
        const row = table.get(name);
        row.played++;
        const outcome = !winner ? 'tied' : winner === name ? 'won' : 'lost';
        row[outcome]++;
        row.points += outcome === 'won' ? 2 : outcome === 'tied' ? 1 : 0;
      }
      const best = card.innings.flatMap(i => i.batting).sort((a, b) => b.runs - a.runs)[0];
      results.push({ id, round: balls[0].matchNo ?? round, seq: balls.at(-1).seq, teams: names, result: card.result,
        scores: card.innings.map(i => `${i.team} ${i.score.runs}/${i.score.wickets}`),
        star: `${best.name} scored ${best.runs} from ${best.balls} balls` });
    }
  }
  const top = (map, field) => [...map.values()].sort((a, b) => b[field] - a[field]).slice(0, 10);
  const data = {
    results: results.sort((a, b) => b.round - a.round || b.seq - a.seq).slice(0, 30),
    table: [...table.values()].sort((a, b) => b.points - a.points || b.won - a.won),
    batters: top(batting, 'runs'), bowlers: top(bowling, 'wickets'),
    squads
  };
  cache.set(store, { at: Date.now(), data });
  return data;
}
