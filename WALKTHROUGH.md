# Walkthrough notes

## How does a reconnecting fan get missed balls?
The app remembers the last `seq` and reconnects with `?since=<seq>`. The hub (server/src/hub.js) first
starts queueing live messages for that socket, then reads missed balls from Postgres, sends them, and
flushes the queue while skipping any `seq` already sent. Queueing before reading closes the gap.
Retries use growing delays with random jitter.

## How do you stop the AI inventing stats?
- Ask: the AI only picks an intent from a fixed list. `answerIntent` computes numbers from stored balls.
- A player named by the AI must also appear in the question.
- Commentary: the AI sees one delivery only, and `isGrounded` drops lines with unknown numbers or events.
- Summary: highlights are computed by code; the headline is rejected if it has a new number.
- Limit: text checks cannot catch every invented phrase, and the AI could pick the wrong intent.

## What breaks first at 100,000 fans?
1. One Node process cannot hold and write to 100,000 sockets. Chat is worst: messages x fans.
2. A server restart makes everyone reconnect and replay from the database at once.
3. Each scored over updates predictions one row at a time.
Fixes: several hub instances behind Redis pub/sub with a single simulator, recent balls cached in memory,
sampled or batched chat, scoring in one SQL statement, and a CDN for the static app.

## Where to look
| Topic | File |
|---|---|
| Cricket rules and scoring | shared/cricket.js |
| Ball order, locking, scoring | server/src/match.js |
| Realtime | server/src/hub.js |
| Roles | server/src/auth.js |
| AI | server/src/ask.js, commentary.js, moderation.js |
| Client reconnect | web/src/useLiveMatch.js |
