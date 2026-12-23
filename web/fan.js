const $ = id => document.getElementById(id);
const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls || '' });
let session = null, next = null;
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
  $('account-form').hidden = !!value;
  $('logout').hidden = !value;
  $('who').textContent = value ? `Playing as ${value.user.name}` : 'Log in to predict, chat and ask.';
}
async function run(status, task) {
  try { $(status).textContent = await task() || ''; }
  catch (error) { $(status).textContent = error.message || 'Could not connect. Try again.'; }
}
$('account-form').addEventListener('submit', e => {
  e.preventDefault();
  const action = e.submitter?.value || 'login';
  run('who', async () => {
    setSession(await post(`/api/auth/${action}`, Object.fromEntries(new FormData(e.target))));
    e.target.reset();
    return $('who').textContent;
  });
});
$('logout').onclick = () => setSession(null);
for (const button of document.querySelectorAll('[data-bucket]')) button.onclick = () => run('pick-status', async () => {
  const pick = { ...next, bucket: button.dataset.bucket };
  await post('/api/matches/demo/predictions', pick);
  return `Picked ${pick.bucket} runs for innings ${pick.innings}, over ${pick.over}.`;
});
const seen = new Set();
function addMessage(m) {
  if (seen.has(m.id)) return;
  seen.add(m.id);
  const item = el('li', '');
  item.append(el('b', m.name), el('span', m.text));
  $('messages').append(item);
  while ($('messages').children.length > 100) $('messages').firstChild.remove();
}
$('chat-form').addEventListener('submit', e => {
  e.preventDefault();
  run('chat-status', async () => {
    addMessage((await post('/api/matches/demo/chat', { text: $('chat-text').value })).message);
    e.target.reset();
  });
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
    const { answer, supporting } = await post('/api/matches/demo/ask', { question });
    reply.textContent = answer;
    if (supporting.length) reply.append(el('small', `From ${supporting.length} saved deliveries`));
  } catch (error) { reply.textContent = error.message || 'Could not connect. Try again.'; }
}
$('ask-form').addEventListener('submit', e => {
  e.preventDefault();
  ask($('question').value);
  e.target.reset();
});
for (const chip of document.querySelectorAll('.suggest button')) chip.onclick = () => ask(chip.textContent);
document.addEventListener('next-over', e => {
  next = e.detail;
  for (const b of document.querySelectorAll('[data-bucket]')) b.disabled = next.over > 20;
});
document.addEventListener('feed', ({ detail }) => {
  if (detail.type === 'chat') addMessage(detail);
  if (detail.type === 'summary') {
    $('summary').hidden = false;
    $('summary').replaceChildren(el('h2', `Innings ${detail.innings} summary`), ...detail.highlights.map(h => el('p', h)));
  }
});
fetch('/api/matches/demo/chat').then(r => r.json()).then(d => d.messages.forEach(addMessage)).catch(() => {});
setSession(session);
