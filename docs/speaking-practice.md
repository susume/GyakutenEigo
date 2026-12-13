# Speaking Practice operations

Speaking Practice has separate student routes at `/speak/*` and an integrated
teacher workflow inside the GyakutenEigo dashboard.

## Teacher routes

The canonical teacher routes are:

- `/quiz-strike/teacher/speaking` — activity overview and active-session summary;
- `/quiz-strike/teacher/speaking/create` — create an activity;
- `/quiz-strike/teacher/speaking/activity/:id` — activity setup, launch, join code, and session controls;
- `/quiz-strike/teacher/speaking/activity/:id/edit` — edit an activity;
- `/quiz-strike/teacher/speaking/activity/:id/results?sessionId=...` — session results;
- `/quiz-strike/teacher/speaking/result/:participantId` — participant evaluation and transcript detail.

Existing `/speak/teacher/*` bookmarks remain compatibility aliases. They are
resolved by the browser into the shared teacher shell and authenticated once by
the existing QuizStrike teacher token. Student routes (`/speak/join/*`,
`/speak/session/*`, and `/speak/result/*`) are intentionally unchanged.

## Core Library

The built-in catalog is browsed progressively as Collection → Category →
Speaking Task. It is intentionally split so teachers can find a relevant
scenario quickly:

- School English: 31 tasks for junior-high students;
- Workplace English: 49 tasks for adults and workplace learners;
- Total: 80 built-in tasks.

School English preserves the original template ids and categories and includes
**HWG Giving Train Directions** under Travel & Transportation. This four-minute
assessment asks students at Tokyo Station to help a tourist reach Asakusa,
explain a transfer, answer a route question, and offer ticket help. The supplied
Tokyo train map is included in student Context, with the class expressions and
Japanese toolbox glosses under Useful English. Map notes supply the same route
facts to the partner and evaluator; times, fares and platforms remain unknown.

All 31 School English tasks also include R7 NEW HORIZON textbook connections,
an adapted example dialogue, relevant words with Japanese meanings, and an
additional communicative goal. Dialogues and source references appear under
Useful English when language support is allowed. Teachers can edit the dialogue
in Advanced settings; customization, saving and session snapshots preserve its
references. See [the textbook cross-reference](speaking-textbook-crosswalk.md).

The shared four-criterion rubric uses explicit 0-4 anchors, with N/A for missing
evidence or opportunity. Simple taught English and allowed support can earn full
credit. Repeated sentence starters, understandable grammar errors and a repaired
misunderstanding do not automatically cap a score. Teachers can inspect the guide
in previews and Advanced settings. See [the reusable rubric](fair-speaking-rubric.md).

Workplace English covers Luxury Car Sales, Hotels & Hospitality, Restaurants & Cafés,
Retail & Customer Service, Tourism & Visitor Support, and Office & Business.
Every built-in task is an editable Assessment-mode template that can be
previewed, customized into a teacher-owned activity, or used as-is. Unknown
professional facts are deliberately handled with check-and-confirm language
instead of encouraging employees to guess.

Task goals describe the communication outcome. Success conditions give teachers
observable evidence to look for; suggested steps, keywords and target expressions
are support rather than compulsory scripts. Natural equivalent wording counts,
and clear communication can succeed with minor grammar errors.

Workplace tasks include fictional reference notes where employees need vehicle,
menu, product, route, booking or project facts. Learners can see these under
Context when the teacher allows it, including tasks with no image. Useful English
includes the task's keywords when language support is allowed. Reference notes
also appear before the conversation and in the teacher's preview. Private
customer preferences remain for learners to discover through questions.

The partner, hints and evaluator use the same fact sheet. Unknown information
stays unconfirmed; agreeing to check or seek approval can be a successful next
step. Role-play does not make real bookings, payments or external checks.

## Local mock mode

1. Start PostgreSQL and set `DATABASE_URL` if you want to exercise Prisma persistence.
2. Set `SPEAKING_MOCK_MODE=true` in the server environment.
3. Run `npm run prisma:deploy` and then `npm run dev`.

Mock providers still use the real Activity → Session → Participant API path. A
test-only text body can be submitted by route tests; the browser flow records a
MediaRecorder `Blob` and uploads the binary body.

Without `DATABASE_URL`, the server uses the injected in-memory repository as a
development fallback. It is not durable and is never the production source of
truth when Prisma is configured.

