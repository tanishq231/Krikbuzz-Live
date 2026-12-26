import { venueFor } from './venues.js';
const $ = id => document.getElementById(id);
const matchId = new URLSearchParams(location.search).get('match') || 'demo';
let match = null, balls = [], lastSeq = 0, socket, retry = 0, timer;
let selectedRound = null, cardRequest = 0, connectedAt = 0, shownCard = '';
let teams = ['India', 'Pakistan'];
function renderLineups() {
  if (!match?.rosters) return;
  const cards = match.rosters.map((players, index) => {
    const section = node('div', 'roster');
    section.append(node('h3', '', `${teams[index]}`));
    const list = node('ol', 'players');
    players.forEach(player => list.append(node('li', '', player)));
    section.append(list);
    return section;
  });
  $('lineups').replaceChildren(...cards);
}
const hindiLines = {
  W: ['आउट! {bo} ने {ba} को चलता किया।', '{ba} पवेलियन लौट रहे हैं।', '{bo} को बड़ी सफलता!'],
  wide: ['{bo} की वाइड गेंद।', 'लाइन से भटके {bo}, वाइड।'],
  'no-ball': ['{bo} की नो बॉल।', 'अंपायर का इशारा, नो बॉल।'],
  0: ['कोई रन नहीं।', '{bo} की कसी हुई गेंद।', '{ba} रन नहीं निकाल पाए।', 'डॉट गेंद से दबाव बढ़ा।'],
  1: ['{ba} ने एक रन लिया।', 'सिंगल से स्ट्राइक बदली।', 'तेज़ी से एक रन पूरा।'],
  2: ['{ba} को दो रन।', 'अच्छी दौड़, दो रन पूरे।'],
  3: ['शानदार दौड़, तीन रन!', '{ba} ने तीन रन बटोरे।'],
  4: ['चौका! {ba} का कमाल।', 'गेंद सीमा रेखा के पार!', '{bo} की गेंद पर चार रन।'],
  5: ['इस गेंद पर पाँच रन!'],
  6: ['छक्का! {ba} का ज़ोरदार प्रहार।', 'गेंद दर्शकों के बीच!', '{ba} ने {bo} को छक्का जड़ा।']
};
const hi = b => {
  const options = hindiLines[b.isWicket ? 'W' : b.extraType ?? b.runs];
  return options[b.seq % options.length].replace('{ba}', b.batter).replace('{bo}', b.bowler);
};
function text(id, value) { $(id).textContent = value; }
function node(tag, className, value) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (value !== undefined) el.textContent = value;
  return el;
}
function chip(b) {
  const value = b.isWicket ? 'W' : b.extraType === 'wide' ? 'Wd' : b.extraType === 'no-ball' ? `Nb${b.runs || ''}` : String(b.runs);
  const el = node('span', 'chip ' + (b.isWicket ? 'wicket' : b.extras ? 'extra' : b.runs === 4 || b.runs === 6 ? 'boundary' : ''), value);
  // "W" and "Wd" mean little when read aloud.
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', spoken(b));
  return el;
}
function spoken(b) {
  if (b.isWicket) return 'wicket';
  if (b.extraType === 'wide') return 'wide';
  const runs = `${b.runs} ${b.runs === 1 ? 'run' : 'runs'}`;
  return b.extraType === 'no-ball' ? `no-ball, ${runs} off the bat` : runs;
}
// Screen readers hear the moments that matter, not every ball.
function announce(b) {
  const overDone = !b.extras && b.legalBalls % 6 === 0;
  if (!b.isWicket && b.runs !== 4 && b.runs !== 6 && !overDone && !b.inningsEnded) return;
  const event = b.isWicket ? `Wicket, ${b.batter} is out. ` : b.runs === 4 ? `Four by ${b.batter}. ` : b.runs === 6 ? `Six by ${b.batter}. ` : '';
  const end = b.inningsEnded ? 'End of innings. ' : overDone ? `End of over ${b.over}. ` : '';
  text('announce', `${event}${end}${teams[b.innings - 1]} ${b.score.runs} for ${b.score.wickets}.`);
}
function render() {
  if (!match) return;
  const batting = match.innings - 1;
  text('team', `${teams[batting]}`);
  text('score', `${match.score?.runs ?? match.runs}/${match.score?.wickets ?? match.wickets}`);
  const legal = match.legalBalls ?? match.legal ?? 0;
  text('overs', `${Math.floor(legal / 6)}.${legal % 6}`);
  text('rate', Number(match.runRate || 0).toFixed(2));
  text('innings', `${match.innings} / 2`);
  text('round', `Match ${match.matchNo ?? match.round}, T20`);
  text('venue', venueFor(match.matchNo ?? match.round));
  text('opponent', teams[1 - batting]);
  const lastBall = balls.at(-1);
  const first = balls.filter(b => b.round === match.round && b.innings === 1).at(-1);
  let chase = '';
  if (first && (first.inningsEnded || match.innings === 2)) {
    const overs = `${Math.floor(first.legalBalls / 6)}.${first.legalBalls % 6}`;
    chase = `${teams[0]} ${first.score.runs}/${first.score.wickets} (${overs} ov). `;
    const second = match.innings === 2;
    const need = first.score.runs + 1 - (second ? match.score.runs : 0);
    if (second && lastBall?.inningsEnded) chase += need <= 0 ? `${teams[1]} won by ${10 - match.score.wickets} wickets.` :
      need === 1 ? 'Match tied.' : `${teams[0]} won by ${need - 1} runs.`;
    else chase += `${teams[1]} need ${need} from ${120 - (second ? legal : 0)} balls.`;
  }
  text('other-score', match.innings === 2 && first ? `${first.score.runs}/${first.score.wickets}` : 'Yet to bat');
  text('result-line', chase);
  $('result-line').hidden = !chase;
  const nextOver = Math.floor(legal / 6) + (legal % 6 || lastBall?.extras ? 2 : 1);
  text('next-over', nextOver > 20 ? 'Innings ending · Awaiting next innings' : `Innings ${match.innings} · Next over ${nextOver}`);
  const current = balls.filter(b => b.round === match.round && b.innings === match.innings);
  const last = current.at(-1);
  const over = last && !last.inningsEnded && (last.extras || last.legalBalls % 6) ? last.over : null;
  const ended = lastBall?.inningsEnded;
  document.dispatchEvent(new CustomEvent('next-over', { detail: { innings: ended ? 3 - lastBall.innings : match.innings, over: ended ? 1 : nextOver } }));
  if (ended) text('next-over', `Innings ${3 - lastBall.innings} · Next over 1`);
  $('over-balls').replaceChildren(...current.filter(b => b.over === over).map(chip));
  if (!over) $('over-balls').append(node('span', 'empty', 'Ready'));
  const feed = $('feed');
  feed.replaceChildren();
  if (!current.length) feed.append(node('p', 'empty', 'Waiting for the first delivery…'));
  for (const b of [...current].reverse().slice(0, 60)) {
    const row = node('div', 'delivery');
    row.append(node('span', 'when', `${b.over - 1}.${b.ball}`));
    const detail = node('div');
    const hindi = $('language').value === 'hi';
    detail.lang = hindi ? 'hi' : 'en';
    detail.append(node('p', '', hindi ? hi(b) : b.commentary),
      node('small', '', hindi ? `गेंदबाज़: ${b.bowler}, बल्लेबाज़: ${b.batter}` : `${b.bowler} to ${b.batter}`));
    row.append(detail, chip(b));
    feed.append(row);
  }
  side(current, last);
  const overs = new Map();
  for (const b of current) {
    const v = overs.get(b.over) || { runs: 0, wicket: false };
    v.runs += b.runs + b.extras;
    v.wicket ||= b.isWicket;
    overs.set(b.over, v);
  }
  const graph = $('graph');
  graph.replaceChildren();
  graph.setAttribute('role', 'img');
  graph.setAttribute('aria-label', overs.size ? `Runs per over. ${[...overs].map(([n, v]) => `Over ${n}: ${v.runs}${v.wicket ? ' with a wicket' : ''}`).join('. ')}.` : 'No overs yet.');
  if (!overs.size) graph.append(node('p', 'empty', 'The graph appears as balls are bowled.'));
  const max = Math.max(12, ...[...overs.values()].map(v => v.runs));
  for (const [number, v] of overs) {
    const col = node('div', 'bar-col');
    col.title = `Over ${number}: ${v.runs} runs${v.wicket ? ', wicket' : ''}`;
    const bar = node('div', 'bar' + (v.wicket ? ' wicket' : ''));
    bar.style.height = Math.max(2, v.runs / max * 115) + 'px';
    col.append(bar, node('span', '', number % 2 === 0 || overs.size < 8 ? number : ''));
    graph.append(col);
  }
}
function panel(id, rows) {
  $(id).replaceChildren(...(rows.length ? rows : [['Waiting for play', '']]).map(([name, value]) => {
    const row = node('div', 'stat');
    row.append(node('span', '', name), node('b', '', value));
    return row;
  }));
}
function side(current, last) {
  const bat = new Map(), bowl = new Map();
  for (const b of current) {
    const p = bat.get(b.batter) || { runs: 0, balls: 0, out: false };
    p.runs += b.runs; p.balls += b.extraType === 'wide' ? 0 : 1; p.out ||= b.isWicket;
    bat.set(b.batter, p);
    const w = bowl.get(b.bowler) || { runs: 0, wickets: 0 };
    w.runs += b.runs + b.extras; w.wickets += Number(b.isWicket);
    bowl.set(b.bowler, w);
  }
  const figures = ([name, p]) => [name, `${p.runs} (${p.balls})`];
  panel('crease', [...bat].filter(([, p]) => !p.out).map(figures).concat(last ? [[`Bowling: ${last.bowler}`, `${bowl.get(last.bowler).wickets}/${bowl.get(last.bowler).runs}`]] : []));
  panel('batters', [...bat].sort((a, b) => b[1].runs - a[1].runs).slice(0, 4).map(figures));
  panel('bowlers', [...bowl].sort((a, b) => b[1].wickets - a[1].wickets || a[1].runs - b[1].runs).slice(0, 4).map(([name, w]) => [name, `${w.wickets}/${w.runs}`]));
}
function save() {
  try { localStorage.setItem('krikbuzz-' + matchId, JSON.stringify({ match, balls: balls.slice(-500) })); } catch {}
}
function connection(label, online = false) {
  $('connection').classList.toggle('online', online);
  $('connection').replaceChildren(node('i'), document.createTextNode(' ' + label));
}
function accept(b) {
  if (b.type === 'chat' || b.type === 'summary') { document.dispatchEvent(new CustomEvent('feed', { detail: b })); return; }
  if (b.type === 'commentary') {
    const found = balls.find(x => x.seq === b.seq);
    if (found) { found.commentary = b.commentary; render(); }
    return;
  }
  if (b.type === 'leaderboard') { document.dispatchEvent(new Event('scored')); if (!$('ranks').hidden) loadRanks(); return; }
  if (b.type !== 'ball' || b.seq <= lastSeq) return;
  const changedRound = match?.round !== b.round;
  // A new match has new teams and lineups.
  if (match && changedRound) { location.reload(); return; }
  balls.push(b); lastSeq = b.seq;
  match = { ...match, round: b.round, innings: b.innings, score: b.score, legalBalls: b.legalBalls, runRate: b.runRate };
  render(); save();
  // Replayed balls after a reconnect are not read out one by one.
  if (Date.now() - connectedAt > 1500) announce(b);
  if (changedRound) { selectedRound = null; }
  if (!$('scorecard').hidden || b.inningsEnded || changedRound || b.innings === 2 && b.legalBalls === 1)
    loadScorecard();
}

