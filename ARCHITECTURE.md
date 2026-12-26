# Architecture

```
browser ──HTTP──▶ app instance ──▶ SQLite (balls, users, picks, chat, subscriptions)
   ▲                 │    ▲
   └───WebSocket─────┘    └── Redis pub/sub ── other instance (optional)
                     │
                     ├──▶ Gemini (commentary, question mapping, moderation)
                     └──▶ browser push services (wicket alerts)
```

## A ball's path

1. The simulator picks a delivery. `BallStore.append` saves the ball, the new match state and any prediction scores in one transaction.
2. The ball is published to WebSockets straight away with a template commentary line.
3. AI commentary and push alerts run afterwards, so neither can delay the feed.

## How a reconnecting fan gets missed balls

Each match numbers its balls 1, 2, 3 and so on. The client reconnects with `since=<last seq>`. The hub sends saved balls after that number in batches of 200, and marks the socket live only when none are left. Each socket remembers the last number sent: a ball at or below it is skipped, and a jump past the next number triggers a replay from the database.

Only the newest `KEEP_MATCHES` matches per fixture are kept, so a client away longer than that cannot recover older balls.

## Two instances

- Both use the same SQLite file, so both see the same balls, users and chat. This limits them to one machine.
- A lease in the database picks one leader, which runs the simulator. It renews every second and expires after 5 seconds, so a killed leader is replaced in about 6 seconds. That gap is longer than the usual 3 seconds between balls.
- Redis carries live messages between instances. It is not the source of truth.
- If Redis is down, each instance reads new balls from the database every second. Chat, commentary and leaderboard messages do not cross instances until Redis returns.

## How the AI is kept from inventing statistics

- "Ask the match" computes every number in code from saved balls. Gemini only maps an unrecognised question to one from a fixed list.
- A question containing a word the matcher does not understand is refused.
- Commentary gets only one delivery's facts, and a filter rejects lines with digits, other players or unsupported events. The filter can miss a wrong claim.
- Innings highlights are written by code. Gemini only chooses which to show.

Voice questions are turned into text by the browser and follow the same path as typed ones.

## Push alerts

Subscriptions are stored per match. Endpoints are limited to known push services, because the server sends requests to them. The instance that bowled a wicket sends the alert, at most once every 30 seconds per match. Dead subscriptions are deleted.

## What breaks first at 100,000 fans

1. **Leaderboard messages.** The full leaderboard is sent to every socket after every over, so the cost grows with fans times predictors. Fix: send the top 20 and fetch a fan's own rank separately.
2. **One process per fan-out.** Each instance loops over its sockets on one thread. Fix: more instances behind a load balancer.
3. **Shared SQLite.** It cannot span machines and has one writer at a time, and its calls block the event loop. Fix: Postgres.
4. **Logins.** Password hashing is synchronous and delays balls. Fix: async hashing, ideally in a separate service.
5. **Push.** 100,000 sends per wicket belong in a queue with its own workers.

## Diagram

```mermaid
flowchart LR
  Sim[Ball simulator] --> DB[(SQLite)]
  Sim --> Hub[WebSocket hub]
  Hub --> Fans[Fan browsers]
  Fans -->|REST| API[HTTP API]
  API --> DB
  API --> AI[Gemini]
  Sim -. commentary and summaries .-> AI
  Hub <-. two instances .-> Redis[(Redis)]
  DB -. backup .-> B2[(Backblaze B2 via Litestream)]
```

## Data model

| Table | Holds |
|---|---|
| `users` | Accounts, password hashes and roles |
| `match_state` | Current score and position of each match |
| `balls` | Every kept delivery, by match and `seq` |
| `predictions` | One pick per user, match, round, innings and over |
| `messages` | Chat messages |
| `push_subscriptions` | Wicket alert subscriptions |
| `leases` | Which instance is bowling |
| `settings` | Saved server settings, such as push keys |

## Trade-offs

- **SQLite instead of PostgreSQL:** simple and fast on one machine, but two instances must share one file.
- **Reused AI commentary lines:** saves quota, but lines are not written freshly for each ball.
- **Code writes the answers:** the AI cannot change a number, but only supported questions can be answered.
- **Free hosting with a copied backup:** no cost, but recent writes can be lost and overlapping deploys can damage the backup.
