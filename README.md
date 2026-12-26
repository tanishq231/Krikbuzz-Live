# Krikbuzz Live

A real-time cricket match centre: live scores, ball-by-ball feed, over predictions, leaderboard, fan chat and "Ask the match". All matches are simulated and are not real match data.

**Live demo:** https://krikbuzz-live-dbiu.onrender.com (match id `demo`)

## Features

- Sign up and log in, with `fan` and `admin` roles checked on the server.
- Four simulated T20 matches at a time, looping forever, with 12 teams drawn into new pairings and a stadium shown for each. The main one has id `demo`.
- Live scoreboard, scorecard, runs-per-over graph, results, points table and rankings.
- WebSocket updates, with replay of missed balls after a reconnect.
- Predictions for the next over, with per-match and overall leaderboards.
- Match chat with a rate limit and abuse filtering.
- Commentary, question answering and innings summaries, with optional Gemini support.
- English and Hindi commentary. Hindi lines are built-in templates.
- Push alerts for wickets, per match, after logging in.
- Voice questions in "Ask the match", with the answer read back.
- Optional second instance, linked by Redis.
- Keyboard and screen-reader support, and layouts checked from 320px wide.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how it works and where it would break.

## Test login

| Role | Email | Password |
|---|---|---|
| Fan | `judge@example.com` | `JudgeDemo2026` |

The admin password is not published. Ask the author for it. The demo database can reset, so sign up if this login fails.

## Feature status

| Item | Status |
|---|---|
| M1 to M5, M7 | Built |
| M6 AI commentary and Ask | Built; commentary reuses generated lines |
| G1 Redis, two instances | Verified locally, not on the live demo |
| G2 Innings summary | Built |
| Bonus: offline scorecard | Tested on the live demo |
| Bonus: push alerts, voice Ask | Built |

## AI usage log

| Tool | Used for |
|---|---|
| Claude (Anthropic) | Explaining the brief, planning, writing and fixing code (sign-in, fan features, UI, tournament, predictions, deployment), tests and documentation |
| Codex (OpenAI) | Writing parts of the application code |
| Gemini API | In the app itself: commentary, question matching, moderation, summaries |

## Stack

Node.js, native `node:http`, `ws`, `web-push`, Redis (optional), SQLite (`node:sqlite`) and plain HTML, CSS and JavaScript. No build step.

## Run locally

Requires Node.js 22.13 or later.

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
```

Generate a secret and put it in `.env` as `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Then start the server and open http://localhost:4000:

```bash
npm start
```

Node may print a warning that SQLite is experimental.

## Settings

| Variable | Default | Purpose |
|---|---|---|
| `JWT_SECRET` | none, **required** | Signs login tokens. At least 32 characters. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | none | Creates the admin account at startup if that email is not registered. |
| `PORT` | `4000` | Server port. |
| `BALL_DB_PATH` | `data/krikbuzz.sqlite` | Database file. Its folder must exist (`data/` is created for you). |
| `SIM_TICK_MS` | `2500` | Time between balls in milliseconds. Keep it at 3000 or less. |
| `KEEP_MATCHES` | `20` | Past matches of balls kept per fixture. `0` keeps all. |
| `AI_API_KEY` | none | Gemini API key. Without it, the built-in fallbacks are used. |
| `AI_MODEL` | `gemini-3.5-flash-lite` | Gemini model. |
| `AI_COMMENTARY_REFRESH_MS` | `10800000` | How often Gemini writes a new set of commentary lines (3 hours). |
| `REDIS_URL` | none | Links instances that share one database. Leave empty for a single instance. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | generated and saved | Push signing keys. |
| `VAPID_SUBJECT` | `mailto:<ADMIN_EMAIL>` | Contact address sent to push services. |
| `AI_DEBUG` | off | Set to `1` to log AI replies and failures. |

## API

Send JSON bodies (up to 4 KB). Authenticated routes need `Authorization: Bearer <token>`. Tokens last 24 hours.

| Method and path | Auth | Description |
|---|---|---|
| `GET /api/health` | no | `{ "status": "ok" }` |
| `POST /api/auth/signup` | no | `{email, password, name}`. Password of 8 or more characters. |
| `POST /api/auth/login` | no | `{email, password}` |
| `GET /api/matches` | no | Current matches. |
| `GET /api/matches/:id/balls?since=<seq>` | no | Saved balls after `seq`. |
| `GET /api/matches/:id/scorecard?round=<n>` | no | Scorecard. `round` is optional. |
| `GET /api/matches/:id/predictions` | yes | Your picks, points and the open over. |
| `POST /api/matches/:id/predictions` | yes | `{innings, over, bucket}`, bucket `0-5`, `6-10` or `11+`. |
| `GET /api/matches/:id/leaderboard` | no | Points for one match. |
| `GET /api/leaderboard` | no | Points across all matches. |
| `GET /api/matches/:id/chat` | no | Last 50 messages. |
| `POST /api/matches/:id/chat` | yes | `{text}`, 1 to 500 characters. `422` if blocked, `429` if too fast. |
| `POST /api/matches/:id/ask` | no | `{question}` returns `{answer, supporting}`. |
| `POST /api/matches/:id/simulate` | admin | Bowls one ball. |
| `GET /api/push/key` | no | Public key for push subscriptions. |
| `POST /api/matches/:id/push` | yes | `{subscription}` turns alerts on. `{enabled: false, endpoint}` turns them off. |
| `GET /api/center` | no | Results, points table, rankings and squads. |

