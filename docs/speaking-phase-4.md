# SpeakCheck Phase 4 validation and rollout

## Status and implementation audit

The starting checkout was clean at `03faec9` on `codex/fix-onnx-ci-install`. Phase 3 already provided a flag-gated, local-only reading assignment, a public original-passage practice route when enabled, private versioned imports, provisional assessment, append-only moderation, deterministic conversation, a speech benchmark and a per-session preparation check. The Phase 3 teacher and student layouts remain the baseline. The existing durable evaluation jobs, session join tokens, teacher authentication and PostgreSQL boundaries continue to own classroom data.

| Area | Phase 4 workflow |
| --- | --- |
| Recognition and reading | Use the opt-in `/speak/prepare` lab to check WASM readiness, test fresh and cache-only startup, choose a recording source, compare against verified speech, and inspect passage versus transcript differences. Exports include model revisions, timings, error counts, model/cache status and bounded failure records. Audio, file names, versions of the reference text, recognized text and raw browser identifiers stay out of exports. |
| Conversation | Use **Adaptive conversation** in an owned teacher activity. Run authored scenarios with controlled responses. The preview explains the last action, identifies objectives and points to the corresponding numbered responses. It has no submission or assessment side effects. For an authorized spoken sample, run local recognition in the lab and use an approved de-identified utterance in the preview. |
| Calibration | Enter independent levels 0–4 or N/A for each criterion in the Reading Lab before revealing the automated level. Use authorized playback. Export the score pairs and combine them for the agreement script. The optional comment remains local to the tab. |
| Readiness | Prepare learner devices through the existing activity readiness check and observe status in the teacher roster. Use the lab for controlled cold/cache-only tests outside a formal class. |
| Storage | There is currently no recording bucket, upload grant or playback endpoint. Use the offline capacity calculator and provider dashboards to assess an authorized trial. Remaining quota is unknown without verified plan and usage values. |

No Phase 4 flag is needed for changes inside the existing Read Aloud and Adaptive pilot gates. Keep those gates off by default. The diagnostics route uses the existing build-time opt-in. Use a controlled local or staging build and share authorized files through the school’s approved process.

## Recognition and reading protocol

1. Start with one teacher device using original synthetic material. Compare a truly cold browser context with a tab reopened on the same prepared profile. Verify actual inference and playback. Check both microphone permissions and the specific WAV, WebM or MP4 codec produced by the intended device.
2. Obtain school approval and follow its consent, deletion and access process before using pupil recordings. A school reviewer should listen independently and transcribe the words actually spoken, including repetitions and self-corrections. Keep that working file under school control. Avoid copying names or identifying details into any diagnostic export.
3. Select the recording source explicitly. Use separate samples across grades and broad proficiency groups, including short and long utterances, quiet speech, natural hesitation, incomplete sentences, typical errors, and quiet and classroom-noise conditions. Make cohort assignments independently of recognition and avoid reporting small identifiable groups.
4. In the reading lab enter the original passage and the manually verified words in separate fields. Use recognized versus verified words to measure model errors. Use verified words versus the passage to review reading differences. Use recognized versus passage only as the device’s provisional signal. A token edit is not a pronunciation error.
5. For each condition report sample count, failed or missed recordings, hallucinated words on silence controls, substitutions, deletions, insertions, WER and latency median and p95. Keep startup and recognition times separate. Use sum of edit counts divided by sum of verified words for pooled WER. Report silence separately. Have reviewers inspect whether recognition errors change valid objective completion or reading levels, especially at lower proficiency.
6. Exercise a canceled download, restarted browser, cache eviction under an approved test profile, lost Wi-Fi and interrupted inference. Recheck cache-only preparation, try permitted WASM and document recovery or an equal alternative. Leave school filtering in place.

