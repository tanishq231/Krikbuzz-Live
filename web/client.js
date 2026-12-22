const $ = id => document.getElementById(id);
let match = null, balls = [], lastSeq = 0, socket, retry = 0, timer;
let teams = ['India', 'Pakistan'];
const flags = ['🇮🇳', '🇵🇰'];
function renderLineups() {
  if (!match?.rosters) return;
  const cards = match.rosters.map((players, index) => {
    const section = node('div', 'roster');
    section.append(node('h3', '', `${flags[index]} ${teams[index]}`));
    const list = node('ol', 'players');
    players.forEach(player => list.append(node('li', '', player)));
    section.append(list);
    return section;
  });
  $('lineups').replaceChildren(...cards);
}
const hi = b => b.isWicket ? 'Wicket gir gaya!' : b.extraType === 'wide' ? 'Wide ball.' :
  b.extraType === 'no-ball' ? 'No ball.' : b.runs === 4 ? 'Shaandaar chauka!' :
  b.runs === 6 ? 'Zabardast chhakka!' : b.runs === 0 ? 'Dot ball.' : `${b.runs} run bane.`;
function text(id, value) { $(id).textContent = value; }
function node(tag, className, value) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (value !== undefined) el.textContent = value;
  return el;
}
function chip(b) {
  const value = b.isWicket ? 'W' : b.extraType === 'wide' ? 'Wd' : b.extraType === 'no-ball' ? `Nb${b.runs || ''}` : String(b.runs);
  return node('span', 'chip ' + (b.isWicket ? 'wicket' : b.extras ? 'extra' : b.runs >= 4 ? 'boundary' : ''), value);
}
function render() {
  if (!match) return;
  const batting = match.innings - 1;
  text('team', `${flags[batting]} ${teams[batting]}`);
  text('score', `${match.score?.runs ?? match.runs}/${match.score?.wickets ?? match.wickets}`);
  const legal = match.legalBalls ?? match.legal ?? 0;
  text('overs', `${Math.floor(legal / 6)}.${legal % 6}`);
  text('rate', Number(match.runRate || 0).toFixed(2));
  text('innings', `${match.innings} / 2`);
  text('round', `Round ${match.round}`);
  text('opponent', `vs ${flags[1 - batting]} ${teams[1 - batting]}`);
  const lastBall = balls.at(-1);
  const nextOver = Math.floor(legal / 6) + (legal % 6 || lastBall?.extras ? 2 : 1);
  text('next-over', nextOver > 20 ? 'Innings ending · Awaiting next innings' : `Innings ${match.innings} · Next over ${nextOver}`);
  const current = balls.filter(b => b.round === match.round && b.innings === match.innings);
  const last = current.at(-1);
  const over = last && !last.inningsEnded && (last.extras || last.legalBalls % 6) ? last.over : null;
  $('over-balls').replaceChildren(...current.filter(b => b.over === over).map(chip));
  if (!over) $('over-balls').append(node('span', 'empty', 'Ready'));
  const feed = $('feed');
  feed.replaceChildren();
  if (!current.length) feed.append(node('p', 'empty', 'Waiting for the first delivery…'));
  for (const b of [...current].reverse().slice(0, 30)) {
    const row = node('div', 'delivery');
    row.append(node('span', 'when', `${b.over - 1}.${b.ball}`));
    const detail = node('div');
    detail.append(node('p', '', $('language').value === 'hi' ? hi(b) : b.commentary),
      node('small', '', `${b.bowler} to ${b.batter}`));
    row.append(detail, chip(b));
    feed.append(row);
  }
  const overs = new Map();
  for (const b of current) {
    const v = overs.get(b.over) || { runs: 0, wicket: false };
    v.runs += b.runs + b.extras;
    v.wicket ||= b.isWicket;
    overs.set(b.over, v);
  }
  const graph = $('graph');
  graph.replaceChildren();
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
function save() {
  try { localStorage.setItem('krikbuzz-snapshot', JSON.stringify({ match, balls: balls.slice(-500) })); } catch {}
}
function connection(label, online = false) {
  $('connection').classList.toggle('online', online);
  $('connection').replaceChildren(node('i'), document.createTextNode(' ' + label));
}
function accept(b) {
  if (b.type === 'commentary') {
    const found = balls.find(x => x.seq === b.seq);
    if (found) { found.commentary = b.commentary; render(); }
    return;
  }
  if (b.type === 'leaderboard') { if (!$('ranks').hidden) loadRanks(); return; }
  if (b.type !== 'ball' || b.seq <= lastSeq) return;
  balls.push(b); lastSeq = b.seq;
  match = { ...match, round: b.round, innings: b.innings, score: b.score, legalBalls: b.legalBalls, runRate: b.runRate };
  render(); save();
}
function connect() {
  clearTimeout(timer);
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?matchId=demo&since=${lastSeq}`);
  socket.onopen = () => { retry = 0; connection('Live connected', true); $('notice').hidden = true; };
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
    const res = await fetch('/api/matches/demo/leaderboard');
    if (!res.ok) throw Error();
    const { leaderboard } = await res.json();
    $('rank-list').replaceChildren(...(leaderboard.length ? leaderboard.map(r =>
      node('div', 'rank-row', `#${r.rank}  ·  ${r.name} — ${r.points} pts`)) :
      [node('p', 'empty', 'No scored predictions yet.')]));
  } catch { text('rank-list', 'Leaderboard unavailable. Try again later.'); }
}
$('tabs').addEventListener('click', e => {
  const button = e.target.closest('[data-tab]');
  if (!button) return;
  for (const b of $('tabs').querySelectorAll('button')) {
    if (b === button) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    $(b.dataset.tab).hidden = b !== button;
  }
  if (button.dataset.tab === 'ranks') loadRanks();
});
$('language').addEventListener('change', render);
async function start() {
  try {
    const res = await fetch('/api/matches');
    if (!res.ok) throw Error();
    match = (await res.json()).matches[0];
    teams = [match.teamA, match.teamB];
    renderLineups();
    const feed = await fetch('/api/matches/demo/balls');
    if (!feed.ok) throw Error();
    balls = (await feed.json()).balls;
    lastSeq = balls.at(-1)?.seq || 0;
    const last = balls.at(-1);
    if (last && last.round >= match.round) match = { ...match, round: last.round, innings: last.innings, score: last.score, legalBalls: last.legalBalls, runRate: last.runRate };
    render(); save(); connect();
  } catch {
    try {
      const cached = JSON.parse(localStorage.getItem('krikbuzz-snapshot'));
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
