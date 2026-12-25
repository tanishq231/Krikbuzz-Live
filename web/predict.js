const $ = id => document.getElementById(id);
const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });
const matchId = new URLSearchParams(location.search).get('match') || 'demo';
const url = `/api/matches/${matchId}/predictions`;
const buttons = [...document.querySelectorAll('[data-bucket]')];
let next = null, picked = null, slot = '', request = 0;
const session = () => { try { return JSON.parse(sessionStorage.getItem('kb-session')); } catch { return null; } };
const auth = () => ({ Authorization: `Bearer ${session()?.token}` });
const same = p => next && p.round === next.round && p.innings === next.innings && p.over === next.over;

function paint() {
  const state = !session() ? '' : picked ? 'Selected, pending' : next ? 'Open' : 'Locked';
  $('pick-state').textContent = state;
  $('pick-state').dataset.state = state.split(',')[0].toLowerCase();
  for (const b of buttons) {
    b.setAttribute('aria-pressed', b.dataset.bucket === picked);
    b.setAttribute('aria-disabled', !!picked || (!!session() && !next));
  }
}
async function load() {
  const current = ++request;
  if (!session()) {
    next = picked = null;
    $('history').replaceChildren();
    $('pick-total').textContent = '';
    $('pick-status').textContent = 'Log in to make a pick.';
    return paint();
  }
  try {
    const res = await fetch(url, { headers: auth() });
    const data = await res.json();
    if (current !== request) return;
    if (!res.ok) throw Error(data.error);
    next = data.next;
    picked = data.picks.find(same)?.bucket ?? null;
    $('next-over').textContent = next ? `Innings ${next.innings}, over ${next.over}` : 'No more overs to predict in this innings';
    $('pick-status').textContent = picked ? `Your pick: ${picked} runs. Locked in.` : next ? 'Choose before the over starts.' : 'Picks reopen for the next innings.';
    $('pick-total').textContent = `${data.total} points`;
    $('history').replaceChildren(...(data.picks.length ? data.picks.map(p => {
      const state = p.status === 'pending' && !same(p) ? 'locked' : p.status;
      const item = el('li', '', state), label = el('span', `Match ${p.round}, innings ${p.innings}, over ${p.over}`);
      label.append(el('small', p.status === 'scored' ? `You picked ${p.bucket}.${p.runs === null ? '' : ` The over made ${p.runs}.`}` : `You picked ${p.bucket}.`));
      item.append(label, el('b', p.status === 'scored' ? `+${p.points}` : p.status === 'void' ? 'Not played' : state === 'locked' ? 'Locked, over in play' : 'Pending'));
      return item;
    }) : [el('li', 'No picks yet. Your results will appear here.')]));
  } catch (error) {
    if (current === request) $('pick-status').textContent = error.message || 'Could not load your picks.';
  }
  paint();
}
for (const button of buttons) button.onclick = async () => {
  if (!session()) return $('login-open').click();
  if (!next || button.getAttribute('aria-disabled') === 'true') return;
  for (const b of buttons) b.setAttribute('aria-disabled', true);
  $('pick-status').textContent = 'Saving your pick…';
  try {
    const res = await fetch(url, { method: 'POST', headers: auth(),
      body: JSON.stringify({ round: next.round, innings: next.innings, over: next.over, bucket: button.dataset.bucket }) });
    const data = await res.json();
    await load();
    if (!res.ok) $('pick-status').textContent = data.error;
  } catch {
    $('pick-status').textContent = 'Not saved. Check your connection and try again.';
    paint();
  }
};
document.addEventListener('next-over', ({ detail }) => {
  const key = `${detail.innings}:${detail.over}`;
  if (key !== slot) { slot = key; load(); }
});
document.addEventListener('scored', load);
document.addEventListener('session', load);
load();

// Match points are the default ranking; this is the separate total across matches.
async function loadOverall() {
  try {
    const { leaderboard } = await (await fetch('/api/leaderboard')).json();
    $('overall-list').replaceChildren(...(leaderboard.length ? leaderboard.slice(0, 20).map(r =>
      el('div', `${r.rank}. ${r.name}: ${r.points} points`, 'rank-row')) : [el('p', 'No scored predictions yet.', 'empty')]));
  } catch { $('overall-list').textContent = 'Overall leaderboard unavailable.'; }
}
document.querySelector('[data-tab="ranks"]').addEventListener('click', loadOverall);
document.addEventListener('scored', loadOverall);
