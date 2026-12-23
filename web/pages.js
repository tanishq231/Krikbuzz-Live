const $ = id => document.getElementById(id);
const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
const card = (...lines) => {
  const box = el('article', '', 'card');
  box.append(...lines);
  return box;
};
function table(headings, rows) {
  const wrap = el('div', '', 'table-wrap card'), t = el('table');
  const head = t.createTHead().insertRow();
  head.append(...headings.map(h => el('th', h)));
  const body = t.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
  wrap.append(t);
  return wrap;
}
const result = r => card(el('small', `${r.teams.join(' v ')}, match ${r.round}`), el('h3', r.result), el('p', r.scores.join(' | ')));

const pages = {
  schedule: ['Tournament schedule', (data, matches) => {
    const playing = new Set(matches.flatMap(m => [m.teamA, m.teamB]));
    return [...matches.map(m => card(el('small', `Match ${m.matchNo}, live now`), el('h3', `${m.teamA} v ${m.teamB}`))),
      card(el('small', 'Waiting for the next draw'), el('h3', data.squads.map(t => t.name).filter(name => !playing.has(name)).join(', ')),
        el('p', 'When a match ends, two free teams are drawn for the next one.'))];
  }],
  archives: ['Archives', data => data.results.map(result)],
  news: ['News', data => data.results.slice(0, 8).map(r =>
    card(el('h3', r.result), el('p', `${r.star}. Final scores: ${r.scores.join(', ')}.`), el('small', 'Written from match data')))],
  series: ['T20 World Series', data => [table(['Team', 'P', 'W', 'L', 'T', 'Pts'],
    data.table.map(t => [t.name, t.played, t.won, t.lost, t.tied, t.points]))]],
  teams: ['Teams', data => data.squads.map(team => {
    const list = el('ol');
    list.append(...team.players.map(p => el('li', p)));
    return card(el('h3', team.name), list);
  })],
  rankings: ['Rankings', data => [
    el('h3', 'Most runs'), table(['Batter', 'Team', 'Runs'], data.batters.map(p => [p.name, p.team, p.runs])),
    el('h3', 'Most wickets'), table(['Bowler', 'Team', 'Wickets'], data.bowlers.map(p => [p.name, p.team, p.wickets]))]]
};

let request = 0;
async function show() {
  const key = location.hash.slice(1), page = pages[key], current = ++request;
  document.body.classList.toggle('browsing', !!page);
  $('page').hidden = !page;
  for (const link of document.querySelectorAll('#menu a'))
    link.toggleAttribute('data-active', link.hash.slice(1) === (page ? key : ''));
  if (!page) return;
  $('page').replaceChildren(el('h2', page[0]), el('p', 'Loading…'));
  try {
    const get = async path => { const res = await fetch(path); if (!res.ok) throw Error(); return res.json(); };
    const [data, { matches }] = await Promise.all([get('/api/center'), get('/api/matches')]);
    if (current !== request) return;
    const items = page[1](data, matches);
    const grid = el('div', '', ['series', 'rankings'].includes(key) ? '' : 'page-grid');
    grid.append(...items);
    $('page').replaceChildren(el('h2', page[0]), items.length ? grid : el('p', 'Nothing yet. Check back after a match finishes.'));
  } catch {
    if (current === request) $('page').replaceChildren(el('h2', page[0]), el('p', 'Could not load this page. Check your connection and try again.'));
  }
}
addEventListener('hashchange', show);
show();

for (const button of document.querySelectorAll('#language button')) button.onclick = () => {
  $('language').value = button.dataset.lang;
  for (const b of $('language').children) b.setAttribute('aria-pressed', b === button);
  $('language').dispatchEvent(new Event('change'));
};
