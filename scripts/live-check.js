// 50 fans on a deployed site: node scripts/live-check.js https://your-app.onrender.com
const base = process.argv[2]?.replace(/\/$/, '').replace(/^http/, 'ws');
if (!base) { console.log('Usage: node scripts/live-check.js <site address>'); process.exit(1); }
const balls = new Map(), sockets = [];
for (let i = 0; i < 50; i++) {
  const socket = new WebSocket(`${base}/ws?matchId=demo&since=999999999`);
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.type !== 'ball') return;
    if (!balls.has(message.seq)) balls.set(message.seq, []);
    balls.get(message.seq).push(Date.now());
  };
  sockets.push(socket);
}
setTimeout(() => {
  // The first and last balls are skipped, because fans may still be connecting.
  const results = [...balls.values()].slice(1, -1);
  const full = results.filter(times => times.length === 50);
  const spread = Math.max(0, ...full.map(times => Math.max(...times) - Math.min(...times)));
  console.log(`${full.length} of ${results.length} balls reached all 50 fans, at most ${spread} ms apart`);
  sockets.forEach(socket => socket.close());
  process.exit(results.length && full.length === results.length && spread < 1000 ? 0 : 1);
}, 30000);