### WebSocket

Connect to `/ws?matchId=demo&since=<seq>`. Saved balls after `seq` arrive first, then live ones. Omitting `since` replays all kept balls.

Messages have a `type`: `ball`, `commentary`, `chat`, `leaderboard` or `summary`. Only `ball` messages are replayed.

## How it works

**Reconnecting.** Every ball is saved with an increasing sequence number per match. The client reconnects with the last number it received. The server sends missed balls in batches of 200 and marks the socket live only once none are left. Both run on one event loop, so no ball is skipped or reordered.

**Predictions.** An over locks at its first delivery, including a wide or no-ball. Each fan gets one pick per over. The right bucket scores 10 points and a neighbouring bucket scores 3.

**Grounded answers.** Numbers in "Ask the match" are calculated from saved balls. Gemini is used only to map an unrecognised question to a supported one. Unsupported questions are refused.

**Commentary.** Every ball gets a template line immediately. For the `demo` match, while someone is watching, Gemini writes a set of lines for each kind of ball. The server fills in the batter and bowler and reuses them, which protects the free daily quota. A filter rejects many unsupported claims.

**Moderation.** A local word list runs first, then Gemini. If Gemini is unavailable, only the word list applies.

## Tests

```bash
npm test                # unit and HTTP/WebSocket tests
node scripts/load.js    # 50 local WebSocket clients
node scripts/smoke.js   # starts a fresh server on port 4199
node scripts/contract-check.js <site address>   # checks the required API on a running site
```

## Two instances

```bash
docker compose up --build   # http://localhost:4000 and http://localhost:4001
```

Without Docker, start Redis, then run `REDIS_URL=redis://localhost:6379 node scripts/redis-check.js`. It starts two instances, connects 50 clients across them, then kills the leader.

## Push alerts and voice

Both need HTTPS (or localhost). On iPhone, push works only after adding the site to the Home Screen. Voice input depends on the browser's speech recognition; the Speak button is hidden where there is none.

## Docker

```bash
docker build -t krikbuzz-live .
docker run --rm -p 4000:4000 --env-file .env -v krikbuzz-data:/app/data krikbuzz-live
```

`.env` must contain `JWT_SECRET`. The volume keeps the database between restarts.

## Deployment

Use one always-on instance with a persistent disk mounted at `/app/data`. Set the variables above on the host and serve over HTTPS. Run several instances only if they share one database file and `REDIS_URL` is set; separate disks would give separate matches.

### Live demo hosting

The demo runs on Render's free tier with one instance. A scheduled ping of `/api/health` keeps it awake. Litestream copies the SQLite database to Backblaze B2 and restores it at startup (`LITESTREAM_*` variables). Recent writes can be lost on a sudden restart, and overlapping deploys can damage the backup. If the restore or check fails, the app starts with a fresh database.

## Project layout

| Path | Contents |
|---|---|
| `server/src/index.js`, `app.js`, `api.js` | Startup and HTTP routes |
| `server/src/auth/` | Accounts and tokens |
| `server/src/simulator/`, `scoring/` | Ball generation, storage, cricket rules, scorecard |
| `server/src/realtime/` | WebSocket hub and Redis link |
| `server/src/push/` | Wicket alerts |
| `server/src/predictions/` | Picks, scoring, leaderboard, chat storage |
| `server/src/ai/` | Commentary, answers, moderation |
| `web/` | Browser client and service worker |
| `tests/`, `scripts/` | Tests and checks |

## Known limitations

- Two instances must run on one machine, because they share a SQLite file.
- No login rate limit. Password hashing blocks the server, so heavy login traffic delays live balls.
- AI commentary reuses generated lines rather than calling the model for every ball, and its filter can pass incorrect lines. When the quota is used up, built-in lines are shown.
- "Ask the match" can answer some "who" questions about sixes, wickets or bowlers incorrectly.
- The offline word list misses many spellings and can block some real names.
- Chat messages and innings summaries missed while disconnected are not replayed.
- Leaderboards are not paginated.
- Offline mode shows the last saved score and scorecard; they do not update until you reconnect.
- Push alerts and voice input have been tried in Chrome on Windows, not on phones.
- Accessibility was checked with axe-core and keyboard tests, not with a real screen reader.

## Scaling with Redis (G1)

Two app instances share one database and pass live messages through Redis.
Run `docker compose up --build`, then open ports 4000 and 4001.
`scripts/redis-check.js` checks 50 clients across both instances and leader failover.
The free live demo runs as a single instance.

![Two instances in sync](docs/redis-scaling.png)