async function loadScorecard() {
  const request = ++cardRequest;
  try {
    const query = selectedRound ? `?round=${selectedRound}` : '';
    const res = await fetch(`/api/matches/${matchId}/scorecard` + query);
    if (!res.ok) throw Error();
    const card = await res.json();
    if (request !== cardRequest) return;
    if ($('scorecard').hidden) return;
    const select = $('round-select');
    // Rebuilding an unchanged list would close it while someone is choosing.
    if ([...select.options].map(o => o.value).join() !== card.rounds.join())
      select.replaceChildren(...card.rounds.map(round => {
        const option = node('option', '', `Round ${round}`);
        option.value = round;
        return option;
      }));
    select.value = card.round;
    const content = $('scorecard-content');
    const shown = JSON.stringify([card.round, card.result, card.innings]);
    if (shown === shownCard && content.childElementCount) return;
    shownCard = shown;
    const wraps = [...content.querySelectorAll('.table-wrap')];
    const focused = wraps.indexOf(document.activeElement), scrolled = wraps.map(w => w.scrollLeft);
    content.replaceChildren();
    if (card.result) content.append(node('p', 'result-highlight', card.result));
    if (!card.innings.length) content.append(node('p', 'empty', 'No deliveries recorded in this round yet.'));
    for (const innings of card.innings) {
      const section = node('section', 'innings-card');
      section.append(node('h3', '', `${innings.team} · ${innings.score.runs}/${innings.score.wickets}`),
        node('p', 'empty', `Innings ${innings.innings} · ${Math.floor(innings.legal / 6)}.${innings.legal % 6} overs · ${innings.extras} extras · ${innings.complete ? 'Finished' : 'In progress'}`));
      if (!innings.complete) section.append(node('p', 'empty', `Partnership: ${innings.partnership} from ${innings.partnershipBalls} balls`));
      const tables = [
        ['Batting', ['Batter', 'R', 'B', '4s', '6s', 'SR'], innings.batting.map(b => [b.name + (b.out ? ' (out)' : '*'), b.runs, b.balls, b.fours, b.sixes, b.strikeRate])],
        ['Bowling', ['Bowler', 'O', 'M', 'R', 'W', 'Econ'], innings.bowling.map(b => [b.name, b.overs, b.maidens, b.runs, b.wickets, b.economy])]
      ];
      for (const [title, headings, rows] of tables) {
        section.append(node('h4', '', title));
        const wrap = node('div', 'table-wrap'), table = node('table', 'stats-table');
        const head = table.createTHead().insertRow();
        headings.forEach(h => { const th = node('th', '', h); th.scope = 'col'; head.append(th); });
        const body = table.createTBody();
        rows.forEach(values => {
          const row = body.insertRow();
          values.forEach(value => { row.insertCell().textContent = value; });
        });
        wrap.append(table); section.append(wrap);
      }
      content.append(section);
    }
    content.querySelectorAll('.table-wrap').forEach((wrap, i) => {
      // A table that scrolls must be reachable by keyboard.
      wrap.tabIndex = 0;
      wrap.setAttribute('role', 'region');
      wrap.setAttribute('aria-label', `${wrap.previousElementSibling.textContent}, ${wrap.closest('section').querySelector('h3').textContent.split(' · ')[0]}`);
      wrap.scrollLeft = scrolled[i] || 0;
      if (i === focused) wrap.focus({ preventScroll: true });
    });
  } catch {
    if (request === cardRequest && !$('scorecard').hidden) {
      const message = node('p', 'empty', 'Scorecard unavailable. Please try again.');
      message.setAttribute('role', 'alert');
      $('scorecard-content').replaceChildren(message);
    }
  }
}
function connect() {
  clearTimeout(timer);
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?matchId=${matchId}&since=${lastSeq}`);
  socket.onopen = () => { connectedAt = Date.now(); retry = 0; connection('Live connected', true); $('notice').hidden = true; };
  socket.onmessage = e => { try { accept(JSON.parse(e.data)); } catch { connection('Feed error'); } };
  socket.onclose = () => {
    connection('Reconnecting…');
    text('notice', 'Reconnecting… Your missed deliveries will be replayed.');
    $('notice').hidden = false;
    timer = setTimeout(connect, Math.min(15000, 1000 * 2 ** retry++) + Math.random() * 500);
  };
  socket.onerror = () => socket.close();
}
async function loadRanks() {
  try {
    const res = await fetch(`/api/matches/${matchId}/leaderboard`);
    if (!res.ok) throw Error();
    const { leaderboard } = await res.json();
    $('rank-list').replaceChildren(...(leaderboard.length ? leaderboard.map(r =>
      node('div', 'rank-row', `${r.rank}. ${r.name}: ${r.points} points`)) :
      [node('p', 'empty', 'No scored predictions yet.')]));
  } catch { text('rank-list', 'Leaderboard unavailable. Try again later.'); }
}
const tabs = [...$('tabs').querySelectorAll('[role=tab]')];
$('tabs').addEventListener('click', e => {
  const button = e.target.closest('[data-tab]');
  if (!button) return;
  for (const b of tabs) {
    b.setAttribute('aria-selected', b === button);
    b.tabIndex = b === button ? 0 : -1;
    $(b.dataset.tab).hidden = b !== button;
  }
  if (button.dataset.tab === 'ranks') loadRanks();
  if (button.dataset.tab === 'scorecard') loadScorecard();
});
$('tabs').addEventListener('keydown', e => {
  const at = tabs.indexOf(e.target);
  const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (at < 0 || to === undefined) return;
  e.preventDefault();
  const next = tabs[(to + tabs.length) % tabs.length];
  next.focus();
  next.click();
});
$('round-select').addEventListener('change', e => { selectedRound = Number(e.target.value); loadScorecard(); });
$('language').addEventListener('change', render);
async function start() {
  try {
    const res = await fetch('/api/matches');
    if (!res.ok) throw Error();
    match = (await res.json()).matches.find(m => m.id === matchId);
    teams = [match.teamA, match.teamB];
    renderLineups();
    const feed = await fetch(`/api/matches/${matchId}/balls?since=${Math.max(0, match.seq - 400)}`);
    if (!feed.ok) throw Error();
    balls = (await feed.json()).balls;
    lastSeq = balls.at(-1)?.seq || 0;
    const last = balls.at(-1);
    if (last && last.round >= match.round) match = { ...match, round: last.round, innings: last.innings, score: last.score, legalBalls: last.legalBalls, runRate: last.runRate };
    render(); save(); connect(); loadScorecard();
  } catch {
    try {
      const cached = JSON.parse(localStorage.getItem('krikbuzz-' + matchId));
      if (cached) {
        match = cached.match; balls = cached.balls; lastSeq = balls.at(-1)?.seq || 0; render();
      }
    } catch {}
    connection('Offline');
    text('notice', 'Live data unavailable. Retrying shortly. A saved score may be shown.');
    $('notice').hidden = false;
    setTimeout(start, 5000);
  }
}
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// Save a copy of the scorecard so it opens offline even if this tab was never visited.
navigator.serviceWorker?.ready.then(() => setTimeout(() => {
  const id = new URLSearchParams(location.search).get('match') || 'demo';
  fetch(`/api/matches/${id}/scorecard`).catch(() => {});
}, 2000));
