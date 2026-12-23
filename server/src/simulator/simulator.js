import { inningsSummary } from '../ai/grounding.js';
import { namesFor, sidesOf, nextState } from '../scoring/cricket.js';

export function matchCard(store, id = 'demo') {
  const state = store.state(id);
  const last = store.last(id);
  const teams = sidesOf(state.teams ?? namesFor(id));
  return { id, teamA: teams[0].name, teamB: teams[1].name,
    rosters: teams.map(team => team.players), status: 'live', ...state,
    seq: last?.seq ?? 0, matchNo: store.matchNo(id), runRate: state.legal ? Number((state.runs * 6 / state.legal).toFixed(2)) : 0 };
}

export function randomDelivery(random = Math.random) {
  const n = random();
  if (n < 0.035) return { extraType: 'wide' };
  if (n < 0.05) return { extraType: 'no-ball' };
  if (n < 0.10) return { isWicket: true };
  const runs = n < 0.33 ? 0 : n < 0.65 ? 1 : n < 0.76 ? 2 : n < 0.79 ? 3 : n < 0.95 ? 4 : 6;
  return { runs };
}

export function createBowler(store, publish, commentaryProvider = async () => null, id = 'demo', highlights) {
  return (delivery) => {
    let next = delivery ?? randomDelivery();
      if (next.isWicket && nextState(store.state(id)).freeHit) next = {};
      const ball = store.append(next, id);
      publish(ball, id);
      if (ball.inningsEnded) {
        const { facts, ...summary } = inningsSummary(store, id, ball);
        const send = chosen => publish({ ...summary, highlights: chosen }, id);
        if (highlights) highlights(facts).then(send).catch(() => send(facts.slice(0, 3)));
        else send(summary.highlights);
      }
      Promise.resolve().then(() => commentaryProvider(ball)).then(line => {
        if (!line) return;
        store.saveCommentary(id, ball.seq, line);
        publish({ type: 'commentary', seq: ball.seq, commentary: line }, id);
      }).catch(() => { /* Keep the stored template when AI is unavailable. */ });
      if (ball.inningsEnded || (!ball.extras && ball.legalBalls % 6 === 0))
        publish({ type: 'leaderboard', leaderboard: store.features.leaderboard(id) }, id);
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
