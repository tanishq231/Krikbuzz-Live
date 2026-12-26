import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { WebSocket } from 'ws';
import { createApp } from '../server/src/app.js';
import { createAuth } from '../server/src/auth/auth.js';
import { attachHub } from '../server/src/realtime/hub.js';
import { BallStore } from '../server/src/simulator/store.js';
import { createBowler } from '../server/src/simulator/simulator.js';
import { answerQuestion, locallyAbusive } from '../server/src/ai/grounding.js';
import { supportedLine } from '../server/src/ai/commentary.js';
import { createModerationProvider, submitModeratedChat } from '../server/src/ai/moderation.js';
import { scorecardFor } from '../server/src/scoring/scorecard.js';

async function start(store) {
  const server = createApp(store);
  const hub = attachHub(server, store);
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  return { hub, port, stop: async () => { hub.close(); await new Promise(done => server.close(done)); store.close(); } };
}
const raw = (port, data) => new Promise(done => {
  const socket = net.connect(port, '127.0.0.1', () => socket.write(data, 'latin1'));
  socket.on('error', () => {});
  socket.on('data', () => {});
  setTimeout(() => { socket.destroy(); done(); }, 200);
});

test('a bad path or bad WebSocket frame does not stop the server', async () => {
  const app = await start(new BallStore());
  try {
    await raw(app.port, 'GET // HTTP/1.1\r\nHost: x\r\n\r\n');
    await raw(app.port, 'GET /ws?matchId=demo HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n\x81\x05abcde');
    assert.equal((await fetch(`http://127.0.0.1:${app.port}/api/health`)).status, 200);
  } finally { await app.stop(); }
});

test('a long replay stays in order while new balls arrive', async () => {
  const store = new BallStore();
  for (let i = 0; i < 1500; i++) createBowler(store, () => {})();
  const app = await start(store);
  const publish = (message, id) => app.hub.publish(message, id);
  const bowl = createBowler(store, publish);
  const seqs = [];
  const socket = new WebSocket(`ws://127.0.0.1:${app.port}/ws?matchId=demo&since=0`);
  let ticker;
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('Replay timed out')), 10000);
      socket.on('open', () => { let n = 0; ticker = setInterval(() => { if (n++ < 20) bowl(); }, 1); });
      socket.on('message', data => {
        const message = JSON.parse(data);
        if (message.type === 'ball') seqs.push(message.seq);
        if (seqs.length === 1520) { clearTimeout(timeout); resolve(); }
      });
    });
    assert.deepEqual(seqs, Array.from({ length: 1520 }, (_, i) => i + 1));
  } finally { clearInterval(ticker); socket.terminate(); await app.stop(); }
});

test('old matches are dropped and sequences keep rising', () => {
  const store = new BallStore(':memory:', { keepMatches: 2 });
  for (let i = 0; i < 80; i++) store.append({ isWicket: true });
  assert.equal(store.rounds('demo').length, 2);
  assert.equal(store.last('demo').seq, 80);
  store.close();
});

test('Ask answers the question asked, or refuses', () => {
  const store = new BallStore();
  store.append({ runs: 4 });
  const ask = q => answerQuestion(store, 'demo', q).answer;
  const refused = "The match data can't answer that.";
  for (const q of ['How many runs has Virat Kohli scored?', 'How many runs has Rohit Sharma scored?',
    'Will India score 200 today?', 'Who will be the top scorer?', 'what was the score yesterday', 'Did Babar score?',
    'How many runs in over 3?']) assert.equal(ask(q), refused, q);
  assert.match(ask('How many runs has Abhishek scored?'), /Abhishek Sharma has not batted|Abhishek Sharma has scored/);
  assert.equal(ask('How many runs has Vaibhav scored?'), 'Vaibhav Sooryavanshi has scored 4 runs.');
  assert.match(ask('Who was the top scorer in the first innings?'), /Vaibhav Sooryavanshi leads/);
  assert.match(ask('How many wickets did Jasprit Bumrah take?'), /Jasprit Bumrah has not bowled/);
  assert.match(ask('How many runs did Sufyan Moqim concede?'), /Sufyan Moqim has not bowled|conceded/);
  assert.equal(ask('How many sixes have been hit?'), '0 sixes have been hit.');
  assert.equal(ask('What is the score?'), 'The score is 4/0 after 0.1 overs.');
  assert.match(ask('First innings score?'), /India: 4\/0/);
  store.close();
});

test('no bowler exceeds four overs and no-balls count as faced', () => {
  const store = new BallStore();
  store.append({ extraType: 'no-ball', runs: 4 });
  for (let i = 0; i < 120; i++) store.append({});
  const [innings] = scorecardFor(store, 'demo').innings;
  assert.ok(innings.bowling.every(bowler => bowler.legal <= 24));
  assert.equal(innings.batting[0].balls > 0, true);
  store.close();
});

test('commentary that adds facts is rejected', () => {
  const ball = { batter: 'Sanju Samson', bowler: 'Abrar Ahmed', runs: 1, extraType: null, isWicket: false };
  for (const line of ['Sanju Samson brings up his fifty!', 'Hat-trick for Abrar Ahmed!', 'Virat Kohli pushes a single.',
    'Kohli takes a single.', 'A huge six from Sanju Samson!', 'Sanju Samson is out!'])
    assert.equal(supportedLine(line, ball), false, line);
  assert.equal(supportedLine('Sanju Samson works a single off Abrar Ahmed.', ball), true);
});

test('moderation and abusive names', async () => {
  for (const text of ['go die', 'gandu', 'madar chod', 'f.u.c.k you', 'तू कुत्ता है']) assert.equal(locallyAbusive(text), true, text);
  for (const text of ['What a shot', 'India need a big over', 'शानदार छक्का', 'Gandhi Maidan is packed'])
    assert.equal(locallyAbusive(text), false, text);
  const original = globalThis.fetch;
  const moderate = createModerationProvider({ key: 'test' });
  try {
    for (const [data, verdict] of [[{ candidates: [{ content: { parts: [{ text: 'ABUSE.' }] } }] }, 'abuse'],
      [{ promptFeedback: { blockReason: 'SAFETY' } }, 'abuse']]) {
      globalThis.fetch = async () => ({ ok: true, json: async () => data });
      assert.equal(await moderate('you people'), verdict);
    }
  } finally { globalThis.fetch = original; }
  const store = new BallStore();
  let calls = 0;
  const results = await Promise.all(Array.from({ length: 20 }, () =>
    submitModeratedChat(store.features, { id: '1', name: 'M' }, 'demo', 'hi', async () => { calls++; return 'ok'; })));
  assert.equal(calls, 5);
  assert.equal(results.filter(r => r.status === 429).length, 15);
  const auth = createAuth(store.db);
  assert.equal(auth.signup({ email: 'a@b.com', password: 'password-1', name: 'fuck you' }).status, 400);
  store.close();
});

test('a "who" question is answered with a name or refused, never with a count', () => {
  const store = new BallStore();
  for (const runs of [6, 4, 1, 0, 0, 0]) store.append({ runs });
  const ask = q => answerQuestion(store, 'demo', q).answer;
  assert.match(ask('Who hit the most sixes?'), /has hit the most sixes this innings: 1\./);
  assert.match(ask('Who bowled the last over?'), /bowled over 1\./);
  assert.match(ask('What is the strike rate of the top scorer?'), /strike rate of/);
  assert.equal(ask('Who hit the last six?'), "The match data can't answer that.");
  assert.equal(ask('How many sixes have been hit?'), '1 sixes have been hit.');
  store.close();
});
