import { venueFor } from './venues.js';
const $ = id => document.getElementById(id);
const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls || '' });
const matchId = new URLSearchParams(location.search).get('match') || 'demo';
let session = null;
try { session = JSON.parse(sessionStorage.getItem('kb-session')); } catch {}

async function post(path, body) {
  const res = await fetch(path, { method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(session && { Authorization: `Bearer ${session.token}` }) } });
  const data = await res.json();
  if (res.status === 401 && session) setSession(null);
  if (!res.ok) throw Error(data.error);
  return data;
}
function setSession(value) {
  session = value;
  try { value ? sessionStorage.setItem('kb-session', JSON.stringify(value)) : sessionStorage.removeItem('kb-session'); } catch {}
  document.dispatchEvent(new Event('session'));
  $('login-open').hidden = !!value;
  $('logout').hidden = !value;
  $('who').textContent = value ? value.user.name : '';
}
async function run(status, task) {
  try { $(status).textContent = await task() || ''; }
  catch (error) { $(status).textContent = error.message || 'Could not connect. Try again.'; }
}
let signup = false;
const field = name => $('account-form').elements[name];
function showPassword(show) {
  $('password').type = show ? 'text' : 'password';
  $('reveal').textContent = show ? 'Hide' : 'Show';
  $('reveal').setAttribute('aria-pressed', show);
}
function setMode(value) {
  signup = value;
  $('account-title').textContent = signup ? 'Create your account' : 'Welcome back';
  $('account-sub').textContent = signup ? 'It takes a few seconds to join the match.' : 'Log in to predict overs and join the chat.';
  $('name-field').hidden = !signup;
  field('name').required = signup;
  field('password').autocomplete = signup ? 'new-password' : 'current-password';
  field('password').minLength = signup ? 8 : 0;
  field('password').placeholder = signup ? 'At least 8 characters' : 'Your password';
  $('account-submit').textContent = signup ? 'Create account' : 'Log in';
  $('switch-text').textContent = signup ? 'Already have an account?' : 'New to Krikbuzz?';
  $('switch').textContent = signup ? 'Log in' : 'Create an account';
  $('account-status').textContent = '';
}
$('account-form').addEventListener('submit', async e => {
  e.preventDefault();
  const button = $('account-submit');
  button.disabled = true;
  button.textContent = 'Please wait…';
  await run('account-status', async () => {
    setSession(await post(`/api/auth/${signup ? 'signup' : 'login'}`, Object.fromEntries(new FormData(e.target))));
    e.target.reset();
    $('account').close();
  });
  button.disabled = false;
  button.textContent = signup ? 'Create account' : 'Log in';
});
$('switch').onclick = () => setMode(!signup);
$('reveal').onclick = () => showPassword($('password').type === 'password');
$('login-open').onclick = () => { setMode(false); showPassword(false); $('account').showModal(); };
$('account-close').onclick = () => $('account').close();
setMode(false);
$('logout').onclick = () => setSession(null);
const seen = new Set();
function addMessage(m) {
  if (seen.has(m.id)) return;
  seen.add(m.id);
  const item = el('li', '');
  item.append(el('b', m.name), el('span', m.text));
  $('messages').append(item);
  while ($('messages').children.length > 100) $('messages').firstChild.remove();
}
let sending = false;
$('chat-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (!session) { $('account').showModal(); return; }
  // The AI check can take a few seconds. A second Enter must not send the message again.
  if (sending) return;
  sending = true;
  $('chat-status').textContent = 'Sending…';
  await run('chat-status', async () => {
    addMessage((await post(`/api/matches/${matchId}/chat`, { text: $('chat-text').value })).message);
    e.target.reset();
  });
  sending = false;
});
function bubble(who, words) {
  const item = el('li', words, who);
  $('thread').append(item);
  item.scrollIntoView({ block: 'nearest' });
  return item;
}
async function ask(question) {
  bubble('me', question);
  const reply = bubble('bot', 'Checking the scorebook…');
  try {
    const { answer, supporting } = await post(`/api/matches/${matchId}/ask`, { question });
    reply.textContent = answer;
    document.dispatchEvent(new CustomEvent('answered', { detail: { question, answer } }));
    if (supporting.length) reply.append(el('small', `From ${supporting.length} saved deliveries`));
  } catch (error) { reply.textContent = error.message || 'Could not connect. Try again.'; }
}
$('ask-form').addEventListener('submit', e => {
  e.preventDefault();
  ask($('question').value);
  e.target.reset();
});
for (const chip of document.querySelectorAll('.suggest button')) chip.onclick = () => ask(chip.textContent);
document.addEventListener('feed', ({ detail }) => {
  if (detail.type === 'chat') addMessage(detail);
  if (detail.type === 'summary') {
    $('summary').hidden = false;
    $('summary').replaceChildren(el('h2', `Innings ${detail.innings} summary`), ...detail.highlights.map(h => el('p', h)));
  }
});
fetch(`/api/matches/${matchId}/chat`).then(r => r.json()).then(d => d.messages.forEach(addMessage)).catch(() => {})
  // Announce only messages that arrive after the history.
  .finally(() => setTimeout(() => $('messages').setAttribute('aria-live', 'polite'), 500));
setSession(session);
async function loadMatches() {
  try {
    const { matches } = await (await fetch('/api/matches')).json();
    const strip = $('matches');
    matches.forEach((m, index) => {
      let card = strip.children[index];
      if (!card) strip.append(card = el('a', '', 'match'));
      card.href = `/?match=${m.id}`;
      if (m.id === matchId) card.setAttribute('aria-current', 'page');
      const lines = [el('small', `Match ${m.matchNo}, live`), ...[m.teamA, m.teamB].map((team, i) => {
        const line = el('span', team);
        const score = m.innings === i + 1 ? `${m.runs}/${m.wickets}` : i === 0 ? `${m.target - 1}` : 'Yet to bat';
        line.append(el('b', ` ${score}`));
        return line;
      })];
      card.replaceChildren(...lines, el('small', venueFor(m.matchNo), 'ground'));
    });
  } catch {}
}
loadMatches();
setInterval(loadMatches, 5000);
