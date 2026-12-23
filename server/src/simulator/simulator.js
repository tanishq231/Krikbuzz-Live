import { inningsSummary } from '../ai/grounding.js';
import { teams } from '../scoring/cricket.js';

export function matchCard(store) {
  const state = store.state();
  const last = store.balls('demo').at(-1);
  return { id: 'demo', teamA: teams[0].name, teamB: teams[1].name,
    rosters: teams.map(team => team.players), status: 'live', ...state,
    seq: last?.seq ?? 0, runRate: state.legal ? Number((state.runs * 6 / state.legal).toFixed(2)) : 0 };
}

export function randomDelivery(random = Math.random) {
  const n = random();
  if (n < 0.035) return { extraType: 'wide' };
  if (n < 0.05) return { extraType: 'no-ball' };
  if (n < 0.10) return { isWicket: true };
  const runs = n < 0.33 ? 0 : n < 0.65 ? 1 : n < 0.76 ? 2 : n < 0.79 ? 3 : n < 0.95 ? 4 : 6;
  return { runs };
}

export function createBowler(store, publish, commentaryProvider = async () => null) {
  return () => {
    const ball = store.append(randomDelivery());
      publish(ball);
      if (ball.inningsEnded) publish(inningsSummary(store, 'demo', ball));
      Promise.resolve().then(() => commentaryProvider(ball)).then(line => {
        if (!line) return;
        store.saveCommentary('demo', ball.seq, line);
        publish({ type: 'commentary', seq: ball.seq, commentary: line });
      }).catch(() => { /* Keep the stored template when AI is unavailable. */ });
      if (ball.inningsEnded || (!ball.extras && ball.legalBalls % 6 === 0))
        publish({ type: 'leaderboard', leaderboard: store.features.leaderboard('demo') });
    return ball;
  };
}

export function startSimulator(bowl, interval = 2500) {
  const timer = setInterval(() => {
    try { bowl(); }
    catch (error) { console.error('Simulator tick failed:', error.message); }
  }, interval);
  return () => clearInterval(timer);
}
