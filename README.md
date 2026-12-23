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

## Phase 5 dashboard

Run `npm start` and open [the match centre](http://localhost:4000/).
Restart the server after changing server files. The dashboard shows live deliveries,
a runs-per-over graph, English/Hindi template commentary and the public leaderboard.

- `web/index.html` defines the page and sections.
- `web/style.css` styles the mobile-first layout and keyboard focus.
- `web/client.js` renders scores, reconnects the feed and saves a local snapshot.
- `web/sw.js` caches the page shell for offline viewing.
- `tests/dashboard.test.js` checks that the page and assets are served.

The Predict, Chat and Ask screens show their current availability. Their submission
flows still require the missing fan authentication and API integration.

Run `npm test` for automated checks. Browser-based phone and keyboard verification
remains outstanding because the test browser could not reach the local service.

## Phase 6 verification and hosting

Run `npm test`, `node scripts/load.js` and `node scripts/smoke.js`.
The smoke check starts a fresh instance on port 4199 with an in-memory database.
The reconnect test checks that replayed balls arrive before the next live ball.

### Container

The Dockerfile builds the API and dashboard into one service.

```powershell
docker build -t krikbuzz-live .
docker run --rm -p 4000:4000 -v krikbuzz-data:/app/data krikbuzz-live
```

Open `http://localhost:4000/`. The named volume preserves SQLite data across
container restarts. Run only one instance because each instance starts a simulator.

### Public hosting

Choose an always-on container host with a persistent disk. Build from the
Dockerfile, route the host's port to the service, and mount the disk at
`/app/data`. Set `BALL_DB_PATH` to a file on that disk. Set `PORT` to the
port required by the host. Set optional AI settings through the host's environment
configuration. The app reads environment variables directly.

Once deployed, open the public URL in a signed-out phone browser. Check the
score updates, reconnect after toggling airplane mode, and verify
`/api/health` returns `{"status":"ok"}`.

### Submission status

No public host or deployment URL has been configured. Container build verification
requires a running Docker engine. Fan authentication, submission endpoints, AI
chat moderation and the complete Ask interface remain unfinished. These are
required before the full specification can be considered complete.

### Moderation follow-up

`server/src/ai/moderation.js` adds an optional Gemini content classifier and a
chat submission helper that publishes accepted messages. Without a key or
when the provider fails, the local word list remains active. The helper still
needs a connected fan submission route. `tests/moderation.test.js` checks
blocking, fallback and publication with a simulated classifier.

## Sign-in and fan features (supersedes the "unfinished" notes above)

Signup, login (HS256 JWT, 24 hours, scrypt password hashes), fan/admin roles, predictions, chat and Ask are connected.
Set `JWT_SECRET` (32+ random characters) before `npm start`; set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to create the admin.
Still open: PostgreSQL is not used (SQLite), no login rate limit, wicket push and voice Ask are not built.

## Limits and settings

- `KEEP_MATCHES` (default 20) is how many matches of balls are kept for each fixture. Older ones are deleted, so replay, archives and the points table cover only kept matches. Set 0 to keep everything.
- AI commentary runs only while someone is watching the demo match, `AI_COMMENTARY_BATCH` balls per call, up to `AI_COMMENTARY_DAILY` calls a day. Other balls use the built-in template line.
- If the AI provider is unavailable, chat is filtered by the local word list only.
