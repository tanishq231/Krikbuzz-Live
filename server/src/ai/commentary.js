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

const outcomes = ['wicket', 'wide', 'no-ball', '0', '1', '2', '3', '4', '6'];
const outcomeOf = ball => ball.isWicket ? 'wicket' : String(ball.extraType ?? ball.runs);

// One call writes a set of lines for every kind of delivery. Balls reuse them with their own
// batter and bowler, so the quota is left for moderation and Ask.
export function createCommentaryProvider({ key = process.env.AI_API_KEY, model = defaultModel(),
  refresh = Number(process.env.AI_COMMENTARY_REFRESH_MS || 3 * 3600000), retry = 600000, wanted = () => true } = {}) {
  if (!key) return async () => null;
  let pool = {}, nextAt = 0, loading = null;

  async function load() {
    nextAt = Date.now() + retry;
    try {
      const { text } = await generate({ key, model, timeout: 15000,
        system: 'Write lively cricket commentary templates. Use {batter} and {bowler} for names. No numbers, statistics, shot types, fielders or other names. Start each line with {batter}, {bowler}, A, The, What, That or Good. Reply with only a JSON object whose keys are the given outcomes (digits mean runs scored) and whose values are arrays of 8 different one-sentence lines.',
        text: JSON.stringify(outcomes) });
      const parsed = JSON.parse(text.replace(/^```(json)?|```$/g, '').trim());
      if (outcomes.some(name => Array.isArray(parsed[name]))) { pool = parsed; nextAt = Date.now() + refresh; }
    } catch { /* The built-in lines stay until the next try. */ }
    loading = null;
  }

  return async ball => {
    if (!wanted()) return null;
    if (Date.now() >= nextAt && !loading) loading = load();
    if (loading && !Object.keys(pool).length) await loading;
    const options = pool[outcomeOf(ball)];
    if (!Array.isArray(options)) return null;
    const lines = options.filter(line => typeof line === 'string')
      .map(line => line.replaceAll('{batter}', ball.batter).replaceAll('{bowler}', ball.bowler).trim())
      .filter(line => supportedLine(line, ball));
    return lines.length ? lines[(ball.seq ?? 0) % lines.length] : null;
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
