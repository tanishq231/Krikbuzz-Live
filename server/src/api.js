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

export async function handlePost(request, path, { store, auth, interpret, moderate, publish, bowl }) {
  const body = await readJson(request);
  if (!body) return [400, { error: 'Send a small JSON body' }];
  const account = /^\/api\/auth\/(signup|login)$/.exec(path);
  if (account) {
    const { status, ...result } = auth[account[1]](body);
    return [status, result];
  }
  const route = /^\/api\/matches\/([^/]+)\/(predictions|chat|ask|simulate)$/.exec(path);
  if (!route) return [404, { error: 'Not found' }];
  const [, id, action] = route;
  const user = auth.verify(request.headers.authorization);
  if (!user) return [401, { error: 'Log in to continue' }];
  if (!store.state(id)) return [404, { error: 'Unknown match' }];
  if (action === 'simulate') {
    if (user.role !== 'admin') return [403, { error: 'Admins only' }];
    return [200, { ball: bowl() }];
  }
  if (action === 'predictions') {
    const { status } = store.features.predict(user, id, body.innings, body.over, body.bucket);
    const errors = { 400: 'Invalid prediction', 409: 'That over is locked or you already picked' };
    return [status, errors[status] ? { error: errors[status] } : { saved: true }];
  }
  if (action === 'ask') {
    let result = answerQuestion(store, id, body.question);
    if (result.answer === "The match data can't answer that.") {
      const known = await interpret(body.question);
      if (known) result = answerQuestion(store, id, known);
    }
    return [result.error ? 400 : 200, result];
  }
  const result = await submitModeratedChat(store.features, user, id, body.text, moderate, publish);
  const errors = { 400: 'Write 1 to 500 characters', 422: 'Message blocked for abuse', 429: 'Slow down: 5 messages per 10 seconds' };
  return [result.status, errors[result.status] ? { error: errors[result.status] } : { message: result.message }];
}
