# Krikbuzz Live

A real-time cricket match centre: live scores, ball-by-ball feed, over predictions, leaderboard, fan chat and "Ask the match". All matches are simulated and are not real match data.

## Features

- Sign up and log in, with `fan` and `admin` roles checked on the server.
- Four simulated T20 matches that loop forever. The main one has id `demo`.
- Live scoreboard, scorecard, runs-per-over graph, results, points table and rankings.
- WebSocket updates, with replay of missed balls after a reconnect.
- Predictions for the next over, with per-match and overall leaderboards.
- Match chat with a rate limit and abuse filtering.
- Commentary, question answering and innings summaries, with optional Gemini support.
- English and Hindi commentary. Hindi lines are built-in templates.

## Stack

Node.js, native `node:http`, `ws`, SQLite (`node:sqlite`) and plain HTML, CSS and JavaScript. No build step.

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
| `AI_COMMENTARY_DAILY` | `300` | Maximum commentary calls per day. |
| `AI_COMMENTARY_BATCH` | `4` | Balls per commentary call. |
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
| `GET /api/center` | no | Results, points table, rankings and squads. |

### WebSocket

Connect to `/ws?matchId=demo&since=<seq>`. Saved balls after `seq` arrive first, then live ones. Omitting `since` replays all kept balls.

Messages have a `type`: `ball`, `commentary`, `chat`, `leaderboard` or `summary`. Only `ball` messages are replayed.

## How it works

**Reconnecting.** Every ball is saved with an increasing sequence number per match. The client reconnects with the last number it received. The server sends missed balls in batches of 200 and marks the socket live only once none are left. Both run on one event loop, so no ball is skipped or reordered.

**Predictions.** An over locks at its first delivery, including a wide or no-ball. Each fan gets one pick per over. The right bucket scores 10 points and a neighbouring bucket scores 3.

**Grounded answers.** Numbers in "Ask the match" are calculated from saved balls. Gemini is used only to map an unrecognised question to a supported one. Unsupported questions are refused.

**Commentary.** Every ball gets a template line immediately. For the `demo` match, while someone is watching, Gemini lines can replace templates later. A filter rejects many unsupported claims.

**Moderation.** A local word list runs first, then Gemini. If Gemini is unavailable, only the word list applies.

## Tests

```bash
npm test                # unit and HTTP/WebSocket tests
node scripts/load.js    # 50 local WebSocket clients
node scripts/smoke.js   # starts a fresh server on port 4199
```

## Docker

```bash
docker build -t krikbuzz-live .
docker run --rm -p 4000:4000 --env-file .env -v krikbuzz-data:/app/data krikbuzz-live
```

`.env` must contain `JWT_SECRET`. The volume keeps the database between restarts.

## Deployment

Use one always-on instance with a persistent disk mounted at `/app/data`. Set the variables above on the host and serve over HTTPS. Do not run several instances, because each would start its own simulator.

## Project layout

| Path | Contents |
|---|---|
| `server/src/index.js`, `app.js`, `api.js` | Startup and HTTP routes |
| `server/src/auth/` | Accounts and tokens |
| `server/src/simulator/`, `scoring/` | Ball generation, storage, cricket rules, scorecard |
| `server/src/realtime/` | WebSocket hub |
| `server/src/predictions/` | Picks, scoring, leaderboard, chat storage |
| `server/src/ai/` | Commentary, answers, moderation |
| `web/` | Browser client and service worker |
| `tests/`, `scripts/` | Tests and checks |

## Known limitations

- Single server only. Redis scaling is not built.
- No login rate limit. Password hashing blocks the server, so heavy login traffic delays live balls.
- AI commentary covers only part of the balls because of the daily cap, and its filter can pass incorrect lines.
- "Ask the match" can answer some "who" questions about sixes, wickets or bowlers incorrectly.
- The offline word list misses many spellings and can block some real names.
- Chat messages and innings summaries missed while disconnected are not replayed.
- Leaderboards are not paginated.
- Offline mode shows the last saved score, but not the full scorecard.
- Push notifications, installable PWA and voice questions are not built.