For long audio use 15, 30, 60 and 90 seconds, with separate silence, pauses, repeated sentences, boundary errors, unsupported codecs and a deliberately over-limit sample. Run the existing benchmark with an original synthetic WAV of “I like reading books. My favorite subject is English.” Use a Vite dev server on loopback, set `SPEAKING_E2E_WAV` and optionally `SPEAKCHECK_CHROME_PATH`, `SPEAKCHECK_BENCHMARK_MODELS=moonshine` and `SPEAKCHECK_BENCHMARK_ROUNDS=3`. Run `node scripts/speakcheck-reading-benchmark.mjs`. The harness repeats a synthetic phrase and runs the product inference and alignment modules. It is suitable for regression timing and boundary checks. Use representative speech and managed-device memory measurements before extending the 90-second product cap.

### Measured synthetic long-audio results

Windows developer Chrome, Moonshine Tiny q8 on WASM, three repetitions per duration, with other local checks running. Times include decoding and inference. The p95 at this sample size is the maximum observed.

| WAV duration | PCM bytes | Median | p95 | WER range |
| --- | ---: | ---: | ---: | ---: |
| 15 s | 480,044 | 4.75 s | 6.43 s | 0% |
| 30 s | 960,044 | 10.20 s | 11.07 s | 0% |
| 60 s | 1,920,044 | 16.29 s | 17.64 s | 0% |
| 90 s | 2,880,044 | 19.50 s | 25.69 s | 0% |

Fresh model preparation took 28.11 s with 32,079,632 model bytes received. Cache-only preparation took 10.72 s with zero model bytes received. Silence returned `no-speech`, a 91-second file returned `too-long`, and an invalid WAV returned `decode`. These runs used one repeated synthetic voice, with no authorized learner recordings, classroom noise or managed-device memory sample. They establish no learner accuracy or capacity threshold.

## Passage approval and classroom review

