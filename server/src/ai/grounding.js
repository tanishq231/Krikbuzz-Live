import { namesFor, sidesOf } from '../scoring/cricket.js';
import { buildScorecard } from '../scoring/scorecard.js';

const unsupported = "The match data can't answer that.";
// Questions about the future, other matches or opinions are never answered from this match.
const outOfScope = /\b(will|would|could|should|going to|predict\w*|expect\w*|chance\w*|tomorrow|yesterday|previous|career|ever|weather|why)\b/;
// Every word must be understood. An unknown name or topic means refusing, not guessing.
const known = new Set(`a all an and are as at average ball balls bat batsman batsmen batted batter batters batting be been best
  boundaries boundary bowl bowled bowler bowlers bowling by chase chasing conceded concede crease current currently delivery did do
  does done economy extra extras faced fallen far first 1st four fours from game gave get give given gone got had has have he his hit
  how i in innings is it its last latest leading leads lost made many match me most much need needed now number of on one out over
  overs please rate required right run runs s score scored scorer scorers scoring second 2nd show six sixes so strike taken take target
  team tell that the there they this to today top total took was were what whats which who whos whose wicket wickets win with highest`
  .split(/\s+/));

const overs = legal => `${Math.floor(legal / 6)}.${legal % 6}`;
const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);
const words = text => text.toLowerCase().replace(/['’]s\b/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function answerQuestion(store, matchId, question) {
  if (typeof question !== 'string' || !question.trim() || question.length > 500) return { error: 'Invalid question' };
  const state = store.state(matchId);
  if (!state) return { error: 'Unknown match' };
  const teams = sidesOf(state.teams ?? namesFor(matchId));
  const reply = (answer, supporting = []) => ({ answer, supporting: supporting.map(b => b.seq) });
  const refuse = () => reply(unsupported);
  let q = ` ${words(question).join(' ')} `;
  if (outOfScope.test(q)) return refuse();

  // Players by full name, or by a single name that only one player in this match has.
  const players = teams.flatMap((team, side) => team.players.map(name => ({ name, side })));
  const named = [];
  for (const p of players) {
    const full = ` ${words(p.name).join(' ')} `;
    if (q.includes(full)) { named.push(p); q = q.replace(full, ' '); }
  }
  for (const word of q.trim().split(' ').filter(Boolean)) {
    const owners = players.filter(p => words(p.name).includes(word));
    if (owners.length === 1 && !known.has(word)) {
      if (!named.includes(owners[0])) named.push(owners[0]);
      q = q.replace(` ${word} `, ' ');
    }
  }
  if (named.length > 1) return refuse();
  const player = named[0];

  let side = null;
  for (const [index, team] of teams.entries()) {
    const full = ` ${words(team.name).join(' ')} `;
    if (q.includes(full)) {
      if (side !== null) return refuse();
      side = index;
      q = q.replace(full, ' ');
    }
  }
  if (q.trim().split(' ').some(word => word && !known.has(word))) return refuse();

  const has = pattern => pattern.test(q);
  let number = has(/\b(first|1st) innings\b/) ? 1 : has(/\b(second|2nd) innings\b/) ? 2 : null;
  const all = store.roundBalls(matchId, state.round);
  const card = buildScorecard(all, state.round, teams);

  if (player) {
    const bowlingQuestion = has(/\b(wickets?|conceded?|economy|bowl\w*|overs|gave|given)\b/);
    const inningsNo = bowlingQuestion ? 2 - player.side : player.side + 1;
    if (number && number !== inningsNo) return refuse();
    const innings = card.innings.find(i => i.innings === inningsNo);
    const row = innings?.[bowlingQuestion ? 'bowling' : 'batting'].find(r => r.name === player.name);
    if (!row) return reply(`${player.name} has not ${bowlingQuestion ? 'bowled' : 'batted'} in this match yet.`);
    const used = all.filter(b => b.innings === inningsNo && b[bowlingQuestion ? 'bowler' : 'batter'] === player.name);
    if (bowlingQuestion) {
      if (has(/\bwickets?\b/)) return reply(`${player.name} has taken ${row.wickets} wickets.`, used);
      if (has(/\beconomy\b/)) return reply(`${player.name} has an economy of ${row.economy}.`, used);
      if (has(/\b(conceded?|gave|given)\b/)) return reply(`${player.name} has conceded ${row.runs} runs.`, used);
      if (has(/\bovers\b/)) return reply(`${player.name} has bowled ${row.overs} overs.`, used);
      return refuse();
    }
    if (has(/\bstrike rate\b/)) return reply(`${player.name} has a strike rate of ${row.strikeRate}.`, used);
    if (has(/\b(six|sixes)\b/)) return reply(`${player.name} has hit ${row.sixes} sixes.`, used);
    if (has(/\b(four|fours)\b/)) return reply(`${player.name} has hit ${row.fours} fours.`, used);
    if (has(/\bballs\b/)) return reply(`${player.name} has faced ${row.balls} balls.`, used);
    if (has(/\b(runs?|score\w*)\b/)) return reply(`${player.name} has scored ${row.runs} runs.`, used);
    return refuse();
  }

  if (number && side !== null && number !== side + 1) return refuse();
  number ??= side !== null ? side + 1 : state.innings;
  const balls = all.filter(b => b.innings === number);
  if (!balls.length) return refuse();
  const innings = card.innings.find(i => i.innings === number);
  const last = balls.at(-1);
  const live = number === state.innings && !state.finished;

  // "Who" asks for a name, so never reply with a bare count.
  const who = has(/\b(who|whos|whose|which)\b/);
  const topScorer = has(/\b(top|highest|leading)\b.*\b(scorer|scorers)\b/);
  const most = /\b(?:most|highest number of) (fours|sixes)\b/.exec(q)?.[1];
  if (most && !has(/\bhow many\b/)) {
    const best = Math.max(...innings.batting.map(b => b[most]));
    if (!best) return reply(`No ${most} have been hit in this innings.`);
    const names = innings.batting.filter(b => b[most] === best).map(b => b.name);
    return reply(`${names.join(' and ')} ${names.length > 1 ? 'have' : 'has'} hit the most ${most} this innings: ${best}.`,
      balls.filter(b => names.includes(b.batter) && b.runs === (most === 'fours' ? 4 : 6)));
  }
  if (has(/\bstrike rate\b/) && topScorer) {
    const best = Math.max(...innings.batting.map(b => b.runs));
    const leaders = innings.batting.filter(b => b.runs === best);
    return reply(leaders.map(b => `${b.name} has a strike rate of ${b.strikeRate}.`).join(' '),
      balls.filter(b => leaders.some(l => l.name === b.batter)));
  }
  if (who && has(/\bbowl\w*\b.*\b(last|latest) over\b/)) {
    const complete = balls.filter(b => !b.extras && b.ball === 6);
    if (!complete.length) return refuse();
    const over = complete.at(-1).over;
    const deliveries = balls.filter(b => b.over === over);
    return reply(`${[...new Set(deliveries.map(b => b.bowler))].join(' and ')} bowled over ${over}.`, deliveries);
  }
  if (has(/\bstrike rate\b|\beconomy\b|\baverage\b/)) return refuse();
  if (who && has(/\b(balls|boundaries|extras?)\b/)) return refuse();
  if (who && has(/\b(four|fours|six|sixes)\b/)) return refuse();
  if (has(/\b(top|highest|leading|most|best)\b/) && has(/\b(scorer|scorers|scored|runs|batter|batsman)\b/)) {
    const best = Math.max(...innings.batting.map(b => b.runs));
    const leaders = innings.batting.filter(b => b.runs === best).map(b => b.name);
    return reply(`${leaders.join(' and ')} ${leaders.length > 1 ? 'lead' : 'leads'} this innings with ${best} runs.`,
      balls.filter(b => leaders.includes(b.batter)));
  }
  if (has(/\b(best bowler|most wickets|top bowler)\b/)) {
    const [bowler] = [...innings.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
    return reply(`${bowler.name} has taken ${bowler.wickets} wickets for ${bowler.runs} runs.`,
      balls.filter(b => b.bowler === bowler.name));
  }
  if (has(/\b(crease|current (batters|batsmen))\b|\bbatting (now|right now)\b/)) {
    if (!live || state.wickets >= 10) return refuse();
    const names = teams[number - 1].players;
    return reply(`${names[state.striker]} and ${names[state.nonStriker]} are at the crease.`, [last]);
  }
  if (has(/\brun rate\b/)) {
    if (has(/\brequired\b/) || !last.legalBalls) return refuse();
    return reply(`The run rate is ${last.runRate.toFixed(2)}.`, [last]);
  }
  if (has(/\bstrike rate\b|\beconomy\b|\baverage\b/)) return refuse();
  if (has(/\bextras?\b/)) return reply(`There are ${innings.extras} extras.`, balls.filter(b => b.extras));
  if (has(/\b(six|sixes)\b/)) return reply(`${sum(innings.batting, b => b.sixes)} sixes have been hit.`, balls.filter(b => b.runs === 6));
  if (has(/\b(four|fours)\b/)) return reply(`${sum(innings.batting, b => b.fours)} fours have been hit.`, balls.filter(b => b.runs === 4));
  if (has(/\btarget\b/)) return card.target ? reply(`The target is ${card.target}.`, [last]) : refuse();
  if (has(/\bneed(ed)?\b|\brequired\b/)) {
    if (number !== 2 || !live) return refuse();
    return reply(`${teams[1].name} need ${card.target - last.score.runs} runs from ${120 - last.legalBalls} balls.`, [last]);
  }
  if (has(/\b(last|latest) (ball|delivery)\b/)) return reply(`${last.batter}: ${last.commentary}`, [last]);
  if (has(/\blast over\b/)) {
    const complete = balls.filter(b => !b.extras && b.ball === 6);
    if (!complete.length) return refuse();
    const over = complete.at(-1).over;
    const deliveries = balls.filter(b => b.over === over);
    return reply(`Over ${over} went for ${sum(deliveries, b => b.runs + b.extras)} runs.`, deliveries);
  }
  if (has(/\bwickets?\b/)) return reply(`${last.score.wickets} wickets have fallen.`, balls.filter(b => b.isWicket));
  if (has(/\bovers\b/) && has(/\bhow many\b/)) return reply(`${overs(last.legalBalls)} overs have been bowled.`, [last]);
  if (has(/\bscore\b|\bhow many runs\b|\btotal\b/) && !has(/\b(last|latest|over|ball)\b/)) {
    const prefix = side === null && !has(/\binnings\b/) ? 'The score is' : `${teams[number - 1].name}:`;
    return reply(`${prefix} ${last.score.runs}/${last.score.wickets} after ${overs(last.legalBalls)} overs.`,
      prefix === 'The score is' ? [last] : balls);
  }
  return refuse();
}

// Facts for the end-of-innings card, all counted from saved balls.
export function inningsSummary(store, matchId, ball) {
  const teams = sidesOf(ball.teams ?? namesFor(matchId));
  const card = buildScorecard(store.roundBalls(matchId, ball.round), ball.round, teams);
  const innings = card.innings.find(i => i.innings === ball.innings);
  const [batter] = [...innings.batting].sort((a, b) => b.runs - a.runs);
  const [bowler] = [...innings.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  const boundaries = sum(innings.batting, b => b.fours + b.sixes);
  const facts = [
    `${innings.team} finished at ${ball.score.runs}/${ball.score.wickets}.`,
    `${batter.name} top scored with ${batter.runs} from ${batter.balls} balls.`,
    `${bowler.name} took ${bowler.wickets} wickets for ${bowler.runs} runs.`,
    `${boundaries} boundary hits were recorded.`,
    `${innings.extras} extras were conceded.`
  ];
  return { type: 'summary', round: ball.round, innings: ball.innings, highlights: facts.slice(0, 3), facts };
}

const abuseWords = /\b(fuck\w*|shit\w*|bitch\w*|asshole\w*|bastard\w*|cunt\w*|motherfuck\w*|gaa?nd|gaa?ndu\w*|madar ?chod\w*|bh?en ?chod\w*|behen ?chod\w*|chutiya\w*|bhosdi\w*|bhosad\w*|randi|harami\w*|kys|go die|kill your ?self|worthless idiot|idiots?|stupid|moron\w*|dumbass|loser)\b/i;
const abuseHindi = /(मादरचोद|बहनचोद|भेनचोद|चूतिय|भोसड|भोसडी|गांडू|रंडी|हरामी|हरामज़ाद|हरामजाद|कुत्ते|कुत्ता है|कमीन)/;

export function locallyAbusive(text) {
  const plain = text.normalize('NFKC').toLowerCase()
    // Join letters split by dots or spaces, as in "f.u.c.k".
    .replace(/\b(?:\p{L}[\s.*_-]+){2,}\p{L}\b/gu, run => run.replace(/[\s.*_-]+/g, ''));
  return abuseWords.test(plain) || abuseHindi.test(plain);
}
