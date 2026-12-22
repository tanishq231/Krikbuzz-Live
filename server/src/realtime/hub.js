import { WebSocketServer, WebSocket } from 'ws';

export function attachHub(server, store) {
  const hub = new WebSocketServer({ server, path: '/ws' });
  hub.on('connection', (socket, request) => {
    const url = new URL(request.url, 'http://localhost');
    const matchId = url.searchParams.get('matchId') ?? 'demo';
    const raw = url.searchParams.get('since') ?? '0';
    const since = Number(raw);
    if (!store.state(matchId) || !/^\d+$/.test(raw) || !Number.isSafeInteger(since)) {
      socket.close(1008, 'Invalid match or sequence');
      return;
    }
    socket.matchId = matchId;
    // Replay runs synchronously on the event loop before any simulator tick can publish.
    for (const ball of store.balls(matchId, since)) socket.send(JSON.stringify(ball));
  });
  return {
    publish(ball, matchId = 'demo') {
      const payload = JSON.stringify(ball);
      for (const socket of hub.clients) {
        if (socket.matchId === matchId && socket.readyState === WebSocket.OPEN) socket.send(payload);
      }
    },
    close() {
      for (const socket of hub.clients) socket.terminate();
      hub.close();
    }
  };
}