## Production providers

Production requires both provider selections unless an explicit mock override is
being used:

Google AI Studio / Gemini:

```text
SPEAKING_AI_PROVIDER=gemini
SPEAKING_TRANSCRIPTION_PROVIDER=gemini
SPEAKING_GEMINI_API_KEY=server-only-secret
SPEAKING_GEMINI_MODEL=gemini-2.5-flash-lite
SPEAKING_GEMINI_TRANSCRIPTION_MODEL=gemini-3.5-transcribe
SPEAKING_SESSION_LIFETIME_SECONDS=28800
```

In Gemini mode, Practice sessions use Gemini 3.5 Flash-Lite for WebM, Ogg, WAV,
and MPEG audio. Assessment sessions and MP4 audio use the dedicated verbatim
transcription model. Set `SPEAKING_GEMINI_PRACTICE_TRANSCRIPTION=false` to use
the dedicated model for every session. The diagnostics response reports the
practice model for WebM separately from the dedicated model and aggregates
transcription metrics across both.

The OpenAI adapters remain available as an alternative by selecting `openai` for
both providers and supplying the corresponding OpenAI variables. A hybrid setup
is also supported when an OpenAI key is available:

```text
SPEAKING_AI_PROVIDER=gemini
SPEAKING_TRANSCRIPTION_PROVIDER=openai
SPEAKING_GEMINI_API_KEY=server-only-gemini-secret
SPEAKING_GEMINI_MODEL=gemini-2.5-flash-lite
SPEAKING_OPENAI_API_KEY=server-only-openai-secret
SPEAKING_TRANSCRIPTION_MODEL=gpt-4o-mini-transcribe
```

Gemini-only and mock mode remain supported; OpenAI is never required for
Speaking Practice. Both adapters use server-side HTTP requests. Do not prefix
these secrets with `VITE_`. If
`NODE_ENV=production` is missing a provider selection or key, the server fails
clearly at provider setup; it does not return a canned answer, transcript, or
evaluation.

Before a major Speaking release, an optional live evaluator smoke test can be
run with `SPEAKING_REAL_PROVIDER_SMOKE=true` and a server-side Gemini key:
`npm run test --workspace @quizstrike/server -- src` (or run the focused
`speakingProviders.test.ts` file). The test is skipped in normal CI and uses
only a synthetic exchange; it never sends student data.

## Turn latency and diagnostics

An opt-in pilot uses on-device transcription for a whole classroom session.
See the [pilot runbook and benchmarks](speaking-local-first.md) for model
preparation, permissions, eligibility, and rollback.

The normal turn remains a single request so existing clients keep their
idempotency, participant-token, lock, pause/end, and retry behavior:

```text
browser uploads Blob
  → bounded request parsing
  → selected transcription provider
  → persist student turn
  → prepare bounded conversation prompt
  → selected conversation provider
  → persist AI turn
  → browser speechSynthesis
```

The conversation prompt contains at most seven preceding turns plus the latest
student turn (eight turns total). The latest turn is sent in its own explicit
block and is not duplicated in the recent transcript. This preserves the short
classroom context while avoiding an ever-growing prompt.

Provider requests have bounded AbortController timeouts. Defaults are 15
seconds for transcription, 12 seconds for conversation and Help, and 30 seconds
for final evaluation. They can be overridden with the corresponding
`SPEAKING_*_TIMEOUT_MS` variables or the shared
`SPEAKING_PROVIDER_TIMEOUT_MS` value. The browser and Cloudflare turn proxy
allow 45 seconds for the complete turn so they do not abandon a valid request
while the two bounded provider calls and their queue/persistence overhead are
completing.

For a short diagnostic window, set `SPEAKING_LATENCY_DEBUG=true` on the server.
Successful turn responses include a bounded `latency` object, and the server
prints one aggregate `[Speaking latency]` record containing only byte count and
durations—not transcript text, audio, identifiers, or secrets. Turn diagnostics
are opt-in; return the variable to `false` after measurement.

To measure multiple real provider turns, keep the server diagnostic flag on and
run the helper with an existing active participant session and real recordings:

```text
SPEAKING_LATENCY_SESSION_ID=...
SPEAKING_LATENCY_TOKEN=...
SPEAKING_LATENCY_AUDIO_DIR=./path/to/recordings
npm run speaking:latency
```

