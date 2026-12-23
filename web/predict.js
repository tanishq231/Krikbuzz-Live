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
  for (const b of buttons) {
    b.setAttribute('aria-pressed', b.dataset.bucket === picked);
    b.disabled = !!picked || (!!session() && !next);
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
      const item = el('li'), label = el('span', `Match ${p.round}, innings ${p.innings}, over ${p.over}`);
      label.append(el('small', p.status === 'scored' ? `You picked ${p.bucket}. The over made ${p.runs}.` : `You picked ${p.bucket}.`));
      item.append(label, el('b', p.status === 'scored' ? `+${p.points}` : p.status === 'void' ? 'Not played' : 'Pending'));
      return item;
    }) : [el('li', 'No picks yet. Your results will appear here.')]));
  } catch (error) {
    if (current === request) $('pick-status').textContent = error.message || 'Could not load your picks.';
  }
  paint();
}
for (const button of buttons) button.onclick = async () => {
  if (!session()) return $('login-open').click();
  if (!next) return;
  for (const b of buttons) b.disabled = true;
  $('pick-status').textContent = 'Saving your pick…';
  try {
    const res = await fetch(url, { method: 'POST', headers: auth(),
      body: JSON.stringify({ innings: next.innings, over: next.over, bucket: button.dataset.bucket }) });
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
