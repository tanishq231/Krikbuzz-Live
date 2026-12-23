import { namesFor, sidesOf } from '../scoring/cricket.js';
const unsupported = "The match data can't answer that.";

export function answerQuestion(store, matchId, question) {
  if (typeof question !== 'string' || !question.trim() || question.length > 500) return { error: 'Invalid question' };
  const state = store.state(matchId);
  if (!state) return { error: 'Unknown match' };
  const teams = sidesOf(state.teams ?? namesFor(matchId));
  const q = question.toLowerCase().trim();
  const balls = store.balls(matchId).filter(b => b.round === state.round && b.innings === state.innings);
  const reply = (answer, supporting = []) => ({ answer, supporting: supporting.map(b => b.seq) });
  if (/(first|1st) innings/.test(q) || teams.some(t => q.includes(t.name.toLowerCase()) && q.includes('score'))) {
    const number = q.includes(teams[1].name.toLowerCase()) && !/(first|1st) innings/.test(q) ? 2 : 1;
    const innings = store.balls(matchId).filter(b => b.round === state.round && b.innings === number);
    const last = innings.at(-1);
    return last ? reply(`${teams[number - 1].name}: ${last.score.runs}/${last.score.wickets} after ${Math.floor(last.legalBalls / 6)}.${last.legalBalls % 6} overs.`, innings) : reply(unsupported);
  }
  if (!balls.length) return reply(unsupported);
  if (/top scorer|highest.*scor|most runs/.test(q)) {
    const scores = new Map();
    for (const b of balls) scores.set(b.batter, (scores.get(b.batter) ?? 0) + b.runs);
    const [name, runs] = [...scores].sort((a,b) => b[1] - a[1])[0];
    return reply(`${name} leads this innings with ${runs} runs.`, balls.filter(b => b.batter === name));
  }
  if (/current batters|at the crease|current batsmen/.test(q)) {
    if (state.finished) return reply(unsupported);
    const players = teams[state.innings - 1].players;
    return reply(`${players[state.striker]} and ${players[state.nonStriker]} are at the crease.`, [balls.at(-1)]);
  }
  if (/best bowler|most wickets/.test(q)) {
    const figures = new Map();
    for (const b of balls) figures.set(b.bowler, (figures.get(b.bowler) ?? 0) + Number(b.isWicket));
    const [name, wickets] = [...figures].sort((a,b) => b[1] - a[1])[0];
    return reply(`${name} has taken ${wickets} wickets.`, balls.filter(b => b.bowler === name));
  }
  const batter = teams[state.innings - 1].players.find(name => q.includes(name.toLowerCase()));
  if (batter && /runs|score/.test(q)) {
    const deliveries = balls.filter(b => b.batter === batter);
    return reply(`${batter} has scored ${deliveries.reduce((n,b) => n + b.runs, 0)} runs.`, deliveries);
  }
  if (/run rate|run-rate/.test(q)) {
    if (!state.legal) return reply(unsupported);
    return reply(`The run rate is ${(state.runs * 6 / state.legal).toFixed(2)}.`, [balls.at(-1)]);
  }
  if (/extras/.test(q)) return reply(`There are ${balls.reduce((n,b) => n + b.extras, 0)} extras.`, balls.filter(b => b.extras));
  if (/target/.test(q)) return state.target ? reply(`The target is ${state.target}.`, [balls.at(-1)]) : reply(unsupported);
  if (/last ball|latest ball/.test(q)) {
    const b = balls.at(-1);
    return reply(`${b.batter}: ${b.commentary}`, [b]);
  }
  if (/last over/.test(q)) {
    const complete = balls.filter(b => !b.extras && b.ball === 6);
    if (!complete.length) return reply(unsupported);
    const over = complete.at(-1).over;
    const deliveries = balls.filter(b => b.over === over);
    return reply(`Over ${over} went for ${deliveries.reduce((n,b) => n + b.runs + b.extras, 0)} runs.`, deliveries);
  }
  if (/wickets/.test(q)) return reply(`${state.wickets} wickets have fallen.`, balls.filter(b => b.isWicket));
  if (/score|how many runs/.test(q)) return reply(`The score is ${state.runs}/${state.wickets} after ${Math.floor(state.legal / 6)}.${state.legal % 6} overs.`, [balls.at(-1)]);
  return reply(unsupported);
}

export function inningsSummary(store, matchId, ball) {
  const deliveries = store.balls(matchId).filter(b => b.round === ball.round && b.innings === ball.innings);
  const boundaries = deliveries.filter(b => b.runs === 4 || b.runs === 6).length;
  const extras = deliveries.reduce((n,b) => n + b.extras, 0);
  return { type: 'summary', round: ball.round, innings: ball.innings, highlights: [
    `The innings finished at ${ball.score.runs}/${ball.score.wickets}.`,
    `${boundaries} boundary hits were recorded.`,
    `${extras} extras were conceded.`
  ] };
}

export function locallyAbusive(text) {
  return /\b(fuck\w*|shit\w*|bitch\w*|asshole\w*|gaand\w*|madarchod\w*|bhenchod\w*|behenchod\w*|chutiya\w*)\b/i.test(text);
}