The first recording is marked as the cold-provider candidate; later recordings
are labeled turn 2, turn 3, and so on. The helper never uses test text input and
prints timings only. Use a fresh classroom session because each recording is a
real student turn.

## Stored data and privacy

Prisma stores reusable activity configuration and rubric criteria, launched
session lifecycle fields plus an activity snapshot, participant classroom
metadata, transcript turns, and structured evaluations. Student access uses a
temporary opaque token; only its SHA-256 hash is stored. Teacher ownership is
checked on every teacher route.

Raw microphone bytes are held only for request validation and transcription.
They are not written to Prisma, browser storage, application logs, or the
transcript. Providers receive the selected activity context and transcript
needed for their operation; participant identifiers are not included in AI
prompts. Browser `speechSynthesis` speaks the returned AI text and is not a
data provider. While a single request is in progress, the browser shows
“Processing your answer” because it cannot honestly distinguish transcription
from reply generation until the server responds.

## Browser and lifecycle limits

The client selects the first supported `MediaRecorder` MIME type from WebM/Opus,
WebM, MP4, Ogg/Opus, and WAV. A recording is automatically stopped after 30
seconds. Browsers without `getUserMedia` or `MediaRecorder` show an honest
unsupported state. Safari/iPad MIME support can vary by OS version.

Sessions are ready after launch, active after teacher start, and can be paused,
resumed, ended, or expired. A session code is generated only at launch and is
not reusable after expiry/end. Server-side limits cover activity duration,
participant duration, turns, transcript/reply size, audio bytes, Help calls,
and request rate.

## Classroom readiness budgets and admission

Speaking uses explicit end-to-end budgets rather than one universal timeout:

```text
join admission / status / roster / result retrieval: 8s browser request budget
audio upload + request parsing + queue + transcription + conversation: 65s browser budget
transcription provider: 25s default (configurable)
conversation provider: 12s default (configurable)
Help provider: 12s default, 18s browser request budget
Finish acceptance: 8s browser request budget; it creates the durable evaluation job
evaluation provider: 30s default; durable job lease: 120s default
evaluation retry: up to 5 attempts with 10s / 30s / 2m / 5m backoff plus jitter
result/evaluation polling: 1–8s client backoff with jitter
Cloudflare ordinary API: 25s; Speaking turn proxy: 60s
```

The shared workload controller is bounded and configurable. Its defaults are
eight active provider operations, two evaluation slots, an 80-item queue, and a
25-second queue wait for transcription or five seconds for other operations.
An explicit queue wait applies to all operations. Interactive work takes priority
over evaluation. During large bursts, waiting replies take priority over new
transcriptions. As the queue drains, the remaining two-stage turns start early
so the last students can get replies in parallel. Tune deployments with
`SPEAKING_PROVIDER_CONCURRENCY`, `SPEAKING_EVALUATION_CONCURRENCY`,
`SPEAKING_PROVIDER_QUEUE_MAX`, `SPEAKING_PROVIDER_QUEUE_WAIT_MS`,
`SPEAKING_MAX_PARTICIPANTS`, `SPEAKING_VALID_JOIN_BURST`, and
`SPEAKING_INVALID_JOIN_LIMIT`. Provider calls can be tuned with
`SPEAKING_TRANSCRIPTION_TIMEOUT_MS`, `SPEAKING_CONVERSATION_TIMEOUT_MS`,
`SPEAKING_HELP_TIMEOUT_MS`, `SPEAKING_EVALUATION_TIMEOUT_MS`, or the shared
`SPEAKING_PROVIDER_TIMEOUT_MS`. Evaluation recovery uses
`SPEAKING_EVALUATION_LEASE_MS` and the optional response grace
`SPEAKING_EVALUATION_RESPONSE_GRACE_MS`.

Each API process accepts up to 60 concurrent recordings by default
(`SPEAKING_UPLOAD_CONCURRENCY`, maximum 64), subject to a shared 64 MiB audio
budget and 4 MiB per recording. The server counts streamed audio as chunks
arrive and reserves the full recording limit for HTTP-encoded bodies. It
releases audio after transcription. The teacher-only workload endpoint
reports current and peak reservations plus rejection counts under
`metrics.uploads`. The browser retries an explicit `SPEAKING_UPLOAD_BUSY`
once with the same recording and turn ID after the server delay plus jitter.

