# Fluency Path — طريق الطلاقة

A full-stack English-learning web app for Arabic speakers, built around one fixed
path instead of random sources: **input (reading + listening) → output (speaking
with the same words) in the same session**, from A2 to C1.

> All lesson/practice content is original, written for this project.

## Stack & why

| Layer | Choice | Why |
|---|---|---|
| Frontend | React 19 + Vite + TypeScript | Conventional, fast dev loop, strong typing |
| Backend | Node + Express + TypeScript | Simple REST API, same language/types as frontend |
| Persistence | JSON file behind a `StateRepository` interface | Zero native deps, runs anywhere; swap for SQLite/Postgres without touching routes |
| Shared | `shared/` types + pure logic | Placement, SRS, correction, validation, speech state machine are unit-tested once and used by both sides |
| Tests | Vitest + Supertest | Fast unit + API tests |

## Architecture

```
Browser (React SPA, Arabic RTL chrome + English LTR content)
   │  fetch /api/*  (Vite dev proxy -> :4000)
   ▼
Express API (backend/src/app.ts)  ── validation, unified errors {error:{status,code,message}},
   │                                  per-user isolation via x-anon-id, rate limiting
   ▼
StateRepository (backend/src/store.ts) ── JsonStore (data/state.json, {users:{id:state}}) | MemoryStore (tests)
shared/  types.ts · content.ts (12 books / 48 lessons) · practice.ts · logic.ts (pure, tested)
```

## Run it

```bash
npm install
npm run dev        # API on :4000, web on http://localhost:5173
npm test           # unit + API tests
npm run build      # backend tsc + frontend vite build
npm run typecheck
```

Copy `.env.example` to `.env` to change `PORT` / `DATA_FILE`.

## Features

- **Path:** 12 books (A2–C1), 48 lesson slots, winding path map, progress rings.
  Content honesty: all 48 lessons are playable with original passages/vocab/
  grammar/MCQs/speaking prompts generated from authored topic banks; the first
  lesson of each book is flagged `authored`. Passages are short study texts,
  not a full commercial course — expanding them is data work, not code work.
- **Lesson loop:** reading with tap-any-word Arabic meanings (built-in
  dictionary), TTS listening with play/pause/resume/stop, rate control,
  single-session speech state machine (idle/playing/paused/completed/error),
  word highlighting via boundary events where supported, grammar point,
  comprehension MCQs, speaking prompts (mic where supported + typed fallback)
  with rule-based Arabic correction and target-word checks.
- **Vocab:** save words, spaced-repetition flashcards (SM-2 lite), search/filter.
- **Placement test:** adaptive 12 questions; all-wrong → A2, all-correct → C1,
  guaranteed result (nearest-level fallback, covered by tests).
- **Progress:** daily plan/goal, XP, streak, achievements, stats dashboard
  with 14-day activity chart and per-level progress.
- **Practice hub:** 32 grammar drills, phrasal verbs/collocations, idioms,
  academic vocab, pronunciation minimal pairs + word stress, listening
  dictation, IELTS Speaking Parts 1–3 with timers and a *training* band
  estimate (labelled, not an official IELTS score), writing tasks with
  correction, error notebook, weekly challenge.
- **AI partner:** rule-based local partner grounded in the current lesson's
  vocab/prompts; chat persisted. (No external LLM dependency, so no feature
  silently dies in a shared/public build — translate/evaluate/chat always
  answer locally, with honest degradation messages.)
- **Per-user isolation:** the frontend generates a stable anonymous device
  UUID (localStorage) and sends it as `x-anon-id`; the backend validates the
  format and scopes every state read/write to that user. Visitors never share
  progress/vocab (covered by tests). This is device identity, not accounts —
  clearing browser storage starts a fresh profile.
- **Completion integrity:** finishing a lesson sends the raw MCQ + speaking
  answers; the server scores them (comprehension 40% + speaking 60%) and
  awards XP from the real score. Client-supplied scores are ignored, and
  completion without answers is rejected with `422 INCOMPLETE_LESSON`.
- **Honest errors:** frontend maps status/code to accurate Arabic messages
  (network vs validation vs rate-limit vs server), never retries fatal 4xx,
  and expensive endpoints are rate-limited (`429` + `retryAfter`).
- **Lesson session safety:** draft autosave to localStorage with resume after
  refresh (cleared on completion), confirm-before-exit + `beforeunload`
  guard, modal Escape/scroll-lock, stale mic/correction errors cleared on
  edit, passage words are spans with event delegation (keyboard word-picker
  provided), `aria-live` status region, TTS seek/restart with approximate
  word highlighting, and a warning when no English voice exists.
- **Attempts history:** speaking/writing attempts (your text + correction +
  score) are stored per user and shown in Stats.