Rechecked both supplied text files with the aggregate-only converter. Here We Go produced 64 candidates and 13 flagged sections. New Horizon produced 66 candidates and four flagged sections. Neither edition nor any candidate has been approved. No textbook content was exported or added to the checkout. See the [private conversion workflow](speaking-phase-3.md#passage-import).

Open the private Read Aloud setup, preview the JSON batch and expand each candidate. Check headings and missing sections against the source edition, then edit grade, title, publisher, edition, optional publication year, unit, part or the exact English passage as needed. The preview warns about other editions and matching library entries. The import validates duplicate locators and metadata again before publication to the owner’s library. Edits clear the sharing attestation. Identical imports keep their version. Changes under the same locator create a new version. Use a distinct verified edition label for separate editions. Publication year is descriptive metadata. Historical runs retain their original assignment snapshot.

Independent practice uses the original sample catalog, local pronunciation playback and unlimited repeat attempts with page-local feedback. A classroom session assigns a specific passage and rubric by QR or code. The current configuration accepts one submission per participant and shows provisional feedback while waiting for confirmation. Use a new session for a formal retake. Configurable attempt and visibility policies require a classroom decision and an explicit attempt model before implementation.

Teachers can filter waiting submissions, compare the original reference and the device transcript, enter verified words if they actually heard the reading, and see recalculated word-match indicators without changing the original assessment. The teacher can record levels and a comment, confirm, reopen and proceed to the next student. Verified transcripts are part of the owner-only append-only review, separate from the device turns and original provisional evaluation. There is no automatic grade change after a correction. Select N/A for evidence the teacher could not observe. The review explicitly marks recording evidence as not collected. There is no audio replay link or inferred timestamp.

## Agreement and fairness

Use the Reading Lab on synthetic material first. In an authorized calibration round have the teacher score independently before revealing the provisional level. Have a second teacher independently score a representative subset to establish a teacher–teacher baseline. Consolidate only score pairs by criterion, source and sufficiently broad condition. Run `node scripts/speakcheck-assessment-agreement.mjs <private-pairs.json>`. It reports comparable counts, exact and within-one agreement, mean absolute difference, overrides, directional error, N/A counts and quadratic weighted kappa when defined. Never convert N/A to zero. Include sample sizes, especially for kappa, and review large disagreements qualitatively. Determine validity thresholds only after pilot baselines exist.

The experimental reading rubric uses 35% accuracy, 25% pronunciation, 25% fluency and 15% expression. Text alignment only estimates reading accuracy. Acoustic criteria need teacher evidence. Do not penalize a Japanese accent, different English varieties, natural hesitation, self-correction, or ordinary recognition and device failures. Distinguish learning goals from whether the software captured evidence. For adaptive tasks record false positive objective completion and missed valid responses separately against human labels. Match or branch behavior in the synthetic regression is not educational calibration.

## Private storage and operating limits

Raw audio stays in the browser. There is no real retention in this build. A private evidence pilot needs school authorization and documented retention, a disposable storage project or an explicitly approved separate bucket with verified headroom, and a codec/listening check on school devices. No project storage inventory, actual free capacity, or cached/uncached playback allowance has been verified for this account.

The proposed implementation must reserve bytes and bind an opaque pending attempt to the authenticated student before an expiring one-object upload. Validate container/codec, size and duration server-side before accepting the submission. Associate the verified storage object and provisional transcript atomically. Treat the transcript as a separate, fallible source. Use idempotent finalization and explicit states for pending, retryable storage failure, not collected, available and expired. Serve playback only through owner checks and short-lived signed URLs. Keep storage credentials server-side and exclude object paths and signed URLs from analytics. Reconcile abandoned reservations and orphan objects, authorize manual deletion and implement retention by review status. A candidate policy is 30 days after confirmation, pending written school approval. Never silently expire unreviewed evidence. Validate cross-owner denial, replay, interruption, quota rejection, expiry and deletion before a school trial. [Supabase Storage access controls](https://supabase.com/docs/guides/storage/security/access-control)

For forecasting run `node scripts/speakcheck-recording-capacity.mjs --bytes 360000 --seconds 60 --retention-days 30 --attempts-per-week 1`. Pass a real measured median or a conservative percentile when available. Use `--storage-limit-bytes` and `--storage-used-bytes` only after measuring and confirming storage under the same quota. Add playback reads per file with `--plays-per-recording`. The model rounds a retention period up to whole weekly batches, excludes transport overhead and treats playback as a full file per play.

| Learners | Weekly upload or one playback pass, 60 s | 30-day retained, 60 s | 30-day retained, 120 s |
| ---: | ---: | ---: | ---: |
| 40 | 14.4 MB | 72 MB | 144 MB |
| 120 | 43.2 MB | 216 MB | 432 MB |
| 500 | 180 MB | 900 MB | 1.8 GB |
| 1,000 | 360 MB | 1.8 GB | 3.6 GB |

These are estimates at 48 kbit/s, one recording per student per week and one full play. A second attempt doubles the estimated volume. At 120 seconds the table projects a future scenario beyond the current 90-second cap. Repeated local practice adds zero recording bytes to server storage. The benchmark measures PCM bytes, not compressed classroom quality. Measure uploaded bytes and actual playback egress separately. Supabase advertises 1 GB file storage, 500 MB database size, 5 GB uncached egress and 5 GB cached egress on Free. Provider dashboard usage and remaining project headroom take precedence over public plan limits. Forty uncached Moonshine clients can fetch about 1.28 GB of model assets before runtime assets and transfer overhead. Measure database growth, queue depth, model/runtime egress and peak loads as the cohort grows. [Supabase pricing](https://supabase.com/pricing) · [Render free service limits](https://render.com/docs/free)

## Staging and rollout

Use loopback and a disposable PostgreSQL database for validation. Apply `npm run prisma:deploy` there. Run the ordinary build and workspace tests. Run the opt-in PostgreSQL Read Aloud and local restart suites with `SPEAKCHECK_TEST_DATABASE_URL` set to that isolated loopback database. The optional publication year and verified transcript use existing JSON fields. No Phase 4 DDL or historical rewrite is required.

Browser verification uses `npm run test:e2e -w @quizstrike/web -- e2e/speaking-benchmark.spec.ts e2e/speaking-reading.spec.ts` with the original WAV above. Set `SPEAKCHECK_TEST_PREVIEW_PORT` if the default local preview port 4173 is occupied. The test API listens on port 4000.

Set `SPEAKING_PROVIDER_INDEPENDENT_ONLY=true`, `SPEAKING_READ_ALOUD_ENABLED=true`, `SPEAKING_STRUCTURED_ENABLED=true` and `SPEAKING_ADAPTIVE_ENABLED=true` only on the isolated API. Set `VITE_SPEAKING_LOCAL_DIAGNOSTICS=true` before building the controlled web preview. Read Aloud and structured activities use the local recognizer and rules without an external AI fallback. Legacy provider integrations are outside the local-only pathway. Google’s Gemini Developer API terms restrict applications directed at or likely to be accessed by people under 18. [Gemini API additional terms](https://aistudio.google.com/docs/terms#age-requirements)

Hosted staging remains pending. The Render connector reported no selected workspace, so current service inventory and usage were not verified. The last confirmed inventory in the Phase 3 runbook listed the production API only. A possible no-additional-cost staging setup uses a separately approved Render Free web service, isolated web origin and disposable database within verified included limits. Use a separate JWT secret, tight CORS, synthetic accounts, no real recordings, and the independent-only policy. Verify provider capacity and explicit account/workspace approval before creating resources. Repeat migration and restart checks with intended PostgreSQL transport and version. This repository’s production database, API and release workflow are outside staging.

Pilot in waves of one teacher device, one managed device, then 5, 10, 20 and 40 managed devices on the school network. Track joined, prepared, recovered and completed devices. Time startup, first inference, reply, acknowledgement, final evaluation and roster updates. Run staggered and uncached preparations separately. Check cache survival after reboot/browser update, common iPad and Chromebook formats, and CPU-only fallback. Record no identifying identifiers in the shared diagnostic sheet. Use synthetic or authorized ungraded activities before formal assessment.

| Gate | Required evidence before general rollout |
| --- | --- |
| Reliability | No lost acknowledged submissions or duplicates. Try retries, refresh, restart and intermittent network before a 40-device school run. Investigate at least 95% unassisted completion as an engineering target and document recovery or an equivalent alternative for everyone. |
| Privacy | No unauthorized transcript or recording access. No external AI traffic on managed devices. School authorization before any private audio trial. |
| Assessment | Representative Japanese learner WER and failure baseline, independent teacher scoring and an agreed fairness review. Avoid validity claims from synthetic clips. |
| Content | School-confirmed editions, source use permission and approval of each assigned passage. |
| Operations | Hosted isolation, verified capacity and no unexpected billing. Confirm measured storage and listening quality before enabling recording retention. |

Roll back by pausing new classroom launches and enabling an equivalent manual pathway where needed. Turn off Read Aloud and Adaptive flags on the reading-aware API, and disable structured mode if the incident affects it. Redeploy a web build with the diagnostics flag off. Keep additive Phase 3 schema and persisted records. Flag rollback on the reading-aware API preserves old results. Stored teacher verification is optional read-compatible JSON. Before rolling back application code, settle active experimental runs and keep a build that understands the local/provider-independent boundary. Resume from synthetic staging, then school-authorized validation and finally a bounded classroom cohort.

## Verification record

- Workspace build and type checks passed.
- The workspace test run passed 834 tests with zero failures. The unrelated PostgreSQL advisory-lock test and the live Gemini smoke were skipped. The separately configured PostgreSQL Read Aloud and restart tests ran and passed in that suite.
- Fresh disposable PostgreSQL 18 accepted all 25 migrations. The upgrade from `d500e5d` preserved the fingerprint of historical records, including the synthetic queued evaluation. The schema recovery SQL regression passed.
- The adaptive matrix checked selected branches and objective evidence for paraphrases, negatives, contradictory responses, third-person answers, clarification requests and self-correction. These fixtures are engineering regression cases.
- Both focused Chrome Playwright cases passed with disposable PostgreSQL. They exercised cold and cached inference, metrics and blind calibration exports, private import approval after an edit, a real local WAV transcription, a verified-word correction, teacher confirmation and the student's refreshed result. The reading test includes the 390 px upload and teacher setup, 768 px student result and desktop moderation.
- The Phase 3 baseline screenshots were available and reviewed. Japanese practice copy was checked at 390, 768 and 1280 CSS pixels in Chrome. Verified local screenshots are under `tmp/speakcheck-phase4-qa`. Real managed devices, learner assessment and screen readers remain classroom-pilot work.
- Scoped lint passed. Repository-wide lint still reports five errors in pre-existing athletics and speaking scratch scripts.
