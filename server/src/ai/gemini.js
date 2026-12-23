export const defaultModel = () => process.env.AI_MODEL || 'gemini-3.5-flash-lite';

console.log(process.env.AI_API_KEY
  ? `AI: key loaded, model ${defaultModel()}`
  : 'AI: no key found. Start with: node --env-file=.env server/src/index.js');

// Set AI_DEBUG=1 to see every reply and timeout. Key and quota errors always show.
const debug = (...message) => { if (process.env.AI_DEBUG === '1') console.log(...message); };

export async function generate({ key, model, system, text, timeout = 5000 }) {
  let response;
  try {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ ...(system && { systemInstruction: { parts: [{ text: system }] } }),
        contents: [{ role: 'user', parts: [{ text }] }] }),
      signal: AbortSignal.timeout(timeout)
    });
  } catch (error) {
    debug('AI: request failed:', error.cause?.code ?? error.message);
    throw error;
  }
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    console.warn(`AI: HTTP ${response.status}: ${failure?.error?.message ?? 'no details'}`);
    return { text: null, blocked: false };
  }
  const data = await response.json();
  const candidate = data.candidates?.[0];
  const reply = candidate?.content?.parts?.[0]?.text?.trim() ?? null;
  debug('AI: replied', JSON.stringify(reply?.slice(0, 60) ?? null));
  return { text: reply,
    blocked: !!data.promptFeedback?.blockReason || ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST'].includes(candidate?.finishReason) };
}