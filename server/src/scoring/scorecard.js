import { teams, namesFor, sidesOf } from './cricket.js';

export function buildScorecard(balls, round, sides = teams) {
  const legacy = balls.some(b => b.batter === 'Arjun Rao' || b.batter === 'Aarav Kapoor');
  const teamNames = legacy ? ['Mumbai Mariners', 'Delhi Falcons'] : sides.map(t => t.name);
  const innings = [1, 2].map(number => {
    const deliveries = balls.filter(b => b.innings === number);
    if (!deliveries.length) return null;
    const batting = new Map(), bowling = new Map();
    const overs = new Map();
    let extras = 0, partnership = 0, partnershipBalls = 0;
    for (const b of deliveries) {
      const batter = batting.get(b.batter) || { name: b.batter, runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
      batter.runs += b.runs;
      if (b.extraType !== 'wide') batter.balls++;
      if (b.runs === 4) batter.fours++;
      if (b.runs === 6) batter.sixes++;
      batter.out ||= b.isWicket;
      batting.set(b.batter, batter);
      const bowler = bowling.get(b.bowler) || { name: b.bowler, legal: 0, runs: 0, wickets: 0 };
      if (!b.extras) bowler.legal++;
      bowler.runs += b.runs + b.extras;
      bowler.wickets += Number(b.isWicket);
      bowling.set(b.bowler, bowler);
      extras += b.extras;
      const spell = overs.get(b.over) || { bowler: b.bowler, legal: 0, runs: 0 };
      if (!b.extras) spell.legal++;
      spell.runs += b.runs + b.extras;
      overs.set(b.over, spell);
      partnership += b.runs + b.extras;
      if (!b.extras) partnershipBalls++;
      if (b.isWicket) partnership = partnershipBalls = 0;
    }
    const last = deliveries.at(-1);
    const battingRows = [...batting.values()].map(b => ({ ...b, strikeRate: b.balls ? Number((b.runs * 100 / b.balls).toFixed(2)) : 0 }));
    const bowlingRows = [...bowling.values()].map(b => ({ ...b,
      maidens: [...overs.values()].filter(o => o.bowler === b.name && o.legal === 6 && o.runs === 0).length,
      overs: `${Math.floor(b.legal / 6)}.${b.legal % 6}`,
      economy: b.legal ? Number((b.runs * 6 / b.legal).toFixed(2)) : 0 }));
    return { innings: number, team: teamNames[number - 1], score: last.score,
      legal: last.legalBalls, extras, complete: last.inningsEnded,
      batting: battingRows, bowling: bowlingRows, partnership, partnershipBalls };
  });
  const [first, second] = innings;
  let result = null;
  if (first && second?.complete) {
    const difference = second.score.runs - first.score.runs;
    result = difference > 0 ? `${second.team} won by ${10 - second.score.wickets} wickets` :
      difference === 0 ? 'Match tied' : `${first.team} won by ${-difference} runs`;
  }
  return { round, innings: innings.filter(Boolean), result,
    target: first?.complete ? first.score.runs + 1 : null };
}

export function scorecardFor(store, id, requestedRound) {
  const state = store.state(id);
  if (!state) return null;
  const rounds = store.rounds(id);
  if (!rounds.includes(state.round)) rounds.unshift(state.round);
  const round = requestedRound ?? state.round;
  if (!rounds.includes(round)) return null;
  const balls = store.roundBalls(id, round);
  return { ...buildScorecard(balls, round, sidesOf(balls[0]?.teams ?? state.teams ?? namesFor(id))), rounds };
}