- **Code splitting:** practice/stats/settings screens are `React.lazy` chunks.
- **Settings:** daily goal, audio speed, show/hide Arabic, dark mode.
- **Accessibility/UX:** aria-labels, keyboard focus visible, aria-live status,
  RTL/LTR handling, hover micro-interactions, animations that respect
  `prefers-reduced-motion`, mobile responsive.
- **Validation:** empty/whitespace/oversized/emoji/mixed Arabic-English input
  handled on client and server; unified API error format; loading/error states
  with retry.

## API reference

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | liveness |
| GET | `/api/books` · `/api/lessons?level=` · `/api/lessons/:id` | catalogue |
| GET | `/api/practice` | practice-hub content |
| GET | `/api/state` | this user's state + streak + achievements (`x-anon-id` required) |
| POST | `/api/translate` `{word}` | built-in dictionary lookup |
| POST/DELETE | `/api/vocab`, `/api/vocab/:word` | save/remove word |
| POST | `/api/vocab/review` `{word, grade 0..2}` | SRS review |
| POST | `/api/lessons/:id/complete` `{mcqAnswers, speakingAnswers}` | server-scored completion (+XP from real score; 422 if answers missing) |
| POST | `/api/evaluate` `{text, targetWords, kind, refId}` | correction + score |
| POST | `/api/ielts/evaluate` `{text, seconds}` | training band estimate |
| POST | `/api/settings` | update settings (clamped/validated) |
| POST | `/api/chat` `{text, lessonId}` | lesson-grounded partner reply |

## Deploy on Cloudflare Workers (free workers.dev subdomain)

The same app also runs as a single Cloudflare Worker: `worker/src/index.ts`
implements the identical `/api/*` routes with fetch-style handlers (shared
logic/content reused), per-user state lives in Cloudflare KV (binding
`STATE_KV`, one `user:<uuid>` key per anonymous device id), and the built
frontend is served from the same Worker via Workers Static Assets with SPA
fallback. The Express version above is untouched and still works locally.

Resulting URL shape (free, no domain purchase or renewal, HTTPS automatic):

```
https://read-to-speak.<your-account-subdomain>.workers.dev
```

`read-to-speak` is the Worker name (first label, chosen in `wrangler.toml`);
the middle label is your Cloudflare account's workers.dev subdomain. A custom
domain (e.g. `ieltslab.com`, ~$10–12/year) can be attached later in minutes
from the Cloudflare dashboard, but is not required.

### One-time setup + deploy

```bash
npm install                 # installs wrangler (devDependency)
npx wrangler login          # connect your Cloudflare account (browser OAuth)
npm run cf:kv:create        # creates the STATE_KV namespace, prints its id
# paste that id into wrangler.toml, replacing REPLACE_WITH_KV_NAMESPACE_ID
npm run deploy              # builds frontend, then `wrangler deploy`
```

Local Worker preview (uses a local KV simulation): `npm run cf:dev`.

### Free-tier notes & Worker-specific limitations

- Workers free plan (100k requests/day) and KV free tier (100k reads/day,
  1k writes/day, 1 GB) are far above this app's per-user usage; static asset
  requests are free and unmetered.
- KV is **eventually consistent**: a write can take up to ~60s to be visible
  in other regions, so a state read immediately after a write from a
  different region may briefly show the previous value. Same-device flows
  are normally read-your-writes in practice.
- Rate limiting is in-memory **per isolate**: counters are not shared across
  isolates/regions and reset when an isolate recycles, so it blunts bursts
  rather than enforcing a hard global quota.
- Identity is still the anonymous per-device UUID (`x-anon-id`) — isolated
  per browser, not synced across devices, lost if browser storage is
  cleared. No accounts/auth yet.
- Without the KV binding the Worker falls back to in-memory state (used by
  the unit tests); that data is non-durable and per-isolate, so always bind
  `STATE_KV` in production.

## Limitations (honest)

- No accounts/auth: identity is an anonymous per-device UUID, so progress is
  isolated per browser but not synced across devices and is lost if browser
  storage is cleared. State is one JSON file keyed by user id; add real auth
  + a database (and per-user rows) for multi-device production.
- Rate limiting is in-memory per process (resets on restart, not shared
  across instances); error logs are structured JSON without user text, but
  there is no external monitoring/alerting yet.
- TTS word highlighting/seek are approximate (boundary events where the
  browser provides them, timer estimate otherwise); there are no recorded
  lesson MP3s in this standalone build.
- Correction/partner/band are local rule-based systems, not an LLM or official
  IELTS assessment.
- TTS/recognition quality depends on the browser (Chrome recommended);
  typed fallbacks are always available.
- Lesson passages are concise original study texts; a production course would
  expand each lesson's reading/listening material.
- No push reminders (web app without notification permission flow).