Run `npm run speaking:burst -- 1000` and
`npm run speaking:burst -- 1000 --stream` to exercise 40 simultaneous 96 KiB
recordings with and without Content-Length. The local HTTP test uses in-memory
storage and simulates one second each for transcription and conversation.
It checks participant isolation and replays three requests to detect duplicate
work. It reports first, median and p95 reply times and exits unsuccessfully if
any reply is missing. Change the delay to model slower providers. Live provider
quotas, recognition quality, network delays and Render capacity need separate
verification.

Valid joins use a classroom/session-aware burst budget with headroom above 40;
invalid codes use a separate stricter IP window. Both return a machine-readable
code and `Retry-After` when blocked. The load helper exercises the full five
phases when supplied an open session:

```text
SPEAKING_LOAD_CODE=ABC234 SPEAKING_LOAD_TEXT=true SPEAKING_LOAD_BASE_URL=http://127.0.0.1:4000 npm run speaking:load
```

The default turn phases use small deterministic staggered delays to resemble a
classroom wave. Set `SPEAKING_LOAD_TRUE_BURST=true` for a separate synchronized
provider stress burst; keep both runs disposable and do not treat mock results
as provider-capacity evidence.

Set `SPEAKING_LOAD_TEACHER_TOKEN` to collect aggregate workload telemetry from
the teacher-gated diagnostics route. Text turns are useful for local/mock
capacity tests only; they are not evidence of real-provider capacity.

Finish is intentionally asynchronous: the accepted request persists an
evaluation job, marks the participant as evaluating, and the browser can resume
the same job after refresh. Transient timeout, rate-limit, network, provider
5xx, and malformed structured-response failures enter `retrying`; the student
sees that the conversation is saved and never needs to retake the test. Auth
and request/configuration failures are terminal and are surfaced as teacher
attention. A retry never appends another transcript turn.

Gemini evaluations send their JSON Schema through `responseJsonSchema`.
`responseSchema` accepts a smaller OpenAPI schema and rejects the evaluator's
`additionalProperties` fields with HTTP 400. Migration
`20261008000000_recover_speaking_schema_failures` requeues failed `bad_request`
jobs from the affected release once, provided they have saved student speech
and no saved evaluation. It also restores the participant's evaluating state.
Jobs stay failed with a one-time recovery marker until a corrected worker
requeues them, so an older server cannot consume them during a rolling deploy.
The worker then prepares results from the existing transcript; students
do not need to repeat their task. New request/configuration failures remain
terminal instead of automatically retrying an invalid request.

Evaluation output is validated against the immutable activity snapshot. The
prompt includes the explicit student goal, support resources, rubric, timing,
Help metadata, and stable transcript turn IDs. The server then re-checks goal
requirements, filters evidence IDs to real turns, preserves exact student
quotes for Useful English, and matches goal requirements by text rather than
array position. Missing or invalid student evidence cannot establish goal
completion. Normal AI follow-ups do not automatically penalize interaction;
an unanswered information request followed by the same question is repair
evidence. All added coaching stays within the five-item schema limit.
Fluency is withheld unless every student turn has recording duration. Even
then, duration supports only a cautious communication heuristic: recording
length cannot establish pauses, hesitation, or smooth speech.

Claims and participant status changes are atomic in PostgreSQL. Expired jobs
stop after five attempts even across repeated crashes. The evaluation lease
covers the configured provider timeout, workload queue limit, and persistence
headroom. Student and individual teacher result pages poll pending work;
manual retries resume polling, and transient result-fetch errors reconnect.
The `GET /api/speaking/diagnostics/evaluations` teacher route exposes
aggregate attempt, retry, failure, parse/schema, queue-wait, provider-time,
prompt-size, response-size, and p50/p95/p99 latency metrics without transcript
or audio content. These aggregates are process-local and should be exported to
the deployment metrics system if longer retention is needed.

In-memory development state cannot survive a process restart; production must
use the Prisma repository and run both `20260905000000_speaking_reliability`
and `20260912000000_speaking_evaluation_resilience`. The latter adds retrying
state, retry schedule metadata, and evaluator metadata while preserving old
evaluations through optional/backfilled fields. A production release still
requires a controlled real-provider classroom test; mock-provider results do
not establish support for 40 simultaneous students.
