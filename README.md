# Krikbuzz Live

A cricket match centre under construction. Phase 2 implements a simulated demo match and its live feed.

## Run

Use Node.js 22.13 or later. Run `npm install`, then `npm start`.
The API listens on port 4000 by default. The simulator emits a delivery every 2.5 seconds.
The local SQLite database is stored in `data/krikbuzz.sqlite`. Node 22 may print an experimental SQLite warning.

- `GET /api/health` returns the service health.
- `GET /api/matches` lists the demo match.
- `GET /api/matches/demo/balls?since=12` returns deliveries after sequence 12.
- Connect to `/ws?matchId=demo&since=12` to replay missed deliveries and receive live ones.

## Checks

Run `npm test` for scoring and HTTP replay tests.
After installing dependencies, run `node scripts/load.js` for the local 50-client delivery check.

## Files

- `server/src/app.js` handles HTTP routes.
- `server/src/index.js` starts the service, database and simulator.
- `server/src/scoring/cricket.js` applies deliveries, strike changes and innings transitions.
- `server/src/simulator/store.js` saves deliveries and match state together.
- `server/src/simulator/simulator.js` chooses deliveries and runs the timer.
- `server/src/realtime/hub.js` replays stored balls and broadcasts new ones.
- `tests/health.test.js` checks HTTP responses and ordered replay.
- `tests/scoring.test.js` checks extras, strike and innings transitions.
- `scripts/load.js` measures delivery to 50 local WebSocket clients.

## Design and limits

Sequences continue across rounds. Replay and publication run on the same Node event loop, so a simulator tick cannot interleave with the synchronous replay loop. Clients should reconnect with their last received sequence.

This version uses SQLite for local persistence and a single server process. PostgreSQL, authentication, predictions, chat, AI and the web interface remain unfinished. The WebSocket dependency must be installed before starting the full service.

## Phase 3 progress

`server/src/predictions/features.js` stores fan picks and chat messages, calculates points and applies the rolling chat limit. Ball insertion settles completed or shortened overs in the same transaction. The public leaderboard is available at `GET /api/matches/demo/leaderboard`.

`tests/features.test.js` checks bucket scoring, locks, duplicate picks and chat limits.

Phase 3 remains incomplete. The prediction and chat methods require a verified internal fan identity. The sign-in system from Phase 1 is still missing, so the HTTP submission endpoints and chat broadcasting are not connected. AI moderation is planned for Phase 4.

## Phase 4 progress

- `server/src/ai/grounding.js` answers supported questions using stored deliveries, generates three innings highlights and checks a local word list.
- `server/src/ai/commentary.js` optionally requests a short Gemini commentary line. Set `AI_API_KEY` and optionally `AI_MODEL` in the process environment to enable it. Without a key, the delivery template remains in use.
- The simulator publishes summaries at innings end and requests commentary asynchronously.
- `tests/ai.test.js` checks grounded answers, refusals, summaries and local moderation.

The Ask HTTP endpoint and AI chat moderation remain unconnected. Fan authentication and the submission routes are still unfinished. Live Gemini calls have not been verified.
