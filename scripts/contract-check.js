// Checks the required API on a running site:
//   node scripts/contract-check.js https://your-app.onrender.com
// To check the admin route too, set ADMIN_EMAIL and ADMIN_PASSWORD first.
const site = process.argv[2]?.replace(/\/$/, '');
if (!site) { console.log('Usage: node scripts/contract-check.js <site address>'); process.exit(1); }
const wait = ms => new Promise(done => setTimeout(done, ms));
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`); if (!ok) failed++; };
async function call(path, body, token) {
  const response = await fetch(site + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    signal: AbortSignal.timeout(90000) });
  return { status: response.status, data: await response.json().catch(() => ({})) };
}
async function listen(since, ms) {
  const balls = [];
  const socket = new WebSocket(`${site.replace(/^http/, 'ws')}/ws?matchId=demo&since=${since}`);
  socket.onmessage = event => { const m = JSON.parse(event.data); if (m.type === 'ball') balls.push({ seq: m.seq, at: Date.now() }); };
  await wait(ms);
  socket.close();
  return balls;
}
const inOrder = balls => balls.every((ball, i) => !i || ball.seq === balls[i - 1].seq + 1);

const health = await call('/api/health');
check('health', health.data.status === 'ok', health.status);

const email = `check-${Date.now()}@example.com`, password = 'check-pass-123';
const signup = await call('/api/auth/signup', { email, password, name: 'Checker' });
check('signup returns token and user', !!signup.data.token && !!signup.data.user, signup.status);
const login = await call('/api/auth/login', { email, password });
check('login returns token and user', !!login.data.token && !!login.data.user, login.status);
check('wrong password is rejected', (await call('/api/auth/login', { email, password: 'wrong-pass-1' })).status === 401);
const token = login.data.token;

check('match list', (await call('/api/matches')).status === 200);
const all = (await call('/api/matches/demo/balls?since=0')).data.balls ?? [];
const later = (await call(`/api/matches/demo/balls?since=${all.at(-1)?.seq - 5}`)).data.balls ?? [];
check('balls?since returns only later balls', later.length >= 5 && later[0].seq === all.at(-1).seq - 4, `${later.length} balls`);

const last = later.at(-1)?.seq ?? 0;
const first = await listen(last, 10000);
check('WebSocket sends balls in order', first.length >= 2 && inOrder(first), `${first.length} balls`);
const gap = Math.max(0, ...first.slice(2).map((ball, i) => ball.at - first[i + 1].at));
check('live balls at most 3.5 s apart', gap < 3500, `${gap} ms`);
await wait(7000);
const resumeAt = first.at(-1)?.seq ?? last;
const again = await listen(resumeAt, 6000);
check('reconnect replays every missed ball', again[0]?.seq === resumeAt + 1 && inOrder(again), `expected ${resumeAt + 1}, got ${again[0]?.seq}`);

check('prediction needs a login', (await call('/api/matches/demo/predictions', { innings: 1, over: 2, bucket: '0-5' })).status === 401);
let picked;
for (let attempt = 0; attempt < 8 && picked?.status !== 201; attempt++) {
  const { next } = (await call('/api/matches/demo/predictions', null, token)).data;
  if (next) {
    const pick = { innings: next.innings, over: next.over, bucket: '6-10' };
    picked = await call('/api/matches/demo/predictions', pick, token);
    if (picked.status === 201)
      check('second pick for the same over is refused', (await call('/api/matches/demo/predictions', pick, token)).status === 409);
  }
  if (picked?.status !== 201) await wait(5000);
}
check('prediction saved', picked?.status === 201, picked?.status);
check('leaderboard', (await call('/api/matches/demo/leaderboard')).status === 200);

const chat = text => call('/api/matches/demo/chat', { text }, token);
check('chat message accepted', (await chat('Great shot')).status === 201);
check('abuse blocked with 422', (await chat('you are an idiot')).status === 422);
const statuses = [];
for (let i = 0; i < 6; i++) statuses.push((await chat(`Come on ${i}`)).status);
check('rate limit gives 429', statuses.includes(429), statuses.join(','));

const ask = async question => (await call('/api/matches/demo/ask', { question })).data.answer;
const top = await ask('Who is the top scorer?');
check('ask answers from data', /\d/.test(top ?? ''), top);
const unknown = await ask('What is the weather?');
check('ask refuses what data cannot answer', /can't answer/.test(unknown ?? ''), unknown);

check('simulate refuses a fan', (await call('/api/matches/demo/simulate', {}, token)).status === 403);
if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
  const admin = await call('/api/auth/login', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
  check('simulate allows the admin', (await call('/api/matches/demo/simulate', {}, admin.data.token)).status === 200, admin.status);
} else console.log('SKIP  admin simulate (set ADMIN_EMAIL and ADMIN_PASSWORD)');

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
