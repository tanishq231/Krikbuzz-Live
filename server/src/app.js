import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { handlePost } from './api.js';
import { createAuth } from './auth/auth.js';
import { createModerationProvider } from './ai/moderation.js';
import { createInterpreter } from './ai/intent.js';
import { createPush } from './push/push.js';
import { fixtures } from './scoring/cricket.js';
import { centerData } from './center.js';
import { matchCard } from './simulator/simulator.js';
import { scorecardFor } from './scoring/scorecard.js';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/pages.js', ['pages.js', 'text/javascript; charset=utf-8']],
  ['/predict.js', ['predict.js', 'text/javascript; charset=utf-8']],
  ['/venues.js', ['venues.js', 'text/javascript; charset=utf-8']],
  ['/fan.js', ['fan.js', 'text/javascript; charset=utf-8']],
  ['/client.js', ['client.js', 'text/javascript; charset=utf-8']],
  ['/extras.js', ['extras.js', 'text/javascript; charset=utf-8']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
  ['/icon-192.png', ['icon-192.png', 'image/png']],
  ['/icon-512.png', ['icon-512.png', 'image/png']],
  ['/sw.js', ['sw.js', 'text/javascript; charset=utf-8']]
]);

export function createApp(store, options = {}) {
  const deps = { store, interpret: options.interpret ?? createInterpreter(), auth: options.auth ?? createAuth(store.db), moderate: options.moderate ?? createModerationProvider(),
    push: options.push ?? createPush(store.db),
    publish: options.publish ?? (() => {}), bowl: options.bowl ?? (id => store.append({ runs: 1 }, id)) };
  function handle(request, response, send) {
    // Prefixing the origin keeps paths such as "//" from being read as a host name.
    let url;
    try { url = new URL(`http://localhost${request.url.startsWith('/') ? '' : '/'}${request.url}`); }
    catch { return send(400, { error: 'Bad request' }); }
    if (request.method === 'POST') {
      handlePost(request, url.pathname, deps).then(([status, body]) => send(status, body))
        .catch(error => { console.error('Request failed:', error.message); send(500, { error: 'Server error' }); });
      return;
    }
    const chat = /^\/api\/matches\/([^/]+)\/chat$/.exec(url.pathname);
    if (request.method === 'GET' && chat) return send(200, { messages: store.db.prepare(
      'SELECT id, name, text FROM messages WHERE match_id = ? ORDER BY id DESC LIMIT 50').all(chat[1]).reverse() });
    const asset = assets.get(url.pathname);
    if (request.method === 'GET' && asset) {
      const body = readFileSync(new URL(`../../web/${asset[0]}`, import.meta.url));
      response.writeHead(200, { 'Content-Type': asset[1] });
      response.end(body);
      return;
    }
    if (request.method === 'GET' && url.pathname === '/api/health') return send(200, { status: 'ok' });
    if (request.method === 'GET' && url.pathname === '/api/push/key') return send(200, { key: deps.push.publicKey });
    if (request.method === 'GET' && url.pathname === '/api/matches') return send(200, { matches: Object.keys(fixtures).map(id => matchCard(store, id)) });
    if (request.method === 'GET' && url.pathname === '/api/center') return send(200, centerData(store));
    const mine = /^\/api\/matches\/([^/]+)\/predictions$/.exec(url.pathname);
    if (request.method === 'GET' && mine) {
      const user = deps.auth.verify(request.headers.authorization);
      if (!user) return send(401, { error: 'Log in to continue' });
      if (!store.state(mine[1])) return send(404, { error: 'Unknown match' });
      return send(200, store.features.history(user.id, mine[1]));
    }
    if (request.method === 'GET' && url.pathname === '/api/leaderboard')
      return send(200, { leaderboard: store.features.leaderboard(null) });
    const scorecard = /^\/api\/matches\/([^/]+)\/scorecard$/.exec(url.pathname);
    if (request.method === 'GET' && scorecard) {
      const raw = url.searchParams.get('round');
      if (raw !== null && (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < 1))
        return send(400, { error: 'Invalid round' });
      const card = scorecardFor(store, scorecard[1], raw === null ? undefined : Number(raw));
      return card ? send(200, card) : send(404, { error: 'Unknown match or round' });
    }
    const ranks = /^\/api\/matches\/([^/]+)\/leaderboard$/.exec(url.pathname);
    if (request.method === 'GET' && ranks) {
      if (!store.state(ranks[1])) return send(404, { error: 'Unknown match' });
      return send(200, { leaderboard: store.features.leaderboard(ranks[1]) });
    }
    const match = /^\/api\/matches\/([^/]+)\/balls$/.exec(url.pathname);
    if (request.method === 'GET' && match) {
      if (!store.state(match[1])) return send(404, { error: 'Unknown match' });
      const raw = url.searchParams.get('since') ?? '0';
      const since = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isSafeInteger(since)) return send(400, { error: 'Invalid sequence' });
      return send(200, { balls: store.balls(match[1], since) });
    }
    return send(404, { error: 'Not found' });
  }
  return createServer((request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    // One bad request must never stop the process.
    try { handle(request, response, send); }
    catch (error) {
      console.error('Request failed:', error.message);
      if (!response.headersSent) send(500, { error: 'Server error' });
      else response.end();
    }
  });
}


