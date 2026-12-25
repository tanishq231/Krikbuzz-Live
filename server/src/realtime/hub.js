import { WebSocketServer, WebSocket } from 'ws';

const BATCH = 200;
const MAX_BUFFERED = 1_000_000;

export function attachHub(server, store) {
  // Fans only listen, so anything large coming in is refused.
  const hub = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 });

  // Replays in small batches so a long catch-up never blocks live fans. The socket
  // turns live in the same tick that finds nothing left, so no ball is missed or reordered.
  function replay(socket, cursor) {
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.cursor = cursor;
    if (socket.bufferedAmount > MAX_BUFFERED) return void setTimeout(replay, 20, socket, cursor);
    try {
      const rows = store.replayRows(socket.matchId, cursor, BATCH);
      for (const row of rows) socket.send(row.payload);
      if (rows.length) socket.cursor = rows.at(-1).seq;
      if (rows.length < BATCH) socket.live = true;
      else setImmediate(replay, socket, rows.at(-1).seq);
    } catch (error) {
      console.error('Replay failed:', error.message);
      socket.terminate();
    }
  }

  hub.on('connection', (socket, request) => {
    // A protocol error closes that socket only. Without this listener it ends the process.
    socket.on('error', () => socket.terminate());
    socket.alive = true;
    socket.on('pong', () => { socket.alive = true; });
    let matchId, raw;
    try {
      const params = new URLSearchParams(request.url.split('?')[1] ?? '');
      matchId = params.get('matchId') ?? 'demo';
      raw = params.get('since') ?? '0';
    } catch { return socket.close(1008, 'Bad request'); }
    const since = Number(raw);
    if (!store.state(matchId) || !/^\d+$/.test(raw) || !Number.isSafeInteger(since))
      return socket.close(1008, 'Invalid match or sequence');
    socket.matchId = matchId;
    // A client that claims to be ahead of the database must not miss new balls.
    replay(socket, Math.min(since, store.last(matchId)?.seq ?? 0));
  });

  const heartbeat = setInterval(() => {
    for (const socket of hub.clients) {
      if (!socket.alive) { socket.terminate(); continue; }
      socket.alive = false;
      socket.ping();
    }
  }, 30000);
  heartbeat.unref();

  return {
    publish(message, matchId = 'demo') {
      const payload = JSON.stringify(message);
      for (const socket of hub.clients) {
        if (!socket.live || socket.matchId !== matchId || socket.readyState !== WebSocket.OPEN) continue;
        if (message.type === 'ball') {
          // With two instances a ball can arrive twice, or one can be lost on the way.
          if (message.seq <= socket.cursor) continue;
          if (message.seq > socket.cursor + 1) { socket.live = false; replay(socket, socket.cursor); continue; }
          socket.cursor = message.seq;
        }
        socket.send(payload);
      }
    },
    // Sends saved balls that no live message announced, for when Redis is down.
    catchUp() {
      const latest = new Map();
      for (const socket of hub.clients) {
        if (!socket.live) continue;
        if (!latest.has(socket.matchId)) latest.set(socket.matchId, store.last(socket.matchId)?.seq ?? 0);
        if (latest.get(socket.matchId) > socket.cursor) { socket.live = false; replay(socket, socket.cursor); }
      }
    },
    watchers(matchId) {
      return [...hub.clients].filter(socket => socket.matchId === matchId).length;
    },
    close() {
      clearInterval(heartbeat);
      for (const socket of hub.clients) socket.terminate();
      hub.close();
    }
  };
}
