import { createServer } from 'node:http';
import { matchCard } from './simulator/simulator.js';

export function createApp(store) {
  return createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const send = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (request.method === 'GET' && url.pathname === '/api/health') return send(200, { status: 'ok' });
    if (request.method === 'GET' && url.pathname === '/api/matches') return send(200, { matches: [matchCard(store)] });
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
  });
}

