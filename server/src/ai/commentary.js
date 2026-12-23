 // AI is optional. Generated text never supplies scorecard numbers to Ask.
export function createCommentaryProvider({ key = process.env.AI_API_KEY, model = process.env.AI_MODEL || 'gemini-3.5-flash-lite' } = {}) {
  if (!key) return async () => null;
  return async ball => {
    const prompt = `Write one short cricket commentary line using only these delivery facts. Do not add statistics or events. ${JSON.stringify({
      batter: ball.batter, bowler: ball.bowler, runs: ball.runs, extras: ball.extras,
      extraType: ball.extraType, isWicket: ball.isWicket
    })}`;
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) return null;
    const data = await response.json();
    const line = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    // Reject new numbers and multiline responses. Keep the template on failure.
    return line && line.length <= 180 && !/[\r\n\d]/.test(line) ? line : null;
  };
}
