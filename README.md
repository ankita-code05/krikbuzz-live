# Krikbuzz Live

A real-time cricket match centre with a looping simulated T20, predictions, fan chat and grounded AI.

## Run locally
Needs Node 20+ and Postgres (a free Neon database works).

    npm install
    cp .env.example .env      # fill in DATABASE_URL at least
    npm run build
    npm start                 # http://localhost:3000

For UI development run `npm start` and, in another terminal, `npm --prefix web run dev`.

## Test
    TEST_DATABASE_URL=postgres://... npm test      # WARNING: wipes that database
    npm run loadtest -- https://your-app.onrender.com 50 10

Without `TEST_DATABASE_URL` the contract tests are skipped.

## Deploy (Render + Neon)
1. Create a Neon project in the Singapore region and copy its connection string.
2. Push this folder to a GitHub repository.
3. In Render choose New > Blueprint and pick the repository.
4. Enter DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD, GROQ_API_KEY and, optionally, GEMINI_API_KEY.
5. Open `/api/health`, then run the load test against the live URL.

Render's free service sleeps when idle; open the site shortly before a demo or use a paid instance.

## Architecture
    simulator -> match (single write queue) -> Postgres
                      |-> WebSocket hub -> every fan
    commentary job -> LLM -> commentary_cache (read synchronously for each ball)

## API
| Route | Auth |
|---|---|
| GET /api/health | none |
| POST /api/auth/signup, /api/auth/login, GET /api/auth/me | none / bearer |
| GET /api/matches, /api/matches/demo, .../balls?since=, .../scorecard, .../summary, .../leaderboard, .../chat | none |
| POST .../predictions, .../chat, .../ask; GET .../predictions/me | bearer |
| POST .../simulate `{ "balls": 1-30 }` | admin |
| WS /ws?matchId=demo&since=seq | none |

WebSocket message types: `ball`, `next`, `leaderboard`, `chat`, `summary`.

## Decisions
- Predictions are accepted only for the next over, and lock when its first ball is saved.
- "3 for the next one" is read as an adjacent bucket, on either side.
- Overs that are never bowled because an innings ends early score 0.
- `seq` never resets; `cycle` separates each loop of the demo match.
- Commentary is generated once per scripted delivery and reused, to fit free AI quotas.
- Admin accounts come only from environment variables. Signup always creates a fan.

## Known limits
- One server instance only: the hub, rate limits and simulator are in memory (Redis scaling is not built).
- If the AI is unavailable, commentary uses templates and moderation uses the local word list only.
- The word list cannot catch all abuse.
- The ball table grows by about 35,000 rows a day; add cleanup for long-running use.
- Push notifications are not built. Bonus features included: offline scorecard (PWA) and voice questions.
