# Architecture

## Diagram
```mermaid
flowchart LR
  Sim[Ball simulator] --> Match[Match: single write queue]
  Match --> DB[(Postgres)]
  Match --> Hub[WebSocket hub]
  Hub <--> Web[React app]
  Web --> API[Express REST API]
  API --> Match
  API --> DB
  API --> LLM[Groq / Gemini]
  Job[Commentary job] --> LLM
  Job --> DB
```

## Data model
| Table | Key columns | Rule |
|---|---|---|
| users | id, email (unique), password_hash, role | role is fan or admin |
| balls | match_id, seq (key), cycle, innings, over_no, data | seq only increases |
| predictions | user_id, cycle, innings, over_no, bucket, points | one per fan per over |
| chat | user_id, text, created_at | only allowed messages are stored |
| commentary_cache | key (hash of ball facts), line | reused on every loop |
| summaries | match_id, cycle, innings, data | one per innings |

The demo match itself is defined in code, so there is no matches table.

## Flow of one ball
Save to Postgres, broadcast to fans, score any finished over, announce the next over.
A reconnecting fan sends `since=<seq>`; live messages are queued while missed balls are read.

## Trade-offs
| Choice | Benefit | Cost |
|---|---|---|
| Plain `ws` | Matches the required contract | Reconnect logic written by hand |
| Scripted, looping match | AI commentary is generated once | The same match repeats |
| Scorecard computed from balls | One set of rules for server and app | Recomputed as balls arrive |
| Single server instance | Simple and ordered writes | Cannot scale out without Redis |
| AI picks intent, code computes | Numbers come from stored data | Fewer kinds of question answered |
| Moderation fails open | Chat keeps working if AI is down | Only the word list applies then |