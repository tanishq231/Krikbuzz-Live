import { answerQuestion } from './ai/grounding.js';
import { submitModeratedChat } from './ai/moderation.js';

async function readJson(request) {
  let raw = '';
  for await (const chunk of request) {
    raw += chunk;
    if (raw.length > 4096) return null;
  }
  try { const body = JSON.parse(raw || '{}'); return body && typeof body === 'object' ? body : null; }
  catch { return null; }
}

// Guests may ask, so cap paid AI calls per address. Database answers are never limited.
const recent = new Map();
function aiAllowed(request) {
  const address = request.headers['x-forwarded-for']?.split(',').at(-1).trim() || request.socket.remoteAddress;
  const now = Date.now();
  if (recent.size > 5000) recent.clear();
  const calls = (recent.get(address) ?? []).filter(time => now - time < 60000);
  if (calls.length >= 10) return false;
  recent.set(address, [...calls, now]);
  return true;
}

export async function handlePost(request, path, { store, auth, interpret, moderate, publish, bowl, push }) {
  const body = await readJson(request);
  if (!body) return [400, { error: 'Send a small JSON body' }];
  const account = /^\/api\/auth\/(signup|login)$/.exec(path);
  if (account) {
    const { status, ...result } = auth[account[1]](body);
    return [status, result];
  }
  const route = /^\/api\/matches\/([^/]+)\/(predictions|chat|ask|simulate|push)$/.exec(path);
  if (!route) return [404, { error: 'Not found' }];
  const [, id, action] = route;
  const user = auth.verify(request.headers.authorization);
  if (!user && action !== 'ask') return [401, { error: 'Log in to continue' }];
  if (!store.state(id)) return [404, { error: 'Unknown match' }];
  if (action === 'simulate') {
    if (user.role !== 'admin') return [403, { error: 'Admins only' }];
    return [200, { ball: bowl(id) }];
  }
  if (action === 'push') {
    if (body.enabled === false) {
      push.unsubscribe(id, body.endpoint);
      return [200, { enabled: false }];
    }
    return push.subscribe(user.id, id, body.subscription)
      ? [201, { enabled: true }] : [400, { error: 'This browser sent an unsupported push subscription' }];
  }
  if (action === 'predictions') {
    const { status } = store.features.predict(user, id, body.innings, body.over, body.bucket, body.round);
    const errors = { 400: 'Invalid prediction', 409: 'That over is locked or you already picked' };
    return [status, errors[status] ? { error: errors[status] } : { saved: true }];
  }
  if (action === 'ask') {
    let result = answerQuestion(store, id, body.question);
    if (result.answer === "The match data can't answer that.") {
      const known = aiAllowed(request) ? await interpret(body.question) : null;
      if (known) result = answerQuestion(store, id, known);
    }
    return [result.error ? 400 : 200, result];
  }
  const result = await submitModeratedChat(store.features, user, id, body.text, moderate, publish);
  const errors = { 400: 'Write 1 to 500 characters', 422: 'Message blocked for abuse', 429: 'Slow down: 5 messages per 10 seconds' };
  return [result.status, errors[result.status] ? { error: errors[result.status] } : { message: result.message }];
}
