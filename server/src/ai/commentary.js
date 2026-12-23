import { generate, defaultModel } from './gemini.js';
import { squads } from '../scoring/cricket.js';

// Claims that one delivery's data can never support.
const unsupportedClaims = /\b(fifty|fifties|hundred|century|ton|hat[- ]?trick|maiden|record|milestone|partnership|over|caught|catch\w*|lbw|stumped|run[- ]out|yorker|bouncer|spinner|drive\w*|sweep\w*|pull\w*|cover|mid[- ]?wicket|fielder|keeper|crowd|win|wins|won|two|three|five|seven|eight|nine|ten|twenty|thirty|forty)\b/i;
const starters = new Set(`a an the no one dot single quick good great huge big brilliant superb lovely that this there they it
  he what another more four six out gone wicket wide boundary maximum runs run nothing just tidy tight clean bang smashed
  struck pushed taken excellent fine free extra pressure into safe played dealt beaten and but with from off`.split(/\s+/));

export function supportedLine(line, ball) {
  if (typeof line !== 'string' || !line.trim() || line.length > 180 || /[\r\n\d{}]/.test(line)) return false;
  if (unsupportedClaims.test(line)) return false;
  if (/\bsix(es)?\b|\bmaximum\b/i.test(line) && ball.runs !== 6) return false;
  if (/\bfour\b/i.test(line) && ball.runs !== 4) return false;
  if (/\bboundary\b|\brope\b/i.test(line) && ball.runs !== 4 && ball.runs !== 6) return false;
  if (/\b(wicket|out|gone|dismiss\w*|bowled)\b/i.test(line) && !ball.isWicket) return false;
  if (/\bwide\b/i.test(line) && ball.extraType !== 'wide') return false;
  if (/\bno[- ]ball\b/i.test(line) && ball.extraType !== 'no-ball') return false;
  // The only names allowed are this delivery's batter and bowler.
  const allowed = new Set(`${ball.batter} ${ball.bowler}`.split(' '));
  const others = squads.flatMap(team => [team.name, ...team.players]).flatMap(name => name.split(' '));
  for (const match of line.matchAll(/(^|[.!?]\s+)?\b(\p{Lu}[\p{L}]*)/gu)) {
    const [, boundary, word] = match;
    if (allowed.has(word)) continue;
    const atStart = boundary !== undefined || match.index === 0;
    if (others.includes(word) || (!atStart && word !== word.toUpperCase()) || (atStart && !starters.has(word.toLowerCase())))
      return false;
  }
  return true;
}

const facts = ball => ({ batter: ball.batter, bowler: ball.bowler, runs: ball.runs, extras: ball.extras,
  extraType: ball.extraType, isWicket: ball.isWicket });

// Several balls share one call, and a minute and day budget protects the free quota
// that moderation and Ask also use. Balls over budget keep their template line.
export function createCommentaryProvider({ key = process.env.AI_API_KEY, model = defaultModel(),
  batch = Number(process.env.AI_COMMENTARY_BATCH || 4), perMinute = 8,
  perDay = Number(process.env.AI_COMMENTARY_DAILY || 300), wait = 12000, wanted = () => true } = {}) {
  if (!key) return async () => null;
  let queue = [], timer, recent = [], day = '', used = 0;

  async function flush() {
    clearTimeout(timer);
    const items = queue;
    queue = [];
    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    if (today !== day) { day = today; used = 0; }
    recent = recent.filter(time => now - time < 60000);
    let lines = [];
    if (items.length && recent.length < perMinute && used < perDay) {
      recent.push(now);
      used++;
      try {
        const { text } = await generate({ key, model, timeout: 8000,
          system: 'Write one short cricket commentary line for each delivery, using only its facts. No numbers, statistics, shot types, fielders or other players. Reply with only a JSON array of strings in the same order.',
          text: JSON.stringify(items.map(item => facts(item.ball))) });
        const parsed = JSON.parse(text.replace(/^```(json)?|```$/g, '').trim());
        if (Array.isArray(parsed) && parsed.length === items.length) lines = parsed;
      } catch { /* The template lines stay. */ }
    }
    items.forEach((item, i) => item.done(supportedLine(lines[i], item.ball) ? lines[i].trim() : null));
  }

  return ball => {
    if (!wanted()) return Promise.resolve(null);
    return new Promise(done => {
      queue.push({ ball, done });
      if (queue.length >= batch) flush();
      else if (queue.length === 1) { timer = setTimeout(flush, wait); timer.unref?.(); }
    });
  };
}

// The model only chooses which saved facts to show, so it cannot change a number.
export function createHighlightProvider({ key = process.env.AI_API_KEY, model = defaultModel() } = {}) {
  return async facts => {
    const fallback = facts.slice(0, 3);
    if (!key) return fallback;
    try {
      const { text } = await generate({ key, model,
        system: 'Pick the three most interesting cricket facts. Reply with only their numbers, comma separated.',
        text: facts.map((fact, i) => `${i + 1}. ${fact}`).join('\n') });
      const picks = [...new Set((text.match(/\d+/g) ?? []).map(Number))].filter(n => n >= 1 && n <= facts.length);
      return picks.length === 3 ? picks.map(n => facts[n - 1]) : fallback;
    } catch { return fallback; }
  };
}
