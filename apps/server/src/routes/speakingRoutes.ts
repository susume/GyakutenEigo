import express, { type Application, type NextFunction, type Request, type Response } from "express";
import {
  speakingTeacherDate,
  isFinishedSpeakingSession,
  SPEAKING_LIMITS,
  SPEAKING_LOCAL_TRANSCRIPT_CONTENT_TYPE,
  SPEAKING_READING_MAX_TEXT,
  SPEAKING_READING_VERSION,
  SpeakingPassageImportSchema,
  SpeakingReadingRubricSchema,
  SpeakingReadingReviewSchema,
  SpeakingReadingTranscriptSchema,
  defaultSpeakingReadingRubric,
  SPEAKING_PRACTICE_LANGUAGE,
  SpeakingCreateActivityInputSchema,
  SpeakingEvaluationSchema,
  SpeakingJoinInputSchema,
  SpeakingLocalSpeechReadinessSchema,
  SpeakingLocalTranscriptSchema,
  SpeakingStructuredPlanSchema,
  SpeakingTurnInputSchema,
  speakingActiveElapsedMs,
  speakingOverallScore,
  hasHwgDoctorRubric,
  hwgDoctorGrade,
  speakingFeedbackCopy,
  recommendedSpeakingSupportSettings,
  resolveSpeakingSupportSettings,
  type SpeakingEvaluationJob,
  type SpeakingActivity,
  type SpeakingCreateActivityInput,
  type SpeakingEvaluation,
  type SpeakingParticipant,
  type SpeakingParticipantResult,
  type SpeakingReadingAssignment,
  type SpeakingSession,
  type SpeakingTurn,
  type TeacherUser
} from "@quizstrike/shared";
import { SPEAKING_CORE_LIBRARY } from "@quizstrike/shared";
import { randomBytes, randomInt } from "node:crypto";
import { performance } from "node:perf_hooks";
import { PrismaClient } from "@prisma/client";
import {
  createInMemorySpeakingState,
  createSpeakingRepository,
  findSpeakingTurnPair,
  hashSpeakingToken,
  SpeakingParticipantAdmissionError,
  type InMemorySpeakingState,
  type SpeakingSessionAccess,
  type StoredSpeakingParticipant,
  type SpeakingRepository
} from "../speakingRepository.js";
import {
  createSpeakingProviders,
  speakingEvaluationProviderModel,
  speakingTranscriptionProviderModel,
  speakingProviderTimeoutMs,
  speakingProviderFailureDetails,
  SpeakingProviderError,
  type ConversationProvider,
  type EvaluationProvider,
  type HelpProvider,
  type TranscriptionProvider,
  type TranscriptionResult
} from "../speakingProviders.js";
import { buildConversationPrompt, buildEvaluationPrompt } from "../speakingPrompts.js";
import { adaptiveConversationAlgorithm, adaptiveProgress, assessStructuredConversation, defaultStructuredPlan, structuredProgress } from "../speakingStructured.js";
import { assessSpeakingReading, readingActivityRubric } from "../speakingReading.js";
import {
  SPEAKING_EVALUATION_MAX_ATTEMPTS,
  SPEAKING_EVALUATION_MANUAL_RETRY_COOLDOWN_MS,
  SPEAKING_EVALUATOR_PROMPT_VERSION,
  SPEAKING_GEMINI_SCHEMA_RECOVERY_CODE,
  buildSpeakingInteractionMetadata,
  nextSpeakingEvaluationRetryAt,
  sanitizeSpeakingEvaluation
} from "../speakingEvaluation.js";
import { SpeakingUploadBudget, consumeSpeakingRateLimit, type SpeakingRateLimitDecision } from "../speakingAdmission.js";
import { createSpeakingProviderWorkload, SpeakingWorkloadError, type SpeakingProviderWorkload } from "../speakingWorkload.js";
import { buildSpeakingCsv, speakingCsvEvaluationScores } from "../speakingCsv.js";
import { processSpeakingContextImage, SPEAKING_CONTEXT_IMAGE_LIMITS, SpeakingContextImageProcessingError } from "../speakingContextImages.js";

type AuthedRequest = Request & { user?: TeacherUser };
type SpeakingTurnRequest = Request & {
  speakingTurnRequestStartedAt?: number;
  speakingTurnAccess?: SpeakingSessionAccess & { participant: StoredSpeakingParticipant };
  releaseSpeakingUpload?: () => void;
};

export type SpeakingLatencyDiagnostics = {
  audioBytes: number;
  requestParsingMs: number;
  transcriptionMs: number;
  transcriptionAttempts: number;
  transcriptionRetryUsed: boolean;
  transcriptionRetrySucceeded: boolean;
  transcriptionFailureKind?: string;
  studentPersistenceMs: number;
  promptPreparationMs: number;
  conversationMs: number;
  aiPersistenceMs: number;
  totalMs: number;
};

export type SpeakingRouteState = InMemorySpeakingState & {
  requestWindows: Map<string, { startedAtMs: number; count: number }>;
};

export type SpeakingRouteDependencies = {
  requireTeacher: (req: Request, res: Response, next: NextFunction) => void;
  now: () => string;
  id: () => string;
  environment?: string;
  state?: SpeakingRouteState;
  repository?: SpeakingRepository;
  prisma?: PrismaClient;
  providers?: {
    transcription: TranscriptionProvider;
    conversation: ConversationProvider;
    help: HelpProvider;
    evaluation: EvaluationProvider;
  };
  /** Compatibility injection for route tests. It also enables text test input. */
  transcriber?: TranscriptionProvider;
  conversationProvider?: ConversationProvider;
  evaluationProvider?: EvaluationProvider;
  helpProvider?: HelpProvider;
  allowTextInput?: boolean;
  sessionLifetimeSeconds?: number;
  /** Explicit test override; production diagnostics remain opt-in by environment. */
  latencyDebug?: boolean;
  /** Deterministic retry jitter hook for route tests. */
  random?: () => number;
  workload?: SpeakingProviderWorkload;
};

const createState = (): SpeakingRouteState => ({ ...createInMemorySpeakingState(), requestWindows: new Map() });

type TemplateInput = SpeakingCreateActivityInput & { id: string };

const makeTemplate = (input: TemplateInput, now: string): SpeakingActivity => {
  const mode = input.mode ?? "assessment";
  return {
  id: input.id,
  teacherId: "speaking-template",
  title: input.title,
  scenario: input.scenario,
  aiRole: input.aiRole,
  studentRole: input.studentRole,
  level: input.level,
  difficulty: input.difficulty,
  nativeLanguage: input.nativeLanguage,
  durationSeconds: input.durationSeconds,
  status: "ready",
  identifierMode: input.identifierMode,
  mode,
  supportSettings: input.supportSettings
    ? resolveSpeakingSupportSettings(input.supportSettings)
    : recommendedSpeakingSupportSettings(mode),
  targetExpressions: [...input.targetExpressions],
  rubric: input.rubric.map((criterion) => ({ ...criterion })),
  ...(input.scenarioResources ? { scenarioResources: { ...input.scenarioResources, ...(input.scenarioResources.communicationSkills ? { communicationSkills: [...input.scenarioResources.communicationSkills] } : {}), ...(input.scenarioResources.successConditions ? { successConditions: [...input.scenarioResources.successConditions] } : {}), ...(input.scenarioResources.suggestedSteps ? { suggestedSteps: [...input.scenarioResources.suggestedSteps] } : {}), ...(input.scenarioResources.usefulVocabulary ? { usefulVocabulary: [...input.scenarioResources.usefulVocabulary] } : {}), ...(input.scenarioResources.referenceItems ? { referenceItems: input.scenarioResources.referenceItems.map((item) => ({ ...item })) } : {}) } } : {}),
  ...(input.context ? { context: { ...input.context } } : {}),
  createdAt: now,
  updatedAt: now
  };
};

const publicParticipant = (participant: SpeakingParticipant & Partial<StoredSpeakingParticipant>) => {
  const { anonymousToken: _anonymousToken, tokenHash: _tokenHash, joinRequestId: _joinRequestId, helpPending: _helpPending, ...safeParticipant } = participant;
  return safeParticipant;
};

const publicActivity = (activity: SpeakingActivity) => {
  const { teacherId: _teacherId, ...safeActivity } = activity;
  return safeActivity;
};

const activitySummary = (activity: SpeakingActivity) => ({
  id: activity.id,
  title: activity.title,
  scenario: activity.scenario,
  targetExpressions: activity.targetExpressions,
  nativeLanguage: activity.nativeLanguage,
  mode: activity.mode,
  supportSettings: { ...resolveSpeakingSupportSettings(activity.supportSettings) },
  rubric: activity.rubric,
  ...(activity.scenarioResources ? { scenarioResources: activity.scenarioResources } : {}),
  ...(activity.context ? { context: activity.context } : {})
});

const toResult = (activity: SpeakingActivity, session: SpeakingSession, participant: SpeakingParticipant, turns: SpeakingTurn[], evaluation?: SpeakingEvaluation): SpeakingParticipantResult => ({
  participant,
  activity: activitySummary(activity),
  session,
  turns,
  ...(evaluation ? { evaluation } : {})
});

const safeResult = (result: SpeakingParticipantResult) => ({
  ...result,
  session: { ...sessionPayload(result.session), ...(result.session.readingAssignment ? { readingAssignment: result.session.readingAssignment } : {}) },
  participant: publicParticipant(result.participant)
});

const secureToken = () => randomBytes(32).toString("base64url");
const normalizeIdentifier = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 80) : "";
const formatError = (issues: Array<{ path: PropertyKey[]; message: string }>) => issues.slice(0, 3).map((issue) => `${issue.path.join(".") || "activity"}: ${issue.message}`).join("; ");

const initialGreeting = (activity: SpeakingActivity) => {
  return activity.scenarioResources?.openingLine?.trim() || "Hi! Nice to meet you. Can we talk?";
};

const sessionPayload = ({ structuredPlan: _structuredPlan, readingAssignment: _readingAssignment, ...session }: SpeakingSession) => session;
const summaryEvaluation = (evaluation: SpeakingEvaluation | undefined) => {
  if (!evaluation?.assessmentEvidence?.reading) return evaluation;
  const { assessmentEvidence: _assessmentEvidence, ...summary } = evaluation;
  return summary;
};
const readingAssignmentLabel = (session: SpeakingSession) => {
  if (!session.readingAssignment) return undefined;
  const { text: _text, ...passage } = session.readingAssignment.passage;
  return passage;
};

const speakingDurationLabel = (seconds: number) => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, "0")}`;
const csvFilenamePart = (value: string) => value.toLocaleLowerCase().replace(/[^a-z0-9]+/giu, "-").replace(/^-|-$/gu, "").slice(0, 48) || "speaking";

const speakingCsvRowsForResults = (items: Awaited<ReturnType<SpeakingRepository["listResults"]>>, setNames: string) => items.map((item) => {
  const referenceTime = item.participant.finishedAt ?? item.session.endedAt ?? item.session.createdAt;
  const durationSeconds = item.participant.startedAt
    ? Math.round(participantActiveElapsedMs(item.participant, item.session, referenceTime) / 1_000)
    : 0;
  const scores = speakingCsvEvaluationScores(item.evaluation);
  const usesDoctorGrades = hasHwgDoctorRubric(item.activity.rubric);
  return {
    setNames,
    performanceTest: item.activity.title,
    mode: item.activity.mode,
    localTranscription: item.session.localTranscription,
    supportSettings: { ...resolveSpeakingSupportSettings(item.activity.supportSettings) },
    session: item.session.joinCode,
    date: speakingTeacherDate(item.session.endedAt ?? item.session.createdAt),
    student: item.participant.displayIdentifier ?? "Anonymous student",
    status: item.participant.status,
    duration: speakingDurationLabel(durationSeconds),
    overallScore: speakingOverallScore(item.evaluation),
    ...(usesDoctorGrades ? { doctorGrade: hwgDoctorGrade(item.activity.rubric, scores) ?? null } : {}),
    criteria: item.activity.rubric.filter((criterion) => criterion.enabled).map((criterion) => ({ id: criterion.id, name: criterion.name, score: scores[criterion.id] ?? null })),
    helpCount: item.participant.helpCount
  };
});

export const makeInsufficientEvidenceEvaluation = (activity: SpeakingActivity, participantId: string, createdAt: string): SpeakingEvaluation => {
  const copy = speakingFeedbackCopy(activity.nativeLanguage);
  const scores: Record<string, null> = {};
  const evidence: Record<string, string> = {};
  for (const criterion of activity.rubric.filter((item) => item.enabled)) {
    scores[criterion.id] = null;
    evidence[criterion.id] = copy.insufficientEvidenceReason;
  }
  return {
    participantId,
    language: activity.nativeLanguage,
    assessmentStatus: "insufficient_evidence",
    notScoredReason: copy.insufficientEvidenceReason,
    scores,
    evidence,
    strengths: [copy.insufficientEvidenceStrength],
    improvements: [copy.insufficientEvidenceImprovement],
    usefulEnglish: [],
    overallMessage: copy.insufficientEvidenceMessage,
    createdAt
  };
};

const allowRequest = (state: SpeakingRouteState, key: string, limit: number, nowMs = Date.now()) =>
  consumeSpeakingRateLimit(state.requestWindows, key, limit, 60_000, nowMs).allowed;

const sendRateLimit = (res: Response, decision: SpeakingRateLimitDecision, code: string, error: string) => {
  res.setHeader("Retry-After", String(decision.retryAfterSeconds));
  res.status(429).json({ code, error, retryAfterSeconds: decision.retryAfterSeconds });
};

const makeJoinCode = async (repository: SpeakingRepository) => {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const code = Array.from({ length: 6 }, () => alphabet[randomInt(0, alphabet.length)]).join("");
    if (!(await repository.isJoinCodeTaken(code))) return code;
  }
  throw new Error("Could not allocate a unique speaking session code.");
};

const parseParticipantToken = (req: Request) => req.header("X-Speaking-Token")?.trim();

const parseAudioOrText = (req: Request) => {
  const contentType = (req.header("content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
  const audio = Buffer.isBuffer(req.body) ? req.body : undefined;
  const text = req.body && !audio && typeof req.body === "object" ? (req.body as { text?: unknown }).text : undefined;
  const speechHeader = req.header("X-Speaking-Audio-Activity")?.trim().toLowerCase();
  const durationHeader = req.header("X-Speaking-Audio-Duration-Ms");
  const durationHeaderValue = durationHeader === undefined ? undefined : Number(durationHeader);
  return {
    audio,
    text: typeof text === "string" ? text : undefined,
    mimeType: contentType || "application/octet-stream",
    speechDetected: speechHeader === "true" ? true : speechHeader === "false" ? false : undefined,
    audioDurationMs: durationHeaderValue !== undefined && Number.isFinite(durationHeaderValue) ? durationHeaderValue : undefined
  };
};

const supportedAudioMime = (mimeType: string) => mimeType === "audio/webm" || mimeType === "audio/mp4" || mimeType === "audio/ogg" || mimeType === "audio/wav" || mimeType === "audio/mpeg";

const boundedSpeakingDurationMs = (startedAt: number, finishedAt = performance.now()) =>
  Math.min(120_000, Math.max(0, Math.round(finishedAt - startedAt)));

const speakingLatencyDebugEnabled = (environment: NodeJS.ProcessEnv = process.env) =>
  environment.SPEAKING_LATENCY_DEBUG?.trim().toLowerCase() === "true";

const logSpeakingLatency = (diagnostics: SpeakingLatencyDiagnostics) => {
  // Deliberately log only bounded timings and payload size. Never include
  // transcript text, audio bytes, participant identifiers, or provider keys.
  console.info(`[Speaking latency] ${JSON.stringify(diagnostics)}`);
};

const transientTranscriptionFailureKinds = new Set<ReturnType<typeof speakingProviderFailureDetails>["kind"]>(["timeout", "network", "unavailable", "rate_limit"]);
const isTransientTranscriptionFailure = (failure: ReturnType<typeof speakingProviderFailureDetails>) =>
  transientTranscriptionFailureKinds.has(failure.kind) || (failure.status !== undefined && failure.status >= 500 && failure.status <= 599);
const transcriptionRetryDelayMs = (random: () => number) => 120 + Math.round(Math.min(1, Math.max(0, random())) * 180);
const waitForSpeakingRetry = (delayMs: number) => new Promise<void>((resolve) => setTimeout(resolve, delayMs));

const transcriptionFailureResponse = (failure: ReturnType<typeof speakingProviderFailureDetails>, automaticRetryUsed = false) => {
  if (automaticRetryUsed && isTransientTranscriptionFailure(failure)) return { code: "SPEAKING_TRANSCRIPTION_RETRYABLE", error: "Speech recognition is taking longer than expected. Your recording is saved. You can retry the same answer." };
  if (failure.kind === "timeout") return { code: "SPEAKING_TRANSCRIPTION_TIMEOUT", error: "Speech recognition took too long. Please try again." };
  if (failure.kind === "rate_limit" || failure.kind === "unavailable" || failure.kind === "network") return { code: "SPEAKING_TRANSCRIPTION_BUSY", error: "Speech recognition is temporarily busy. Please try again." };
  if (failure.kind === "bad_request") return { code: "SPEAKING_TRANSCRIPTION_AUDIO_INVALID", error: "That recording could not be read. Please record it again." };
  return { code: "SPEAKING_TRANSCRIPTION_UNAVAILABLE", error: "Speech recognition is temporarily unavailable. Please try again." };
};

const sendProviderRateLimit = (res: Response, failure: ReturnType<typeof speakingProviderFailureDetails>, code: string, error: string) => {
  const retryAfterSeconds = Math.max(1, Math.ceil((failure.retryAfterMs ?? 30_000) / 1_000));
  res.setHeader("Retry-After", String(retryAfterSeconds));
  res.status(429).json({ code, error, retryAfterSeconds });
};

export const participantActiveElapsedMs = (participant: SpeakingParticipant, session: SpeakingSession, referenceTime: string) =>
  speakingActiveElapsedMs(participant, session, referenceTime);

export const participantHasSpeakingTime = (participant: SpeakingParticipant, session: SpeakingSession, activity: SpeakingActivity, referenceTime: string) =>
  !participant.startedAt || participantActiveElapsedMs(participant, session, referenceTime) < activity.durationSeconds * 1_000;

export class SpeakingEvaluationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpeakingEvaluationValidationError";
  }
}

export const validateSpeakingEvaluation = (evaluation: SpeakingEvaluation, activity: SpeakingActivity, participantId: string) => {
  const parsed = SpeakingEvaluationSchema.safeParse(evaluation);
  if (!parsed.success || parsed.data.participantId !== participantId || parsed.data.language !== activity.nativeLanguage) throw new SpeakingEvaluationValidationError("Evaluation provider returned invalid data.");
  const enabledIds = new Set(activity.rubric.filter((criterion) => criterion.enabled).map((criterion) => criterion.id));
  const scoreIds = Object.keys(parsed.data.scores);
  const evidenceIds = Object.keys(parsed.data.evidence);
  if (scoreIds.some((id) => !enabledIds.has(id)) || evidenceIds.some((id) => !enabledIds.has(id)) || scoreIds.some((id) => !evidenceIds.includes(id)) || [...enabledIds].some((id) => !scoreIds.includes(id))) throw new SpeakingEvaluationValidationError("Evaluation provider omitted or added rubric criteria.");
  if (scoreIds.some((id) => /pronunciation|accent|phoneme/i.test(id))) throw new SpeakingEvaluationValidationError("Pronunciation scoring is not supported.");
  const hasNumericScore = Object.values(parsed.data.scores).some((score) => typeof score === "number");
  if ((parsed.data.assessmentStatus === "insufficient_evidence" && hasNumericScore) || (parsed.data.assessmentStatus === "scored" && !hasNumericScore)) {
    throw new SpeakingEvaluationValidationError("Evaluation provider returned an inconsistent assessment status.");
  }
  return parsed.data;
};

const unsupportedPronunciationCriterion = (criterion: { id: string; name: string; description: string }) =>
  /pronunciation|accent|phoneme/i.test(`${criterion.id} ${criterion.name} ${criterion.description}`);

export const registerSpeakingRoutes = (app: Application, deps: SpeakingRouteDependencies) => {
  const state = deps.state ?? createState();
  const repository = deps.repository ?? createSpeakingRepository({ environment: deps.environment, prisma: deps.prisma, state });
  const defaults = deps.providers ?? createSpeakingProviders();
  const transcriber = deps.transcriber ?? defaults.transcription;
  const conversationProvider = deps.conversationProvider ?? defaults.conversation;
  const helpProvider = deps.helpProvider ?? defaults.help;
  const evaluationProvider = deps.evaluationProvider ?? defaults.evaluation;
  const templates = SPEAKING_CORE_LIBRARY.map((input) => makeTemplate(input, deps.now()));
  const allowTextInput = deps.allowTextInput ?? (!deps.providers && !deps.prisma);
  const environmentSessionLifetime = Number.parseInt(process.env.SPEAKING_SESSION_LIFETIME_SECONDS ?? "", 10);
  const configuredSessionLifetime = deps.sessionLifetimeSeconds ?? (Number.isFinite(environmentSessionLifetime) ? environmentSessionLifetime : SPEAKING_LIMITS.sessionLifetimeSeconds);
  const sessionLifetimeSeconds = Math.min(7 * 24 * 60 * 60, Math.max(10 * 60, Math.floor(configuredSessionLifetime)));
  const turnLocks = new Map<string, Promise<void>>();
  const evaluationRuns = new Map<string, Promise<void>>();
  const workload = deps.workload ?? createSpeakingProviderWorkload();
  const configuredMaxParticipants = Number.parseInt(process.env.SPEAKING_MAX_PARTICIPANTS ?? "", 10);
  const maxParticipants = Number.isFinite(configuredMaxParticipants) ? Math.min(200, Math.max(40, configuredMaxParticipants)) : 60;
  const configuredValidJoinLimit = Number.parseInt(process.env.SPEAKING_VALID_JOIN_BURST ?? "", 10);
  const validJoinBurst = Number.isFinite(configuredValidJoinLimit) ? Math.min(200, Math.max(50, configuredValidJoinLimit)) : 60;
  const configuredInvalidJoinLimit = Number.parseInt(process.env.SPEAKING_INVALID_JOIN_LIMIT ?? "", 10);
  const invalidJoinLimit = Number.isFinite(configuredInvalidJoinLimit) ? Math.min(50, Math.max(3, configuredInvalidJoinLimit)) : 10;
  const latencyDebug = deps.latencyDebug ?? speakingLatencyDebugEnabled();
  const localExternalAiAllowed = process.env.SPEAKING_LOCAL_TRANSCRIPTION_ALLOW_EXTERNAL_AI === "true";
  const localProviderAllowed = localExternalAiAllowed || [conversationProvider, helpProvider, evaluationProvider].every((provider) => provider.providerName === "mock");
  const independentOnly = process.env.SPEAKING_PROVIDER_INDEPENDENT_ONLY === "true";
  const structuredEnabled = process.env.SPEAKING_STRUCTURED_ENABLED === "true";
  const adaptiveEnabled = structuredEnabled && process.env.SPEAKING_ADAPTIVE_ENABLED === "true";
  const readingEnabled = process.env.SPEAKING_READ_ALOUD_ENABLED === "true";
  const localSpeechEnabled = !independentOnly && process.env.SPEAKING_LOCAL_TRANSCRIPTION_ENABLED === "true" && localProviderAllowed;
  const canRunSession = (session: SpeakingSession) => session.reading
    ? readingEnabled && !!session.readingAssignment && session.localTranscription === true
    : session.structured
    ? structuredEnabled && !!session.structuredPlan && session.localTranscription === true
    : !independentOnly && (!session.localTranscription || localSpeechEnabled);
  const canEvaluateSession = (session: SpeakingSession) => session.reading
    ? !!session.readingAssignment && session.localTranscription === true
    : session.structured
    ? !!session.structuredPlan && session.localTranscription === true
    : !independentOnly && (!session.localTranscription || localProviderAllowed);
  const localSpeechUnavailable = { code: "SPEAKING_LOCAL_UNAVAILABLE", error: "This local speech pilot is unavailable. Ask your teacher for help." };
  const evaluationTelemetry = {
    attempts: 0,
    successes: 0,
    retriesScheduled: 0,
    terminalFailures: 0,
    failuresByKind: {} as Record<string, number>,
    providerFinishReasons: {} as Record<string, number>,
    responseCategories: {} as Record<string, number>,
    structuredOutputAttempts: 0,
    parseFailures: 0,
    schemaFailures: 0,
    durationsMs: [] as number[],
    queueWaitMs: [] as number[],
    providerDurationsMs: [] as number[],
    promptChars: [] as number[],
    responseChars: [] as number[]
  };
  const transcriptionTelemetry = {
    attempts: 0,
    successes: 0,
    firstAttemptSuccesses: 0,
    firstAttemptFailures: 0,
    retriesScheduled: 0,
    retryRecoveries: 0,
    terminalFailures: 0,
    failuresByKind: {} as Record<string, number>,
    latencyMs: [] as number[],
    providerDurationMs: [] as number[]
  };

  const contextImagePath = (id: string) => `/api/speaking/context-images/${encodeURIComponent(id)}`;
  const contextImageUploadLimit = `${SPEAKING_CONTEXT_IMAGE_LIMITS.maxInputBytes}b`;

  // Context images are normalized before persistence. DELETE is intentionally
  // a soft delete in the repository: historical session snapshots may still
  // contain the opaque URL and must keep rendering it.
  app.post("/api/speaking/context-images", deps.requireTeacher, (req, res, next) => {
    const contentLength = Number(req.header("content-length"));
    if (Number.isFinite(contentLength) && contentLength > SPEAKING_CONTEXT_IMAGE_LIMITS.maxInputBytes) {
      res.status(413).json({ code: "SPEAKING_CONTEXT_IMAGE_TOO_LARGE", error: "That image is too large. Choose an image smaller than 10 MB." });
      return;
    }
    express.raw({
      type: ["image/jpeg", "image/png", "image/webp"],
      limit: contextImageUploadLimit
    })(req, res, async (error) => {
      if (error) {
        if (typeof error === "object" && error !== null && "status" in error && error.status === 413) {
          res.status(413).json({ code: "SPEAKING_CONTEXT_IMAGE_TOO_LARGE", error: "That image is too large. Choose an image smaller than 10 MB." });
          return;
        }
        next(error);
        return;
      }
      const body = Buffer.isBuffer(req.body) ? req.body : undefined;
      if (!body?.byteLength) {
        res.status(400).json({ code: "SPEAKING_CONTEXT_IMAGE_REQUIRED", error: "Choose an image to upload." });
        return;
      }
      try {
        const processed = await processSpeakingContextImage(body, req.header("content-type") ?? "");
        const id = randomBytes(24).toString("base64url");
        const image = await repository.createContextImage({
          id,
          teacherId: (req as AuthedRequest).user?.id ?? "",
          mimeType: processed.mimeType,
          bytes: processed.bytes,
          byteLength: processed.byteLength,
          width: processed.width,
          height: processed.height,
          createdAt: deps.now()
        });
        res.status(201).json({
          image: {
            id: image.id,
            url: contextImagePath(image.id),
            mimeType: image.mimeType,
            byteLength: image.byteLength,
            width: image.width,
            height: image.height
          }
        });
      } catch (imageError) {
        if (imageError instanceof SpeakingContextImageProcessingError) {
          const status = imageError.code === "SPEAKING_CONTEXT_IMAGE_TOO_LARGE" ? 413 : 400;
          res.status(status).json({ code: imageError.code, error: imageError.message });
          return;
        }
        next(imageError);
      }
    });
  });

  app.get("/api/speaking/context-images/:id", async (req, res, next) => {
    try {
      const image = await repository.getContextImage(String(req.params.id));
      if (!image) {
        res.status(404).json({ error: "That context image is no longer available." });
        return;
      }
      res.setHeader("Content-Type", image.mimeType);
      res.setHeader("Content-Length", String(image.byteLength));
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.end(Buffer.from(image.bytes));
    } catch (imageError) {
      next(imageError);
    }
  });

  app.delete("/api/speaking/context-images/:id", deps.requireTeacher, async (req, res, next) => {
    try {
      const removed = await repository.softDeleteContextImage((req as AuthedRequest).user?.id ?? "", String(req.params.id), deps.now());
      if (!removed) {
        res.status(404).json({ error: "That context image is not owned by this teacher." });
        return;
      }
      res.status(204).end();
    } catch (imageError) {
      next(imageError);
    }
  });

  const rememberEvaluationMetric = (values: number[], value: number) => {
    if (Number.isFinite(value)) values.push(Math.min(120_000, Math.max(0, Math.round(value))));
    if (values.length > 1_000) values.splice(0, values.length - 1_000);
  };
  const percentile = (values: number[], percentileValue: number) => {
    if (!values.length) return undefined;
    const sorted = [...values].sort((left, right) => left - right);
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * percentileValue) - 1))];
  };
  const evaluationTelemetrySnapshot = () => ({
    promptVersion: SPEAKING_EVALUATOR_PROMPT_VERSION,
    attempts: evaluationTelemetry.attempts,
    successes: evaluationTelemetry.successes,
    retriesScheduled: evaluationTelemetry.retriesScheduled,
    terminalFailures: evaluationTelemetry.terminalFailures,
    failuresByKind: { ...evaluationTelemetry.failuresByKind },
    providerFinishReasons: { ...evaluationTelemetry.providerFinishReasons },
    responseCategories: { ...evaluationTelemetry.responseCategories },
    structuredOutputAttempts: evaluationTelemetry.structuredOutputAttempts,
    parseFailures: evaluationTelemetry.parseFailures,
    schemaFailures: evaluationTelemetry.schemaFailures,
    latencyMs: { p50: percentile(evaluationTelemetry.durationsMs, 0.5), p95: percentile(evaluationTelemetry.durationsMs, 0.95), p99: percentile(evaluationTelemetry.durationsMs, 0.99) },
    queueWaitMs: { p50: percentile(evaluationTelemetry.queueWaitMs, 0.5), p95: percentile(evaluationTelemetry.queueWaitMs, 0.95), p99: percentile(evaluationTelemetry.queueWaitMs, 0.99) },
    providerDurationMs: { p50: percentile(evaluationTelemetry.providerDurationsMs, 0.5), p95: percentile(evaluationTelemetry.providerDurationsMs, 0.95), p99: percentile(evaluationTelemetry.providerDurationsMs, 0.99) },
    promptChars: { p50: percentile(evaluationTelemetry.promptChars, 0.5), p95: percentile(evaluationTelemetry.promptChars, 0.95), p99: percentile(evaluationTelemetry.promptChars, 0.99) },
    responseChars: { p50: percentile(evaluationTelemetry.responseChars, 0.5), p95: percentile(evaluationTelemetry.responseChars, 0.95), p99: percentile(evaluationTelemetry.responseChars, 0.99) }
  });
  const transcriptionTelemetrySnapshot = () => ({
    provider: transcriber.providerName ?? "custom",
    model: speakingTranscriptionProviderModel(transcriber.providerName),
    practiceModel: speakingTranscriptionProviderModel(transcriber.providerName, process.env, { mode: "practice", mimeType: "audio/webm" }),
    attempts: transcriptionTelemetry.attempts,
    successes: transcriptionTelemetry.successes,
    firstAttemptSuccesses: transcriptionTelemetry.firstAttemptSuccesses,
    firstAttemptFailures: transcriptionTelemetry.firstAttemptFailures,
    firstAttemptSuccessRate: transcriptionTelemetry.firstAttemptSuccesses + transcriptionTelemetry.firstAttemptFailures > 0
      ? transcriptionTelemetry.firstAttemptSuccesses / (transcriptionTelemetry.firstAttemptSuccesses + transcriptionTelemetry.firstAttemptFailures)
      : null,
    retriesScheduled: transcriptionTelemetry.retriesScheduled,
    retryRecoveries: transcriptionTelemetry.retryRecoveries,
    retryRecoveryRate: transcriptionTelemetry.retriesScheduled > 0 ? transcriptionTelemetry.retryRecoveries / transcriptionTelemetry.retriesScheduled : null,
    terminalFailures: transcriptionTelemetry.terminalFailures,
    failuresByKind: { ...transcriptionTelemetry.failuresByKind },
    timeoutRate: transcriptionTelemetry.attempts > 0 ? (transcriptionTelemetry.failuresByKind.timeout ?? 0) / transcriptionTelemetry.attempts : null,
    latencyMs: { p50: percentile(transcriptionTelemetry.latencyMs, 0.5), p95: percentile(transcriptionTelemetry.latencyMs, 0.95), p99: percentile(transcriptionTelemetry.latencyMs, 0.99) },
    providerDurationMs: { p50: percentile(transcriptionTelemetry.providerDurationMs, 0.5), p95: percentile(transcriptionTelemetry.providerDurationMs, 0.95), p99: percentile(transcriptionTelemetry.providerDurationMs, 0.99) }
  });

  // Express's JSON parser skips audio/*, so parse only this endpoint as a
  // bounded binary request. Raw bytes are never written to the repository.
  const turnRoutePath = "/api/speaking/sessions/:sessionId/turn";
  const parseLocalTranscript = express.json({ type: SPEAKING_LOCAL_TRANSCRIPT_CONTENT_TYPE, limit: "8kb", inflate: false });
  const uploadLimit = Math.max(1, Math.min(64, Number.parseInt(process.env.SPEAKING_UPLOAD_CONCURRENCY ?? "60", 10) || 60));
  const uploads = new SpeakingUploadBudget(uploadLimit, SPEAKING_LIMITS.maxAudioBytes);
  const admitSpeakingTurn = async (req: SpeakingTurnRequest, res: Response, next: NextFunction) => {
    req.speakingTurnRequestStartedAt = performance.now();
    // Authenticate and reject an obviously oversized upload before Express's
    // raw parser allocates a Buffer.
    const access = await getParticipantAccess(req);
    if (!access || access.session.id !== String(req.params.sessionId)) {
      res.status(401).json({ code: "SPEAKING_AUTH_REQUIRED", error: "This speaking session is no longer available." });
      return;
    }
    req.speakingTurnAccess = access;
    if (!canRunSession(access.session)) {
      res.status(503).json(localSpeechUnavailable);
      return;
    }
    const localContent = req.is(SPEAKING_LOCAL_TRANSCRIPT_CONTENT_TYPE);
    if (access.session.localTranscription) {
      if (!localContent) {
        res.status(415).json({ error: "This activity only accepts on-device transcripts." });
        return;
      }
      if (access.participant.localSpeechReadiness !== "ready") {
        res.status(409).json({ code: "SPEAKING_LOCAL_PREPARE", error: "Complete the local speech check before speaking." });
        return;
      }
      return parseLocalTranscript(req, res, (error?: { status?: number }) => {
        if (!error) return next();
        if (error.status === 413) res.status(413).json({ error: "The device transcript is too large." });
        else res.status(error.status === 415 ? 415 : 400).json({ error: "Invalid on-device transcript. Try the recording again." });
      });
    }
    if (localContent) {
      res.status(415).json({ error: "This activity does not accept on-device transcripts." });
      return;
    }
    const contentLength = Number(req.header("content-length"));
    if (Number.isFinite(contentLength) && contentLength > SPEAKING_LIMITS.maxAudioBytes) {
      res.status(413).json({ code: "SPEAKING_AUDIO_TOO_LARGE", error: "That recording is too large. Please record a shorter answer." });
      return;
    }
    const busy = () => {
      res.setHeader("Retry-After", "2");
      res.status(429).json({ code: "SPEAKING_UPLOAD_BUSY", retryAfterSeconds: 2, error: "Too many recordings are being processed. Retry this recording in a moment." });
    };
    // Proxies may stream audio without Content-Length. Charging the full
    // recording limit for each such stream would still reject a class of 40.
    const encoded = Boolean(req.header("content-encoding"));
    const streamed = !encoded && !Number.isFinite(contentLength) && req.is(["audio/*", "application/octet-stream"]);
    const slot = uploads.reserve(streamed ? 0 : contentLength, encoded);
    if (!slot) return busy();
    const { release } = slot;
    req.releaseSpeakingUpload = release;
    if (streamed) {
      const chunks: Buffer[] = [];
      let bytes = 0;
      try {
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          bytes += chunk.length;
          if (bytes > SPEAKING_LIMITS.maxAudioBytes || !slot.grow(chunk.length)) {
            release();
            req.resume();
            if (bytes <= SPEAKING_LIMITS.maxAudioBytes) return busy();
            res.status(413).json({ code: "SPEAKING_AUDIO_TOO_LARGE", error: "That recording is too large. Please record a shorter answer." });
            return;
          }
          chunks.push(chunk);
        }
        req.body = Buffer.concat(chunks, bytes);
      } catch (error) {
        release();
        return next(error);
      }
      next();
      return;
    }
    // A disconnected response can still have provider work retaining its body.
    // Release on parse failure, after transcription, or in route cleanup.
    express.raw({ type: ["audio/*", "application/octet-stream"], limit: `${SPEAKING_LIMITS.maxAudioBytes}b` })(req, res, (error) => {
      if (error) release();
      next(error);
    });
  };

  const withTurnLock = async <T>(participantId: string, work: () => Promise<T>) => {
    const previous = turnLocks.get(participantId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    const queued = previous.then(() => current);
    turnLocks.set(participantId, queued);
    await previous;
    try { return await work(); } finally {
      release();
      if (turnLocks.get(participantId) === queued) turnLocks.delete(participantId);
    }
  };

  const requireOwnedActivity = async (req: AuthedRequest, res: Response) => {
    const activity = await repository.getOwnedActivity(String(req.params.activityId ?? req.params.id), req.user?.id ?? "");
    if (!activity) {
      res.status(404).json({ error: "We couldn’t find that speaking activity." });
      return undefined;
    }
    return activity;
  };

  const getParticipantAccess = async (req: Request) => {
    const token = parseParticipantToken(req);
    return token ? repository.getParticipantAccessByTokenHash(hashSpeakingToken(token)) : undefined;
  };

  const expireSessionIfNeeded = async (access: { session: SpeakingSession; activity: SpeakingActivity }) => {
    const now = deps.now();
    let current = await repository.getSessionState(access.session.id) ?? access.session;
    if (!["ended", "expired"].includes(current.status) && Date.parse(current.expiresAt) <= Date.parse(now)) {
      if (current.status === "paused" && current.pausedAt) {
        current = await repository.finalizeSessionPause(current.id, now) ?? current;
      }
      const session = await repository.updateSession(current.id, { status: "expired", endedAt: now, pausedAt: null });
      return session ?? { ...current, status: "expired" as const, endedAt: now, pausedAt: undefined };
    }
    return current;
  };

  const runProvider = <T>(operation: "transcription" | "conversation" | "help" | "evaluation", work: () => Promise<T>) => workload.run(operation, work);
  const providerBusyResponse = (res: Response, error: SpeakingWorkloadError) => {
    res.setHeader("Retry-After", String(error.retryAfterSeconds));
    res.status(429).json({
      code: "SPEAKING_PROVIDER_BUSY",
      error: "Speaking services are busy. Please try again in a moment.",
      retryAfterSeconds: error.retryAfterSeconds
    });
  };
  const reportInteractiveProviderFailure = (res: Response, operation: "conversation" | "help", error: unknown) => {
    const failure = speakingProviderFailureDetails(error);
    console.warn(`[Speaking provider failure] ${JSON.stringify({
      operation, kind: failure.kind, status: failure.status, retryAfterMs: failure.retryAfterMs,
      quotaWindow: failure.quotaWindow, providerCooldown: failure.providerCooldown
    })}`);
    if (failure.kind !== "rate_limit") return false;
    sendProviderRateLimit(res, failure, "SPEAKING_PROVIDER_BUSY", "The AI has reached its request limit. Please wait and try again.");
    return true;
  };

  const evaluationGraceMs = Math.min(1_000, Math.max(0, Number.parseInt(process.env.SPEAKING_EVALUATION_RESPONSE_GRACE_MS ?? "250", 10) || 250));
  const evaluationLeaseMs = Math.min(10 * 60_000, Math.max(
    speakingProviderTimeoutMs("evaluation") + workload.snapshot().maxQueueWaitMs + 30_000,
    Number.parseInt(process.env.SPEAKING_EVALUATION_LEASE_MS ?? "120000", 10) || 120_000
  ));

  const isSchemaRecoveryPending = (job?: SpeakingEvaluationJob) => job?.status === "failed" && job.lastErrorCode === SPEAKING_GEMINI_SCHEMA_RECOVERY_CODE;
  const evaluationStatus = (job?: SpeakingEvaluationJob) => isSchemaRecoveryPending(job) ? "queued" : job?.status ?? "queued";
  const manualEvaluationRetryAt = (job?: SpeakingEvaluationJob) => {
    if (!job || job.status !== "failed" || job.retryable !== true || job.attempt < SPEAKING_EVALUATION_MAX_ATTEMPTS) return undefined;
    const terminalAt = Date.parse(job.finishedAt ?? job.updatedAt);
    return Number.isFinite(terminalAt) ? new Date(terminalAt + SPEAKING_EVALUATION_MANUAL_RETRY_COOLDOWN_MS).toISOString() : undefined;
  };
  const evaluationState = (job?: SpeakingEvaluationJob) => {
    const manualRetryAt = manualEvaluationRetryAt(job);
    const manualRetryable = Boolean(manualRetryAt && Date.parse(manualRetryAt) <= Date.parse(deps.now()));
    return {
      evaluationStatus: evaluationStatus(job),
      evaluationRetryable: Boolean(job?.retryable && job.attempt < SPEAKING_EVALUATION_MAX_ATTEMPTS) || manualRetryable,
      evaluationManualRetryable: manualRetryable,
      ...(manualRetryAt ? { evaluationManualRetryAt: manualRetryAt } : {}),
      ...(job?.nextRetryAt ? { nextRetryAt: job.nextRetryAt } : {})
    };
  };
  const retryableEvaluationKinds = new Set(["overload", "timeout", "rate_limit", "unavailable", "network", "invalid_response"]);

  /**
   * Claim and run one durable evaluation job. The job row is the source of
   * truth; evaluationRuns only prevents duplicate work on this process while
   * the database claim protects a second server instance.
   */
  const runEvaluation = async (participantId: string, claimedJob: SpeakingEvaluationJob) => {
    const evaluationStartedAt = performance.now();
    let queueWaitMs = Number.isFinite(Date.parse(claimedJob.startedAt ?? "")) && Number.isFinite(Date.parse(claimedJob.queuedAt))
      ? Math.max(0, Date.parse(claimedJob.startedAt ?? claimedJob.queuedAt) - Date.parse(claimedJob.queuedAt))
      : 0;
    let providerName: string = evaluationProvider.providerName ?? "custom";
    let model = speakingEvaluationProviderModel(evaluationProvider.providerName);
    let providerDurationMs = 0;
    let failureKind: string | undefined;
    let failureStatus: number | undefined;
    let providerFinishReason: string | undefined;
    let responseCategory: string | undefined;
    let structuredOutput = providerName === "gemini" || providerName === "openai";
    let parseFailure = false;
    let schemaFailure = false;
    let retryScheduledAt: string | undefined;
    let promptChars = 0;
    let responseChars = 0;
    let finalJobState = "unknown";
    let settled = false;
    evaluationTelemetry.attempts += 1;
    try {
      const result = await repository.getResult(participantId);
      if (!result) throw new Error("Speaking participant session not found.");
      const structuredPlan = result.session.structuredPlan;
      const readingAssignment = result.session.readingAssignment;
      if (!canEvaluateSession(result.session)) {
        throw new SpeakingProviderError("Session evaluation is unavailable under this provider configuration.", "bad_request");
      }
      if (structuredPlan || readingAssignment) {
        providerName = "local";
        model = readingAssignment ? SPEAKING_READING_VERSION : structuredPlan?.version === 2 ? adaptiveConversationAlgorithm : "structured-rules-v1";
        structuredOutput = false;
      }
      if (structuredOutput) evaluationTelemetry.structuredOutputAttempts += 1;
      const current = await repository.getParticipant(participantId);
      if (!current) throw new Error("Speaking participant not found.");
      const finishedAt = current.finishedAt ?? deps.now();
      const studentTurns = result.turns.filter((turn) => turn.speaker === "student" && turn.text.trim().length > 0);
      const interactionMetadata = buildSpeakingInteractionMetadata(result.turns);
      const studentAudioDurationMs = studentTurns.reduce((total, turn) => total + (Number.isFinite(turn.audioDurationMs) ? Math.max(0, turn.audioDurationMs ?? 0) : 0), 0);
      const rawEvaluation = readingAssignment ? assessSpeakingReading(readingAssignment, result.activity.nativeLanguage, studentTurns[0], participantId, finishedAt)
        : structuredPlan ? assessStructuredConversation(structuredPlan, result.activity, result.turns, participantId, finishedAt)
        : studentTurns.length === 0
        ? makeInsufficientEvidenceEvaluation(result.activity, participantId, finishedAt)
        : await (async () => {
          const timingMetadata = {
            startedAt: current.startedAt,
            finishedAt,
            durationSeconds: participantActiveElapsedMs(current, result.session, finishedAt) / 1_000,
            reliableAudioTiming: studentTurns.length > 0 && interactionMetadata.reliableAudioTurnCount === studentTurns.length,
            studentAudioDurationMs
          };
          const prompt = buildEvaluationPrompt({ activity: result.activity, turns: result.turns, rubric: result.activity.rubric, setFocus: result.session.speakingSetFocusSnapshot, timingMetadata, helpMetadata: { helpCount: current.helpCount, helpedTurnCount: interactionMetadata.helpedTurnCount }, interactionMetadata });
          promptChars = prompt.length;
          rememberEvaluationMetric(evaluationTelemetry.promptChars, promptChars);
          const workloadQueuedAt = performance.now();
          let providerStarted = false;
          try {
            return await runProvider("evaluation", async () => {
              providerStarted = true;
              queueWaitMs += boundedSpeakingDurationMs(workloadQueuedAt);
              const providerStartedAt = performance.now();
              try {
                return await evaluationProvider.evaluate({
                  activity: result.activity,
                  turns: result.turns,
                  participantId,
                  prompt,
                  timingMetadata,
                  helpMetadata: { helpCount: current.helpCount, helpedTurnCount: interactionMetadata.helpedTurnCount },
                  interactionMetadata
                });
              } finally {
                providerDurationMs = boundedSpeakingDurationMs(providerStartedAt);
                rememberEvaluationMetric(evaluationTelemetry.providerDurationsMs, providerDurationMs);
              }
            });
          } catch (error) {
            if (!providerStarted) queueWaitMs += boundedSpeakingDurationMs(workloadQueuedAt);
            throw error;
          }
        })();
      if (!rawEvaluation || typeof rawEvaluation !== "object" || Array.isArray(rawEvaluation)) {
        throw new SpeakingProviderError("Evaluation provider returned an empty structured response.", "invalid_response");
      }
      try {
        responseChars = JSON.stringify(rawEvaluation)?.length ?? 0;
        rememberEvaluationMetric(evaluationTelemetry.responseChars, responseChars);
      } catch {
        responseChars = 0;
      }
      const evaluation = readingAssignment ? rawEvaluation : {
        ...validateSpeakingEvaluation(
        structuredPlan ? rawEvaluation : sanitizeSpeakingEvaluation(validateSpeakingEvaluation(rawEvaluation, result.activity, participantId), result.activity, result.turns, interactionMetadata),
        result.activity,
        participantId
        ),
        ...(structuredPlan && rawEvaluation.assessmentEvidence ? { assessmentEvidence: rawEvaluation.assessmentEvidence } : {})
      };
      settled = await repository.settleEvaluationJob(participantId, claimedJob.attempt, deps.now(), { evaluation });
      if (settled) evaluationTelemetry.successes += 1;
    } catch (error) {
      const failure = error instanceof SpeakingWorkloadError
        ? { kind: "overload" as const }
        : error instanceof SpeakingEvaluationValidationError
          ? { kind: "invalid_response" as const }
          : speakingProviderFailureDetails(error);
      failureKind = failure.kind;
      failureStatus = "status" in failure ? failure.status : undefined;
      providerFinishReason = "providerFinishReason" in failure ? failure.providerFinishReason : undefined;
      responseCategory = "responseCategory" in failure ? failure.responseCategory : undefined;
      if ("structuredOutput" in failure && failure.structuredOutput !== undefined) {
        // A provider can make the exact response contract explicit for this
        // attempt. Do not log or retain any response text.
        structuredOutput = failure.structuredOutput;
      }
      if (error instanceof SpeakingEvaluationValidationError && !responseCategory) responseCategory = "schema_validation";
      if (providerFinishReason) evaluationTelemetry.providerFinishReasons[providerFinishReason] = (evaluationTelemetry.providerFinishReasons[providerFinishReason] ?? 0) + 1;
      if (responseCategory) evaluationTelemetry.responseCategories[responseCategory] = (evaluationTelemetry.responseCategories[responseCategory] ?? 0) + 1;
      evaluationTelemetry.failuresByKind[failure.kind] = (evaluationTelemetry.failuresByKind[failure.kind] ?? 0) + 1;
      if (error instanceof SpeakingEvaluationValidationError) {
        schemaFailure = true;
        evaluationTelemetry.schemaFailures += 1;
      } else if (error instanceof SpeakingProviderError && failure.kind === "invalid_response") {
        if (responseCategory === "schema_validation") {
          schemaFailure = true;
          evaluationTelemetry.schemaFailures += 1;
        } else {
          parseFailure = true;
          evaluationTelemetry.parseFailures += 1;
        }
      }
      const retryable = retryableEvaluationKinds.has(failure.kind);
      const providerRetryAfterMs = "retryAfterMs" in failure ? failure.retryAfterMs : undefined;
      retryScheduledAt = retryable ? nextSpeakingEvaluationRetryAt(deps.now(), claimedJob.attempt, deps.random ?? Math.random, providerRetryAfterMs) : undefined;
      if (retryScheduledAt) evaluationTelemetry.retriesScheduled += 1;
      else evaluationTelemetry.terminalFailures += 1;
      settled = await repository.settleEvaluationJob(participantId, claimedJob.attempt, deps.now(), {
        errorCode: failure.kind,
        retryable,
        nextRetryAt: retryScheduledAt ?? null
      });
    } finally {
      rememberEvaluationMetric(evaluationTelemetry.queueWaitMs, queueWaitMs);
      const finalJob = await repository.getEvaluationJob(participantId);
      finalJobState = finalJob?.status ?? (settled ? "completed" : "unknown");
      rememberEvaluationMetric(evaluationTelemetry.durationsMs, boundedSpeakingDurationMs(evaluationStartedAt));
      console.info(`[Speaking evaluation] ${JSON.stringify({
        jobId: claimedJob.id,
        participantId,
        correlationId: `speaking-evaluation:${claimedJob.id}:${claimedJob.attempt}`,
        provider: providerName,
        model,
        attempt: claimedJob.attempt,
        queueWaitMs,
        providerDurationMs,
        totalEvaluationMs: boundedSpeakingDurationMs(evaluationStartedAt),
        promptChars,
        responseChars,
        ...(failureKind ? { failureKind } : {}),
        ...(failureStatus === undefined ? {} : { status: failureStatus }),
        ...(providerFinishReason ? { providerFinishReason } : {}),
        structuredOutput,
        ...(responseCategory ? { responseCategory } : {}),
        timeout: failureKind === "timeout",
        rateLimited: failureKind === "rate_limit",
        provider5xx: failureStatus !== undefined && failureStatus >= 500,
        parseFailure,
        schemaFailure,
        ...(schemaFailure ? { responseValidationFailure: "evaluation_schema" } : {}),
        retryable: retryScheduledAt !== undefined,
        ...(retryScheduledAt ? { retryScheduledAt } : {}),
        finalJobState,
        promptVersion: providerName === "local" ? model : SPEAKING_EVALUATOR_PROMPT_VERSION
      })}`);
    }
  };

  type EvaluationScheduleOptions = boolean | { retryFailed?: boolean; manual?: boolean };
  const scheduleEvaluation = async (access: { session: SpeakingSession; activity: SpeakingActivity; participant: SpeakingParticipant }, options: EvaluationScheduleOptions = false) => {
    if (!canEvaluateSession(access.session)) return repository.getEvaluationJob(access.participant.id);
    const retryFailed = typeof options === "boolean" ? options : options.retryFailed === true;
    const manual = typeof options === "boolean" ? false : options.manual === true;
    const now = deps.now();
    const current = await repository.getParticipant(access.participant.id) ?? access.participant;
    const existing = await repository.getEvaluationJob(current.id);
    const manualRetryAt = manualEvaluationRetryAt(existing);
    const manualRetryReady = manual && Boolean(manualRetryAt && Date.parse(manualRetryAt) <= Date.parse(now));
    const shouldRetryFailed = (retryFailed && existing?.status === "failed" && existing.retryable === true && existing.attempt < SPEAKING_EVALUATION_MAX_ATTEMPTS) || manualRetryReady;
    const schemaRecoveryPending = isSchemaRecoveryPending(existing);
    const shouldQueue = !existing || shouldRetryFailed || schemaRecoveryPending || (existing.status === "completed" && !(await repository.getResult(current.id))?.evaluation);
    const job = shouldQueue
      ? await repository.upsertEvaluationJob(current.id, { id: existing?.id ?? deps.id(), queuedAt: now, updatedAt: now, status: "queued", attempt: manualRetryReady || schemaRecoveryPending ? 0 : existing?.attempt ?? 0 })
      : existing;
    if (job.status === "completed") return job;
    if (job.status === "failed") return job;
    if (evaluationRuns.has(current.id)) return job;
    const claimed = await repository.claimEvaluationJob(current.id, now, new Date(Date.parse(now) + evaluationLeaseMs).toISOString());
    if (claimed && !evaluationRuns.has(current.id)) {
      const run = runEvaluation(current.id, claimed)
        .catch(() => undefined)
        .finally(() => {
          if (evaluationRuns.get(current.id) === run) evaluationRuns.delete(current.id);
        });
      evaluationRuns.set(current.id, run);
    }
    return await repository.getEvaluationJob(current.id) ?? job;
  };

  const waitForEvaluationGrace = async (participantId: string) => {
    const run = evaluationRuns.get(participantId);
    if (run && evaluationGraceMs > 0) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([run, new Promise<void>((resolve) => { timer = setTimeout(resolve, evaluationGraceMs); })]);
      } finally {
        clearTimeout(timer);
      }
    }
    return repository.getResult(participantId);
  };

  // Resume durable jobs even if the student never reopens their browser.
  let recovering = false;
  const recoverEvaluations = async () => {
    if (recovering) return;
    recovering = true;
    try {
      for (const participantId of await repository.recoverableEvaluationParticipants(deps.now(), independentOnly)) {
        if (evaluationRuns.has(participantId)) continue;
        const result = await repository.getResult(participantId);
        if (result) await scheduleEvaluation(result);
      }
    } catch {
      console.warn("[Speaking recovery] Durable job scan failed; will retry.");
    } finally { recovering = false; }
  };
  const recoveryTimer = setInterval(() => { void recoverEvaluations(); }, 5_000);
  recoveryTimer.unref();
  void recoverEvaluations();
  app.once("speaking:shutdown", () => clearInterval(recoveryTimer));

  app.get("/api/speaking/templates", (_req, res) => {
    res.json({ items: templates.map(publicActivity), standardEnabled: !independentOnly });
  });

  app.get("/api/speaking/diagnostics/workload", deps.requireTeacher, (_req, res) => {
    // Capacity telemetry contains no student text, audio, tokens, or
    // identifiers. Keep it behind the existing teacher gate so a classroom
    // load run can inspect aggregate pressure without exposing the workload
    // controller publicly.
    res.json({ metrics: { ...workload.snapshot(), uploads: uploads.snapshot() } });
  });

  app.get("/api/speaking/diagnostics/evaluations", deps.requireTeacher, (_req, res) => {
    // Aggregate-only evaluator telemetry. No transcript, audio, student name,
    // prompt body, or provider response is returned.
    res.json({ metrics: evaluationTelemetrySnapshot(), transcription: transcriptionTelemetrySnapshot() });
  });

  app.get("/api/speaking/activities", deps.requireTeacher, async (req: AuthedRequest, res) => {
    res.json({ items: (await repository.listActivities(req.user!.id)).map(publicActivity) });
  });

  app.get("/api/speaking/library", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const items = await repository.listActivityLibrary(req.user!.id);
    res.json({ items: items.map((item) => ({ ...item, activity: publicActivity(item.activity), setMemberships: item.setMemberships })) });
  });

  app.get("/api/speaking/reports", deps.requireTeacher, async (req: AuthedRequest, res) => {
    res.json({ items: await repository.listReportSummaries(req.user!.id) });
  });

  app.get("/api/speaking/sets", deps.requireTeacher, async (req: AuthedRequest, res) => {
    res.json({ items: await repository.listSets(req.user!.id) });
  });

  app.post("/api/speaking/sets", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const description = typeof req.body?.description === "string" ? req.body.description.trim() : "";
    const focus = req.body?.focus === undefined ? "" : typeof req.body.focus === "string" ? req.body.focus.trim() : undefined;
    if (!name || name.length > 120 || description.length > 500 || focus === undefined || focus.length > 500) {
      res.status(400).json({ error: "Enter a Set name up to 120 characters and keep its description and focus within 500 characters." });
      return;
    }
    const set = await repository.createSet(req.user!.id, { name, description, focus }, deps.id(), deps.now());
    res.status(201).json({ set });
  });

  app.get("/api/speaking/sets/:setId", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const set = await repository.getSet(req.user!.id, String(req.params.setId));
    if (!set) {
      res.status(404).json({ error: "We couldn’t find that Set." });
      return;
    }
    res.json({ set: { ...set, activities: set.activities.map((item) => ({ ...item, activity: publicActivity(item.activity) })) } });
  });

  app.patch("/api/speaking/sets/:setId", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const name = req.body?.name === undefined ? undefined : typeof req.body.name === "string" ? req.body.name.trim() : "";
    const description = req.body?.description === undefined ? undefined : typeof req.body.description === "string" ? req.body.description.trim() : "";
    const focus = req.body?.focus === undefined ? undefined : typeof req.body.focus === "string" ? req.body.focus.trim() : null;
    if ((name !== undefined && (!name || name.length > 120)) || (description !== undefined && description.length > 500) || focus === null || (focus !== undefined && focus.length > 500)) {
      res.status(400).json({ error: "Check the Set name, description, and focus." });
      return;
    }
    const set = await repository.updateSet(req.user!.id, String(req.params.setId), { ...(name === undefined ? {} : { name }), ...(description === undefined ? {} : { description }), ...(focus === undefined ? {} : { focus }) }, deps.now());
    if (!set) {
      res.status(404).json({ error: "We couldn’t find that Set." });
      return;
    }
    res.json({ set });
  });

  app.delete("/api/speaking/sets/:setId", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const deleted = await repository.deleteSet(req.user!.id, String(req.params.setId));
    if (!deleted) {
      res.status(404).json({ error: "We couldn’t find that Set." });
      return;
    }
    res.json({ deleted: true });
  });

  app.post("/api/speaking/sets/:setId/activities/:activityId", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const set = await repository.addSetActivity(req.user!.id, String(req.params.setId), String(req.params.activityId));
    if (!set) {
      res.status(404).json({ error: "We couldn’t add that Speaking Task to the Set." });
      return;
    }
    res.json({ set: { ...set, activities: set.activities.map((item) => ({ ...item, activity: publicActivity(item.activity) })) } });
  });

  app.delete("/api/speaking/sets/:setId/activities/:activityId", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const set = await repository.removeSetActivity(req.user!.id, String(req.params.setId), String(req.params.activityId));
    if (!set) {
      res.status(404).json({ error: "We couldn’t find that Set." });
      return;
    }
    res.json({ set: { ...set, activities: set.activities.map((item) => ({ ...item, activity: publicActivity(item.activity) })) } });
  });

  app.patch("/api/speaking/sets/:setId/order", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const activityIds = Array.isArray(req.body?.activityIds) ? req.body.activityIds.filter((value: unknown): value is string => typeof value === "string") : [];
    const set = await repository.reorderSetActivities(req.user!.id, String(req.params.setId), activityIds);
    if (!set) {
      res.status(400).json({ error: "The Set order could not be saved." });
      return;
    }
    res.json({ set: { ...set, activities: set.activities.map((item) => ({ ...item, activity: publicActivity(item.activity) })) } });
  });

  app.post("/api/speaking/activities", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const parsed = SpeakingCreateActivityInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: `Check the activity details. ${formatError(parsed.error.issues)}` });
      return;
    }
    if (parsed.data.rubric.some(unsupportedPronunciationCriterion)) {
      res.status(400).json({ error: "Pronunciation, accent, and phoneme scoring are not supported by speaking tasks." });
      return;
    }
    const activity = await repository.createActivity(req.user!.id, parsed.data, deps.id(), deps.now());
    res.status(201).json({ activity: publicActivity(activity) });
  });

  app.patch("/api/speaking/activities/:activityId", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const parsed = SpeakingCreateActivityInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: `Check the activity details. ${formatError(parsed.error.issues)}` });
      return;
    }
    if (parsed.data.rubric.some(unsupportedPronunciationCriterion)) {
      res.status(400).json({ error: "Pronunciation, accent, and phoneme scoring are not supported by speaking tasks." });
      return;
    }
    const activity = await repository.updateActivity(req.user!.id, String(req.params.activityId), parsed.data, deps.now());
    if (!activity) {
      res.status(404).json({ error: "We couldn’t find that speaking activity." });
      return;
    }
    res.json({ activity: publicActivity(activity) });
  });

  app.post("/api/speaking/activities/:activityId/duplicate", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const source = await requireOwnedActivity(req, res);
    if (!source) return;
    const title = typeof req.body?.title === "string" && req.body.title.trim() ? req.body.title.trim() : `${source.title} copy`;
    const input: SpeakingCreateActivityInput = {
      title,
      scenario: source.scenario,
      aiRole: source.aiRole,
      studentRole: source.studentRole,
      level: source.level,
      difficulty: source.difficulty,
      nativeLanguage: source.nativeLanguage,
      durationSeconds: source.durationSeconds,
      identifierMode: source.identifierMode,
      mode: source.mode,
      supportSettings: { ...resolveSpeakingSupportSettings(source.supportSettings) },
      targetExpressions: [...source.targetExpressions],
      rubric: source.rubric.map((criterion) => ({ ...criterion })),
      ...(source.scenarioResources ? { scenarioResources: source.scenarioResources } : {}),
      ...(source.context ? { context: source.context } : {})
    };
    const activity = await repository.createActivity(req.user!.id, input, deps.id(), deps.now());
    res.status(201).json({ activity: publicActivity(activity) });
  });

  app.delete("/api/speaking/activities/:activityId", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const deleted = await repository.archiveActivity(req.user!.id, String(req.params.activityId));
    if (!deleted) {
      res.status(404).json({ error: "We couldn’t find that Speaking Task." });
      return;
    }
    res.json({ deleted: true, historicalSessionsRemain: true });
  });

  app.get("/api/speaking/activities/:activityId", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const activity = await requireOwnedActivity(req, res);
    if (activity) res.json({ activity: publicActivity(activity), localSpeechEnabled, structuredEnabled, adaptiveEnabled, readingEnabled, independentOnly });
  });

  app.get("/api/speaking/read-aloud", (_req, res) => res.json({ enabled: readingEnabled }));

  app.get("/api/speaking/read-aloud/passages", deps.requireTeacher, async (req: AuthedRequest, res) => {
    if (!readingEnabled) return res.status(404).json(localSpeechUnavailable);
    res.setHeader("Cache-Control", "no-store");
    return res.json({ passages: await repository.listPassages(req.user!.id) });
  });

  app.post("/api/speaking/read-aloud/passages", deps.requireTeacher, async (req: AuthedRequest, res) => {
    if (!readingEnabled) return res.status(404).json(localSpeechUnavailable);
    const parsed = SpeakingPassageImportSchema.safeParse(req.body?.catalog);
    if (!parsed.success || req.body?.authorized !== true) {
      return res.status(400).json({ error: "Check the passage catalog and confirm permission to share it with your class." });
    }
    await repository.importPassages(req.user!.id, parsed.data.passages, deps.id);
    res.setHeader("Cache-Control", "no-store");
    return res.status(201).json({ passages: await repository.listPassages(req.user!.id) });
  });

  app.post("/api/speaking/activities/:activityId/structured-preview", deps.requireTeacher, async (req: AuthedRequest, res) => {
    if (!adaptiveEnabled) return res.status(404).json(localSpeechUnavailable);
    const activity = await requireOwnedActivity(req, res);
    if (!activity) return;
    const parsed = SpeakingStructuredPlanSchema.safeParse({ ...req.body?.plan, version: 2 });
    if (!parsed.success || !Array.isArray(req.body?.responses) || req.body.responses.length > 11 ||
      !req.body.responses.every((text: unknown) => typeof text === "string" && text.length <= SPEAKING_LIMITS.turnText)) {
      return res.status(400).json({ error: "Check the questions, objectives and sample responses." });
    }
    const turns = req.body.responses.map((text: string, index: number): SpeakingTurn => ({
      id: String(index + 1), participantId: "preview", text, speaker: "student", createdAt: deps.now()
    }));
    const progress = adaptiveProgress(parsed.data, turns);
    const evidence = [...progress.evidence].map(([index, responseNumbers]) => ({
      objective: parsed.data.steps[index]!.objective, responseNumbers: responseNumbers.map(Number)
    }));
    return res.json({
      reply: progress.reply, complete: progress.complete, completedObjectives: evidence.map(({ objective }) => objective),
      decision: progress.decision, uncertainResponseNumbers: progress.uncertainTurnIds.map(Number), evidence
    });
  });

  app.get("/api/speaking/activities/:activityId/sessions", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const activity = await requireOwnedActivity(req, res);
    if (!activity) return;
    const sessions = await repository.listSessions(activity.id, req.user!.id);
    const currentSessions = await Promise.all(sessions.map(async (session) => expireSessionIfNeeded({ activity, session })));
    res.json({ activity: publicActivity(activity), sessions: currentSessions.map(sessionPayload) });
  });

  // Legacy activity controls are retained as authoring status operations. A
  // classroom session is launched explicitly through the endpoint below.
  app.post("/api/speaking/activities/:activityId/activate", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const activity = await requireOwnedActivity(req, res);
    if (activity) res.json({ activity: publicActivity(activity) });
  });
  app.post("/api/speaking/activities/:activityId/end", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const activity = await requireOwnedActivity(req, res);
    if (activity) res.json({ activity: publicActivity(activity) });
  });

  app.post("/api/speaking/activities/:activityId/sessions", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const activity = await requireOwnedActivity(req, res);
    if (!activity) return;
    if (activity.status === "archived") {
      res.status(409).json({ error: "Archived Speaking Tasks cannot be launched." });
      return;
    }
    const setId: unknown = req.body?.setId;
    const localTranscription: unknown = req.body?.localTranscription;
    const structured: unknown = req.body?.structured;
    const readingPassageId: unknown = req.body?.readingPassageId;
    let readingAssignment: SpeakingReadingAssignment | undefined;
    if (readingPassageId !== undefined) {
      if (!readingEnabled) return res.status(503).json(localSpeechUnavailable);
      if (typeof readingPassageId !== "string" || readingPassageId.length > 120 || structured === true || localTranscription === true) {
        return res.status(400).json({ error: "Choose a single reading passage and select Read Aloud mode." });
      }
      const rubric = SpeakingReadingRubricSchema.safeParse(req.body.readingRubric ?? defaultSpeakingReadingRubric);
      if (!rubric.success) return res.status(400).json({ error: "Reading rubric weights must add to 100." });
      const passage = await repository.getPassage(req.user!.id, readingPassageId);
      if (!passage) return res.status(404).json({ error: "We couldn’t find that reading passage." });
      readingAssignment = { passage, rubric: rubric.data };
    }
    if ((structured !== undefined && typeof structured !== "boolean") || (req.body?.structuredPlan !== undefined && structured !== true)) {
      res.status(400).json({ error: "Select a valid conversation mode." });
      return;
    }
    const parsedPlan = req.body?.structuredPlan === undefined ? undefined : SpeakingStructuredPlanSchema.safeParse(req.body.structuredPlan);
    if (parsedPlan && !parsedPlan.success) {
      res.status(400).json({ error: "Check the structured questions and objectives." });
      return;
    }
    if (parsedPlan?.success && parsedPlan.data.version === 2 && !adaptiveEnabled) {
      return res.status(503).json(localSpeechUnavailable);
    }
    const structuredPlan = structured === true ? parsedPlan?.data ?? defaultStructuredPlan(activity) : undefined;
    if (localTranscription !== undefined && typeof localTranscription !== "boolean") {
      res.status(400).json({ error: "Select a valid transcription mode." });
      return;
    }
    if (!readingAssignment && (structuredPlan ? !structuredEnabled : independentOnly || (localTranscription && !localSpeechEnabled))) {
      res.status(503).json(localSpeechUnavailable);
      return;
    }
    if (setId !== undefined && (typeof setId !== "string" || !setId.trim())) {
      res.status(400).json({ error: "Enter a valid Set ID." });
      return;
    }
    const set = typeof setId === "string" ? await repository.getSet(req.user!.id, setId) : undefined;
    if (setId !== undefined && (!set || !set.activities.some((item) => item.activity.id === activity.id))) {
      res.status(404).json({ error: "This Speaking Task is not in that Set." });
      return;
    }
    const createdAt = deps.now();
    const expiresAt = new Date(Date.parse(createdAt) + sessionLifetimeSeconds * 1_000).toISOString();
    let session: SpeakingSession | undefined;
    for (let attempt = 0; attempt < 3 && !session; attempt += 1) {
      try {
        const sessionActivity = readingAssignment ? {
          ...activity, rubric: readingActivityRubric(readingAssignment, activity.nativeLanguage),
          supportSettings: { ...resolveSpeakingSupportSettings(activity.supportSettings), allowHelp: false }
        } : activity;
        session = await repository.createSession({ id: deps.id(), activity: sessionActivity, joinCode: await makeJoinCode(repository), createdAt, expiresAt, localTranscription: !!readingAssignment || !!structuredPlan || localTranscription === true, structuredPlan, readingAssignment, ...(set ? { speakingSetId: set.id, speakingSetNameSnapshot: set.name, speakingSetFocusSnapshot: set.focus } : {}) });
      } catch (error) {
        if (attempt === 2) throw error;
      }
    }
    res.status(201).json({ activity: publicActivity(activity), session: sessionPayload(session!) });
  });

  app.post("/api/speaking/join", async (req, res) => {
    const parsed = SpeakingJoinInputSchema.safeParse(req.body);
    if (!parsed.success) {
      const decision = consumeSpeakingRateLimit(state.requestWindows, `join-invalid:${req.ip}`, invalidJoinLimit, 60_000);
      if (!decision.allowed) {
        sendRateLimit(res, decision, "SPEAKING_JOIN_RATE_LIMITED", "Too many invalid join attempts. Please wait before trying again.");
        return;
      }
      res.status(400).json({ error: "Enter the six-character session code." });
      return;
    }
    const recoverJoin = async () => {
      if (!parsed.data.joinToken || !parsed.data.requestId) return false;
      const saved = await repository.getParticipantAccessByTokenHash(hashSpeakingToken(parsed.data.joinToken));
      if (!saved || saved.session.joinCode !== parsed.data.code) return false;
      const requested = await repository.findParticipantByJoinRequest(saved.session.id, parsed.data.requestId);
      if (requested?.id !== saved.participant.id) return false;
      if (!canRunSession(saved.session)) res.status(503).json(localSpeechUnavailable);
      else res.status(201).json({ activity: publicActivity(saved.activity), participant: publicParticipant(saved.participant), session: sessionPayload(saved.session), token: parsed.data.joinToken });
      return true;
    };
    if (await recoverJoin()) return;
    const access = await repository.findJoinableSession(parsed.data.code, deps.now());
    if (!access) {
      const decision = consumeSpeakingRateLimit(state.requestWindows, `join-invalid:${req.ip}`, invalidJoinLimit, 60_000);
      if (!decision.allowed) {
        sendRateLimit(res, decision, "SPEAKING_JOIN_RATE_LIMITED", "Too many invalid join attempts. Please wait before trying again.");
        return;
      }
      res.status(404).json({ error: "We couldn’t find an open classroom session. Check the code and try again." });
      return;
    }
    if (!canRunSession(access.session)) {
      res.status(503).json(localSpeechUnavailable);
      return;
    }
    const validDecision = consumeSpeakingRateLimit(state.requestWindows, `join-valid:${req.ip}:${access.session.id}`, validJoinBurst, 60_000);
    if (!validDecision.allowed) {
      sendRateLimit(res, validDecision, "SPEAKING_JOIN_RATE_LIMITED", "This classroom is receiving many joins. Please wait a moment and try again.");
      return;
    }
    const requestId = parsed.data.requestId ?? req.header("X-Speaking-Join-Id")?.trim();
    if (requestId) {
      const existingParticipant = await repository.findParticipantByJoinRequest(access.session.id, requestId);
      if (existingParticipant) {
        if (await recoverJoin()) return;
        res.status(409).json({ code: "SPEAKING_JOIN_ALREADY_COMPLETED", error: "This join request was already completed. Refresh this page or use the saved session.", participantId: existingParticipant.id });
        return;
      }
    }
    const participantCount = await repository.countParticipants(access.session.id);
    if (participantCount >= maxParticipants) {
      res.status(409).json({ code: "SPEAKING_CLASSROOM_FULL", error: "This classroom is full. Please ask your teacher for help." });
      return;
    }
    const identifier = normalizeIdentifier(parsed.data.identifier);
    if (access.activity.identifierMode !== "anonymous" && identifier.length < (access.activity.identifierMode === "student_number" ? 1 : 2)) {
      res.status(400).json({ error: access.activity.identifierMode === "student_number" ? "Enter your student number." : "Enter a nickname." });
      return;
    }
    const token = parsed.data.joinToken ?? secureToken();
    let participant: SpeakingParticipant;
    try {
      participant = await repository.createParticipant({ id: deps.id(), activity: access.activity, session: access.session, maxParticipants, ...(access.activity.identifierMode === "anonymous" ? {} : { displayIdentifier: identifier }), tokenHash: hashSpeakingToken(token), ...(requestId ? { joinRequestId: requestId } : {}) });
    } catch (error) {
      if (await recoverJoin()) return;
      if (error instanceof SpeakingParticipantAdmissionError) {
        res.status(409).json({ code: error.code === "full" ? "SPEAKING_CLASSROOM_FULL" : "SPEAKING_JOIN_ALREADY_COMPLETED", error: error.code === "full" ? "This classroom is full. Please ask your teacher for help." : "This join request already completed. Resume your saved session." });
        return;
      }
      throw error;
    }
    const greeting: SpeakingTurn = { id: deps.id(), participantId: participant.id, speaker: "ai", text: access.session.reading ? "Read the assigned passage aloud." : (access.session.structuredPlan?.steps[0]?.question ?? initialGreeting(access.activity)), createdAt: deps.now() };
    await repository.appendTurn({ ...greeting, sessionId: access.session.id });
    const latestSession = await repository.getSessionState(access.session.id);
    res.status(201).json({ activity: publicActivity(access.activity), participant: publicParticipant(participant), session: sessionPayload(latestSession ?? access.session), token });
  });

  app.post("/api/speaking/sessions/:sessionId/local-readiness", async (req, res) => {
    const access = await getParticipantAccess(req);
    if (!access || access.session.id !== String(req.params.sessionId)) {
      res.status(401).json({ error: "This speaking session is no longer available." });
      return;
    }
    if (!access.session.localTranscription || !canRunSession(access.session)) {
      res.status(409).json(localSpeechUnavailable);
      return;
    }
    const status = SpeakingLocalSpeechReadinessSchema.safeParse(req.body?.status);
    if (!status.success) {
      res.status(400).json({ error: "Invalid device readiness status." });
      return;
    }
    if (!allowRequest(state, `local-readiness:${access.participant.tokenHash}`, 20)) {
      res.status(429).json({ error: "Please wait before checking readiness again." });
      return;
    }
    const session = await expireSessionIfNeeded(access);
    if (["ended", "expired"].includes(session.status)) {
      res.status(410).json({ error: "This activity has ended. Please ask your teacher for a new code." });
      return;
    }
    if (access.participant.localSpeechReadiness !== status.data) {
      await repository.updateParticipant(access.participant.id, { localSpeechReadiness: status.data });
    }
    res.json({ status: status.data });
  });

  app.post("/api/speaking/sessions/:sessionId/start", async (req, res) => {
    const access = await getParticipantAccess(req);
    if (!access || access.session.id !== String(req.params.sessionId)) {
      res.status(401).json({ error: "This speaking session is no longer available." });
      return;
    }
    const session = await expireSessionIfNeeded(access);
    if (["expired", "ended"].includes(session.status)) {
      res.status(410).json({ error: "This activity has ended. Please ask your teacher for a new code." });
      return;
    }
    if (!canRunSession(session) || (session.localTranscription && access.participant.localSpeechReadiness !== "ready")) {
      res.status(409).json(canRunSession(session) ? { code: "SPEAKING_LOCAL_PREPARE", error: "Complete the local speech check before speaking." } : localSpeechUnavailable);
      return;
    }
    // Reaching this endpoint means the browser completed the preflight check.
    // Persist readiness even while the student waits for the teacher.
    const readyAt = deps.now();
    await repository.markParticipantReady(access.participant.id, readyAt);
    if (session.status === "ready") {
      res.status(409).json({ error: "Waiting for your teacher to start the activity." });
      return;
    }
    if (session.status === "paused") {
      res.status(409).json({ error: "Your teacher paused the activity." });
      return;
    }
    const participant = await repository.startParticipant(access.participant.id, access.participant.startedAt ?? deps.now());
    res.json({ participant: participant ? publicParticipant(participant) : publicParticipant(access.participant), session: sessionPayload(session) });
  });

  const teacherSessionAction = (action: "start" | "pause" | "resume" | "end") => async (req: AuthedRequest, res: Response) => {
    const sessionAccess = await repository.getSession(String(req.params.sessionId));
    if (!sessionAccess || sessionAccess.activity.teacherId !== req.user?.id) {
      res.status(404).json({ error: "We couldn’t find that speaking session." });
      return;
    }
    if ((action === "start" || action === "resume") && !canRunSession(sessionAccess.session)) {
      res.status(503).json(localSpeechUnavailable);
      return;
    }
    let current = await expireSessionIfNeeded(sessionAccess);
    if (current.status === "expired" && action !== "end") {
      res.status(410).json({ error: "This speaking session has expired." });
      return;
    }
    const now = deps.now();
    if ((action === "resume" || action === "end") && current.status === "paused" && current.pausedAt) {
      current = await repository.finalizeSessionPause(current.id, now) ?? current;
    }
    const transitions: Record<typeof action, { from: string[]; status: "ready" | "active" | "paused" | "ended" }> = {
      start: { from: ["ready"], status: "active" },
      pause: { from: ["active"], status: "paused" },
      resume: { from: ["paused"], status: "active" },
      end: { from: ["ready", "active", "paused"], status: "ended" }
    };
    const transition = transitions[action];
    if (!transition.from.includes(current.status)) {
      res.status(409).json({ error: `This session cannot ${action} from its current state.` });
      return;
    }
    const updated = await repository.updateSession(current.id, {
      status: transition.status,
      ...(action === "start" ? { startedAt: now } : {}),
      ...(action === "pause" ? { pausedAt: now } : {}),
      ...(action === "resume" ? { pausedAt: null } : {}),
      ...(action === "end" ? { endedAt: now } : {})
    });
    res.json({ activity: publicActivity(sessionAccess.activity), session: sessionPayload(updated ?? { ...current, status: transition.status }) });
  };

  app.post("/api/speaking/sessions/:sessionId/start-session", deps.requireTeacher, teacherSessionAction("start"));
  app.post("/api/speaking/sessions/:sessionId/pause", deps.requireTeacher, teacherSessionAction("pause"));
  app.post("/api/speaking/sessions/:sessionId/resume", deps.requireTeacher, teacherSessionAction("resume"));
  app.post("/api/speaking/sessions/:sessionId/end", deps.requireTeacher, teacherSessionAction("end"));

  app.delete("/api/speaking/sessions/:sessionId", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const access = await repository.getSession(String(req.params.sessionId));
    if (!access || access.activity.teacherId !== req.user!.id) {
      res.status(404).json({ error: "We couldn’t find that speaking Session." });
      return;
    }
    if (!isFinishedSpeakingSession(access.session.status)) {
      res.status(409).json({ error: "End the classroom Session before deleting its report." });
      return;
    }
    const deleted = await repository.deleteSession(req.user!.id, String(req.params.sessionId));
    if (!deleted) {
      res.status(404).json({ error: "We couldn’t find that speaking Session." });
      return;
    }
    res.json({ deleted: true });
  });

  app.get("/api/speaking/sessions/:sessionId/status", async (req, res) => {
    const access = await getParticipantAccess(req);
    if (!access || access.session.id !== String(req.params.sessionId)) {
      res.status(401).json({ code: "SPEAKING_AUTH_REQUIRED", error: "This speaking session is no longer available." });
      return;
    }
    const now = deps.now();
    const session = Date.parse(access.session.expiresAt) <= Date.parse(now) ? await expireSessionIfNeeded(access) : access.session;
    let participant: SpeakingParticipant = access.participant;
    if (!participant.lastSeenAt || Date.parse(now) - Date.parse(participant.lastSeenAt) >= 10_000) {
      participant = await repository.touchParticipant(participant.id, now) ?? participant;
    }
    const job = participant.status === "joined" || participant.status === "in_progress"
      ? undefined : await repository.getEvaluationJob(participant.id);
    const retryReady = job?.status === "retrying" && (!job.nextRetryAt || Date.parse(job.nextRetryAt) <= Date.parse(now));
    if (job && (job.status === "queued" || retryReady || (job.status === "running" && job.leaseUntil && Date.parse(job.leaseUntil) <= Date.parse(now))) && !evaluationRuns.has(participant.id)) {
      void scheduleEvaluation({ session, activity: access.activity, participant }, false).catch(() => undefined);
    }
    res.json({
      participant: publicParticipant(participant),
      session: sessionPayload(session),
      revision: session.revision ?? 0,
      serverTime: now,
      ...evaluationState(job)
    });
  });

  app.get("/api/speaking/sessions/:sessionId", async (req, res) => {
    const access = await getParticipantAccess(req);
    if (!access || access.session.id !== String(req.params.sessionId)) {
      res.status(401).json({ error: "This speaking session is no longer available." });
      return;
    }
    const session = await expireSessionIfNeeded(access);
    const turns = await repository.listTurns(access.participant.id);
    let participant: SpeakingParticipant = await repository.getParticipant(access.participant.id) ?? access.participant;
    const now = deps.now();
    if (!participant.lastSeenAt || Date.parse(now) - Date.parse(participant.lastSeenAt) >= 10_000) participant = await repository.touchParticipant(participant.id, now) ?? participant;
    if (session.reading) res.setHeader("Cache-Control", "no-store");
    res.json({ activity: publicActivity(access.activity), participant: publicParticipant(participant), session: { ...sessionPayload(session), ...(session.readingAssignment ? { readingAssignment: session.readingAssignment } : {}) }, turns });
  });

  app.get("/api/speaking/sessions/:sessionId/roster", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const sessionAccess = await repository.getSession(String(req.params.sessionId));
    if (!sessionAccess || sessionAccess.activity.teacherId !== req.user?.id) {
      res.status(404).json({ error: "We couldn’t find that speaking session." });
      return;
    }
    const session = await expireSessionIfNeeded(sessionAccess);
    const roster = await repository.listRoster(session.id);
    const items = roster.map(({ evaluationJob: job, ...item }) => {
      const status = item.participant.status === "joined"
        ? (item.participant.readyAt ? "ready" : "joined")
        : item.participant.status === "in_progress"
          ? (item.latestTurnSpeaker === "student" ? "processing" : "practicing")
          : job?.status === "retrying" ? "retrying" : item.participant.status === "evaluating" ? "evaluating" : item.participant.status === "completed" ? "finished" : "error";
      return { ...item, status, ...evaluationState(job) };
    });
    const counts = { joined: 0, ready: 0, practicing: 0, processing: 0, evaluating: 0, retrying: 0, finished: 0, error: 0 };
    for (const item of items) counts[item.status as keyof typeof counts] += 1;
    res.json({ session: sessionPayload(session), counts, items });
  });

  app.post(turnRoutePath, admitSpeakingTurn, async (req: SpeakingTurnRequest, res) => {
    try {
    const requestStartedAt = req.speakingTurnRequestStartedAt;
    const requestParsedAt = performance.now();
    const turnStartedAt = requestStartedAt ?? performance.now();
    const access = req.speakingTurnAccess;
    if (!access) {
      res.status(401).json({ error: "This speaking session is no longer available." });
      return;
    }
    return await withTurnLock(access.participant.id, async () => {
      const latency: SpeakingLatencyDiagnostics = {
        audioBytes: 0,
        requestParsingMs: 0,
        transcriptionMs: 0,
        transcriptionAttempts: 0,
        transcriptionRetryUsed: false,
        transcriptionRetrySucceeded: false,
        studentPersistenceMs: 0,
        promptPreparationMs: 0,
        conversationMs: 0,
        aiPersistenceMs: 0,
        totalMs: 0
      };
      const latencyResponse = () => {
        latency.totalMs = boundedSpeakingDurationMs(turnStartedAt);
        return latencyDebug ? { latency: { ...latency } } : {};
      };

      try {
        latency.requestParsingMs = requestStartedAt === undefined ? 0 : boundedSpeakingDurationMs(requestStartedAt, requestParsedAt);
        const rawRequestId = req.header("X-Speaking-Turn-Id")?.trim();
        const requestId = rawRequestId && rawRequestId.length <= 120 ? rawRequestId : undefined;
        const reading = access.session.reading === true;
        const readingTranscript = reading ? SpeakingReadingTranscriptSchema.safeParse(req.body) : undefined;
        const localTranscript = readingTranscript ?? (access.session.localTranscription ? SpeakingLocalTranscriptSchema.safeParse(req.body) : undefined);
        if (localTranscript && (!localTranscript.success || !requestId || !/^[\w-]{1,80}$/u.test(requestId))) {
          res.status(400).json({ error: "Invalid on-device transcript. Try the recording again." });
          return;
        }
        const requestTurns = requestId ? await repository.listTurns(access.participant.id) : undefined;
        const previous = requestId && requestTurns ? findSpeakingTurnPair(requestTurns, requestId) : undefined;
        if (previous?.aiTurn) {
          const latestSession = await repository.getSessionState(access.session.id);
          res.json({ studentTurn: previous.studentTurn, aiTurn: previous.aiTurn, session: sessionPayload(latestSession ?? access.session), ...latencyResponse() });
          return;
        }
        if (!allowRequest(state, `turn:${hashSpeakingToken(parseParticipantToken(req) ?? "")}`, 45)) {
          res.status(429).json({ error: "Please wait a moment before speaking again." });
          return;
        }
        let currentSession = await expireSessionIfNeeded(access);
        if (!previous?.studentTurn && currentSession.status === "paused") {
          res.status(409).json({ error: "Your teacher paused the activity." });
          return;
        }
        if (!previous?.studentTurn && currentSession.status !== "active") {
          res.status(currentSession.status === "expired" || currentSession.status === "ended" ? 410 : 409).json({ error: currentSession.status === "ready" ? "Waiting for your teacher to start the activity." : "This speaking activity is no longer accepting turns." });
          return;
        }
        let currentParticipant = await repository.getParticipant(access.participant.id) ?? access.participant;
        const existingTurns = requestTurns ?? await repository.listTurns(currentParticipant.id);
        const plan = access.session.structuredPlan;
        let turnsForConversation = existingTurns;
        let studentTurn = previous?.studentTurn;
        if (!studentTurn) {
          if (currentParticipant.status === "completed") {
            res.status(409).json({ error: "This speaking activity is already finished." });
            return;
          }
          if (reading && existingTurns.some((turn) => turn.speaker === "student")) {
            res.status(409).json({ error: "This reading was already submitted. Open the result to continue." });
            return;
          }
          if (plan && structuredProgress(plan, existingTurns).complete) {
            res.status(409).json({ error: "The conversation is complete. Finish to see your result." });
            return;
          }
          const startedAt = currentParticipant.startedAt ?? deps.now();
          if (!currentParticipant.startedAt) {
            const startedParticipant = await repository.startParticipant(currentParticipant.id, startedAt);
            currentParticipant = { ...currentParticipant, ...(startedParticipant ?? { startedAt }) };
          }
          if (!participantHasSpeakingTime(currentParticipant, currentSession, access.activity, deps.now())) {
            res.status(409).json({ error: "Your speaking time is over. You can finish and view your result." });
            return;
          }
          if (currentParticipant.status === "evaluating" || currentParticipant.status === "error") {
            res.status(409).json({ error: "This speaking activity is finishing. Please try the result screen." });
            return;
          }
          if (existingTurns.length >= SPEAKING_LIMITS.maxTurns) {
            res.status(409).json({ error: "This speaking activity has reached its turn limit. You can finish and view your result." });
            return;
          }
          const parsed = parseAudioOrText(req);
          latency.audioBytes = parsed.audio?.byteLength ?? 0;
          if (parsed.audio && parsed.audio.length > SPEAKING_LIMITS.maxAudioBytes) {
            res.status(413).json({ error: "That recording is too large. Please record a shorter answer." });
            return;
          }
          if (parsed.audio && !supportedAudioMime(parsed.mimeType)) {
            res.status(415).json({ error: "This browser recording format is not supported. Try Safari, Chrome, or a shorter recording." });
            return;
          }
          if (parsed.audio && parsed.audioDurationMs !== undefined && (!Number.isInteger(parsed.audioDurationMs) || parsed.audioDurationMs < 0 || parsed.audioDurationMs > SPEAKING_LIMITS.maxTurnSeconds * 1_000 + 2_000)) {
            // This client value is advisory only. The byte limit and provider-side
            // transcription remain the authoritative defenses; this catches only
            // obviously malformed metadata without adding a media parser.
            res.status(400).json({ error: "That recording duration is not valid. Please record a shorter answer." });
            return;
          }
          const textInput = SpeakingTurnInputSchema.safeParse(parsed.text === undefined ? {} : { text: parsed.text });
          if (!localTranscript && !parsed.audio && (!allowTextInput || !textInput.success)) {
            res.status(400).json({ error: "I couldn’t hear that clearly. Please try again." });
            return;
          }
          let transcription: TranscriptionResult | undefined = localTranscript?.data;
          if (!localTranscript) {
            const transcriptionStartedAt = performance.now();
            const transcriptionAudio = parsed.audio ?? Buffer.from(parsed.text ?? "", "utf8");
            const transcriptionInput = {
              audio: transcriptionAudio,
              mimeType: parsed.audio ? parsed.mimeType : "text/plain",
              mode: access.activity.mode,
              languageHint: SPEAKING_PRACTICE_LANGUAGE,
              ...(requestId ? { requestId } : {}),
              ...(parsed.speechDetected === undefined ? {} : { speechDetected: parsed.speechDetected }),
              ...(allowTextInput && textInput.success ? { text: textInput.data.text } : {})
            };
            try {
              for (let attempt = 1; attempt <= 2; attempt += 1) {
                latency.transcriptionAttempts = attempt;
                transcriptionTelemetry.attempts += 1;
                const providerStartedAt = performance.now();
                try {
                  transcription = await runProvider("transcription", () => transcriber.transcribe(transcriptionInput));
                  const providerDurationMs = boundedSpeakingDurationMs(providerStartedAt);
                  rememberEvaluationMetric(transcriptionTelemetry.providerDurationMs, providerDurationMs);
                  transcriptionTelemetry.successes += 1;
                  if (attempt === 1) transcriptionTelemetry.firstAttemptSuccesses += 1;
                  if (attempt > 1) {
                    latency.transcriptionRetrySucceeded = true;
                    transcriptionTelemetry.retryRecoveries += 1;
                  }
                  break;
                } catch (error) {
                  if (error instanceof SpeakingWorkloadError) {
                    providerBusyResponse(res, error);
                    return;
                  }
                  const failure = speakingProviderFailureDetails(error);
                  const providerDurationMs = boundedSpeakingDurationMs(providerStartedAt);
                  rememberEvaluationMetric(transcriptionTelemetry.providerDurationMs, providerDurationMs);
                  latency.transcriptionFailureKind = failure.kind;
                  transcriptionTelemetry.failuresByKind[failure.kind] = (transcriptionTelemetry.failuresByKind[failure.kind] ?? 0) + 1;
                  if (attempt === 1) transcriptionTelemetry.firstAttemptFailures += 1;
                  // Don't start another full attempt if it cannot fit before the proxy deadline.
                  const retryFits = performance.now() - turnStartedAt + speakingProviderTimeoutMs("transcription")
                    + speakingProviderTimeoutMs("conversation") + 5_000 < 60_000;
                  const shouldRetry = attempt === 1 && retryFits && failure.kind !== "rate_limit" && isTransientTranscriptionFailure(failure);
                  if (shouldRetry) {
                    latency.transcriptionRetryUsed = true;
                    transcriptionTelemetry.retriesScheduled += 1;
                    await waitForSpeakingRetry(transcriptionRetryDelayMs(deps.random ?? Math.random));
                    continue;
                  }
                  transcriptionTelemetry.terminalFailures += 1;
                  // This log is intentionally safe: no transcript, audio,
                  // participant, session, request ID, provider response text,
                  // or credential is kept.
                  console.warn(`[Speaking provider failure] ${JSON.stringify({
                    operation: "transcription",
                    provider: transcriber.providerName ?? "custom",
                    model: speakingTranscriptionProviderModel(transcriber.providerName, process.env, transcriptionInput),
                    attempt,
                    kind: failure.kind,
                    ...(failure.status === undefined ? {} : { status: failure.status }),
                    retryAfterMs: failure.retryAfterMs,
                    quotaWindow: failure.quotaWindow,
                    providerCooldown: failure.providerCooldown,
                    providerDurationMs,
                    audioBytes: parsed.audio?.byteLength ?? 0,
                    audioDurationMs: parsed.audioDurationMs,
                    mimeType: parsed.mimeType,
                    automaticRetryUsed: latency.transcriptionRetryUsed,
                    automaticRetrySucceeded: false,
                    success: false
                  })}`);
                  if (failure.kind === "rate_limit") {
                    sendProviderRateLimit(res, failure, "SPEAKING_TRANSCRIPTION_BUSY", "Speech recognition has reached its request limit. Please wait and retry this recording.");
                  } else {
                    res.status(503).json(transcriptionFailureResponse(failure, latency.transcriptionRetryUsed));
                  }
                  return;
                }
              }
            } finally {
              latency.transcriptionMs = boundedSpeakingDurationMs(transcriptionStartedAt);
              rememberEvaluationMetric(transcriptionTelemetry.latencyMs, latency.transcriptionMs);
            }
          }
          // No later step needs the audio, even while waiting for a partner reply.
          const hadAudio = Boolean(parsed.audio);
          parsed.audio = undefined;
          req.body = undefined;
          req.releaseSpeakingUpload?.();
          if (!transcription) {
            res.status(503).json(transcriptionFailureResponse({ kind: "unavailable" }, latency.transcriptionRetryUsed));
            return;
          }
          currentSession = await expireSessionIfNeeded({ ...access, session: currentSession });
          if (currentSession.status !== "active") {
            res.status(currentSession.status === "expired" || currentSession.status === "ended" ? 410 : 409).json({ error: currentSession.status === "paused" ? "Your teacher paused the activity." : "This speaking activity is no longer accepting turns." });
            return;
          }
          const studentText = transcription.text.trim().slice(0, reading ? SPEAKING_READING_MAX_TEXT : SPEAKING_LIMITS.turnText);
          if (!studentText) {
            res.status(422).json({ error: "I couldn’t hear any speech. Please say a short sentence and try again." });
            return;
          }
          const turnCreatedAt = new Date(Math.max(Date.parse(deps.now()), ...existingTurns.map((turn) => Date.parse(turn.createdAt) + 1))).toISOString();
          const studentPersistenceStartedAt = performance.now();
          try {
            studentTurn = await repository.appendTurn({
              id: deps.id(),
              participantId: access.participant.id,
              sessionId: access.session.id,
              speaker: "student",
              text: studentText,
              createdAt: turnCreatedAt,
              ...(readingTranscript?.success ? { audioDurationMs: readingTranscript.data.durationMs } : hadAudio && parsed.audioDurationMs !== undefined ? { audioDurationMs: parsed.audioDurationMs } : {}),
              responseTimeMs: Math.max(0, Date.parse(turnCreatedAt) - Math.max(0, Date.parse(existingTurns.filter((turn) => turn.speaker === "ai").at(-1)?.createdAt ?? turnCreatedAt))),
              usedHelp: currentParticipant.helpPending,
              ...(transcription.confidence === undefined ? {} : { transcriptionConfidence: transcription.confidence }),
              ...(localTranscript ? { clientTranscribed: true, transcriptionUncertain: localTranscript.data.uncertain } : {}),
              ...(requestId ? { requestId } : {})
            });
            if (currentParticipant.status !== "in_progress" || currentParticipant.helpPending) {
              await repository.updateParticipant(currentParticipant.id, { status: "in_progress", helpPending: false });
            }
          } finally {
            latency.studentPersistenceMs = boundedSpeakingDurationMs(studentPersistenceStartedAt);
          }
          // The participant turn lock prevents another turn from being appended
          // while this request is running, so the already-loaded ordered list is
          // safe to extend locally and avoids another full listTurns query.
          turnsForConversation = [...existingTurns, studentTurn];
        }
        let aiTurn = previous?.aiTurn;
        if (!aiTurn) {
          const promptStartedAt = performance.now();
          const prompt = plan || reading ? "" : buildConversationPrompt({ activity: access.activity, turns: turnsForConversation, latestStudentText: studentTurn.text });
          latency.promptPreparationMs = boundedSpeakingDurationMs(promptStartedAt);
          let responseText: string;
          const conversationStartedAt = performance.now();
          try {
            responseText = (reading ? "Your reading is saved." : plan ? structuredProgress(plan, turnsForConversation.slice(0, turnsForConversation.findIndex((turn) => turn.id === studentTurn.id) + 1)).reply
              : await runProvider("conversation", () => conversationProvider.respond({ activity: access.activity, turns: turnsForConversation, studentText: studentTurn.text, prompt }))).trim().slice(0, 280);
          } catch (error) {
            if (error instanceof SpeakingWorkloadError) {
              providerBusyResponse(res, error);
              return;
            }
            if (reportInteractiveProviderFailure(res, "conversation", error)) return;
            res.status(503).json({ error: "I couldn’t answer just now. Please tap Retry." });
            return;
          } finally {
            latency.conversationMs = boundedSpeakingDurationMs(conversationStartedAt);
          }
          if (!responseText) {
            res.status(503).json({ error: "I couldn’t answer just now. Please tap Retry." });
            return;
          }
          const aiPersistenceStartedAt = performance.now();
          try {
            aiTurn = await repository.appendTurn({ id: deps.id(), participantId: access.participant.id, sessionId: access.session.id, speaker: "ai", text: responseText, createdAt: new Date(Math.max(Date.parse(deps.now()), Date.parse(studentTurn.createdAt) + 1)).toISOString(), ...(requestId ? { requestId: requestId + ":ai" } : {}) });
          } finally {
            latency.aiPersistenceMs = boundedSpeakingDurationMs(aiPersistenceStartedAt);
          }
        }
        const latestSession = await repository.getSessionState(access.session.id);
        res.json({ studentTurn, aiTurn, session: sessionPayload(latestSession ?? currentSession), ...latencyResponse() });
      } finally {
        latency.totalMs = boundedSpeakingDurationMs(turnStartedAt);
        if (latencyDebug) logSpeakingLatency(latency);
      }
    });
    } finally {
      req.releaseSpeakingUpload?.();
    }
  });

  app.post("/api/speaking/sessions/:sessionId/help", async (req, res) => {
    const access = await getParticipantAccess(req);
    if (!access || access.session.id !== String(req.params.sessionId)) {
      res.status(401).json({ error: "This speaking session is no longer available." });
      return;
    }
    if (!canRunSession(access.session)) {
      res.status(503).json(localSpeechUnavailable);
      return;
    }
    if (access.session.reading || !resolveSpeakingSupportSettings(access.activity.supportSettings).allowHelp) {
      res.status(403).json({ code: "SPEAKING_HELP_DISABLED", error: "Help is not available for this speaking task." });
      return;
    }
    return withTurnLock(access.participant.id, async () => {
      const decision = consumeSpeakingRateLimit(state.requestWindows, `help:${hashSpeakingToken(parseParticipantToken(req) ?? "")}`, 30, 60_000);
      if (!decision.allowed) {
        sendRateLimit(res, decision, "SPEAKING_HELP_RATE_LIMITED", "Please wait a moment before asking for another hint.");
        return;
      }
      const currentSession = await expireSessionIfNeeded(access);
      if (currentSession.status === "paused") {
        res.status(409).json({ error: "Your teacher paused the activity." });
        return;
      }
      if (currentSession.status !== "active") {
        res.status(409).json({ error: currentSession.status === "ready" ? "Waiting for your teacher to start the activity." : "Help is not available after the activity is finished." });
        return;
      }
      const participant = await repository.getParticipant(access.participant.id) ?? access.participant;
      if (["evaluating", "completed", "error"].includes(participant.status)) {
        res.status(409).json({ code: "SPEAKING_HELP_UNAVAILABLE_AFTER_FINISH", error: "Help is unavailable after you finish. Open your result to continue." });
        return;
      }
      if (participant.helpCount >= SPEAKING_LIMITS.maxHelpCalls) {
        res.status(429).json({ code: "SPEAKING_HELP_LIMIT_REACHED", error: "You have reached the Help limit for this activity." });
        return;
      }
      if (!participant.startedAt || !participantHasSpeakingTime(participant, currentSession, access.activity, deps.now())) {
        res.status(409).json({ code: "SPEAKING_HELP_TIME_OVER", error: "Start speaking first, or finish and view your result if your time is over." });
        return;
      }
      const turns = await repository.listTurns(participant.id);
      try {
        const hint = access.session.structured ? {
          hint: access.activity.nativeLanguage === "ja" ? "自分の言葉で短く答え、理由や例を一つ添えてみましょう。" : "Try a short answer in your own words. Add one reason or example."
        } : await runProvider("help", () => helpProvider.hint({ activity: access.activity, turns, latestStudentText: [...turns].reverse().find((turn) => turn.speaker === "student")?.text }));
        const latestSession = await expireSessionIfNeeded(access);
        const latestParticipant = await repository.getParticipant(participant.id);
        if (!latestParticipant || latestSession.status !== "active" || ["evaluating", "completed", "error"].includes(latestParticipant.status) || !participantHasSpeakingTime(latestParticipant, latestSession, access.activity, deps.now())) {
          res.status(409).json({ code: "SPEAKING_HELP_STATE_CHANGED", error: "The activity paused or finished while preparing Help. Your saved conversation is unchanged." });
          return;
        }
        const updated = await repository.updateParticipant(participant.id, { helpCount: participant.helpCount + 1, helpPending: true });
        const supportSettings = resolveSpeakingSupportSettings(access.activity.supportSettings);
        res.json({
          ...hint,
          ...(supportSettings.showTargetExpressions ? {} : { english: "" }),
          helpCount: updated?.helpCount ?? participant.helpCount + 1
        });
      } catch (error) {
        if (error instanceof SpeakingWorkloadError) {
          providerBusyResponse(res, error);
          return;
        }
        if (reportInteractiveProviderFailure(res, "help", error)) return;
        res.status(503).json({ code: "SPEAKING_HELP_UNAVAILABLE", error: "Help is temporarily unavailable. Please try again." });
      }
    });
  });

  app.post("/api/speaking/sessions/:sessionId/finish", async (req, res) => {
    const access = await getParticipantAccess(req);
    if (!access || access.session.id !== String(req.params.sessionId)) {
      res.status(401).json({ error: "This speaking session is no longer available." });
      return;
    }
    return withTurnLock(access.participant.id, async () => {
      const decision = consumeSpeakingRateLimit(state.requestWindows, `finish:${hashSpeakingToken(parseParticipantToken(req) ?? "")}`, 5, 60_000);
      if (!decision.allowed) {
        sendRateLimit(res, decision, "SPEAKING_FINISH_RATE_LIMITED", "Please wait while the result is prepared.");
        return;
      }
      const currentSession = await expireSessionIfNeeded(access);
      if (currentSession.status === "ready") {
        res.status(409).json({ error: "Waiting for your teacher to start the activity." });
        return;
      }
      const currentParticipant = await repository.getParticipant(access.participant.id) ?? access.participant;
      const existing = await repository.getResult(currentParticipant.id);
      if (currentSession.reading && !existing?.turns.some((turn) => turn.speaker === "student")) {
        res.status(409).json({ error: "Submit a reading before opening the result." });
        return;
      }
      if (existing?.evaluation) {
        res.json({ result: safeResult(toResult(existing.activity, existing.session, existing.participant, existing.turns, existing.evaluation)), ...evaluationState({ status: "completed", attempt: 0, id: "completed", participantId: currentParticipant.id, queuedAt: existing.evaluation.createdAt, updatedAt: existing.evaluation.createdAt }) });
        return;
      }
      if (!canEvaluateSession(currentSession)) {
        res.status(503).json(localSpeechUnavailable);
        return;
      }
      const existingJob = await repository.getEvaluationJob(currentParticipant.id);
      const canRetryFailed = existingJob?.status === "failed" && existingJob.retryable === true && existingJob.attempt < SPEAKING_EVALUATION_MAX_ATTEMPTS;
      const manualRetryAt = manualEvaluationRetryAt(existingJob);
      const canManuallyRetry = Boolean(manualRetryAt && Date.parse(manualRetryAt) <= Date.parse(deps.now()));
      const job = await scheduleEvaluation({ ...access, session: currentSession, participant: currentParticipant }, { retryFailed: canRetryFailed, manual: canManuallyRetry });
      const result = await waitForEvaluationGrace(currentParticipant.id);
      if (!result) {
        res.status(404).json({ error: "We couldn’t find that speaking result." });
        return;
      }
      const payload = { result: safeResult(toResult(result.activity, result.session, result.participant, result.turns, result.evaluation)), ...evaluationState(await repository.getEvaluationJob(currentParticipant.id) ?? job) };
      res.status(result.evaluation ? 200 : 202).json(payload);
    });
  });

  app.get("/api/speaking/activities/:activityId/results", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const activity = await requireOwnedActivity(req, res);
    if (!activity) return;
    const sessionId = typeof req.query.sessionId === "string" ? req.query.sessionId : "";
    if (!sessionId) {
      const sessions = await repository.listSessions(activity.id, req.user!.id);
      const currentSessions = await Promise.all(sessions.map(async (session) => expireSessionIfNeeded({ activity, session })));
      res.json({ activity: publicActivity(activity), sessions: currentSessions.map(sessionPayload), items: [] });
      return;
    }
    const sessionAccess = await repository.getSession(sessionId);
    if (!sessionAccess || sessionAccess.activity.id !== activity.id || sessionAccess.activity.teacherId !== req.user!.id) {
      res.status(404).json({ error: "We couldn’t find that speaking session." });
      return;
    }
    const session = await expireSessionIfNeeded(sessionAccess);
    const items = await repository.listResults(activity.id, sessionId, req.user!.id);
    res.json({ activity: publicActivity(sessionAccess.activity), session: sessionPayload(session), readingPassage: readingAssignmentLabel(session), items: await Promise.all(items.map(async (item) => ({ participant: publicParticipant(item.participant), status: item.participant.status, durationSeconds: item.participant.startedAt ? Math.max(0, Math.round(participantActiveElapsedMs(item.participant, session, item.participant.finishedAt ?? session.endedAt ?? deps.now()) / 1_000)) : 0, overallScore: item.overallScore, helpCount: item.participant.helpCount, evaluation: summaryEvaluation(item.evaluation), readingReviewStatus: item.readingReviewStatus, readingSubmitted: item.session.reading ? item.turns.some((turn) => turn.speaker === "student") : undefined, ...evaluationState(await repository.getEvaluationJob(item.participant.id)) }))) });
  });

  app.get("/api/speaking/sessions/:sessionId/results", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const sessionAccess = await repository.getSession(String(req.params.sessionId));
    if (!sessionAccess || sessionAccess.activity.teacherId !== req.user?.id) {
      res.status(404).json({ error: "We couldn’t find that speaking session." });
      return;
    }
    const session = await expireSessionIfNeeded(sessionAccess);
    const items = await repository.listResults(sessionAccess.activity.id, sessionAccess.session.id, req.user!.id);
    res.json({ activity: publicActivity(sessionAccess.activity), session: sessionPayload(session), readingPassage: readingAssignmentLabel(session), items: await Promise.all(items.map(async (item) => ({ participant: publicParticipant(item.participant), status: item.participant.status, durationSeconds: item.participant.startedAt ? Math.max(0, Math.round(participantActiveElapsedMs(item.participant, session, item.participant.finishedAt ?? session.endedAt ?? deps.now()) / 1_000)) : 0, overallScore: item.overallScore, helpCount: item.participant.helpCount, evaluation: summaryEvaluation(item.evaluation), readingReviewStatus: item.readingReviewStatus, readingSubmitted: item.session.reading ? item.turns.some((turn) => turn.speaker === "student") : undefined, ...evaluationState(await repository.getEvaluationJob(item.participant.id)) }))) });
  });

  app.get("/api/speaking/sessions/:sessionId/report.csv", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const sessionAccess = await repository.getSession(String(req.params.sessionId));
    if (!sessionAccess || sessionAccess.activity.teacherId !== req.user?.id) {
      res.status(404).json({ error: "We couldn’t find that speaking session." });
      return;
    }
    const items = await repository.listResults(sessionAccess.activity.id, sessionAccess.session.id, req.user!.id);
    const csv = buildSpeakingCsv(speakingCsvRowsForResults(items, sessionAccess.session.speakingSetNameSnapshot ?? ""));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="speaking-${csvFilenamePart(sessionAccess.activity.title)}-${sessionAccess.session.joinCode}.csv"`);
    res.send(csv);
  });

  app.get("/api/speaking/sets/:setId/report.csv", deps.requireTeacher, async (req: AuthedRequest, res) => {
    const set = await repository.getSet(req.user!.id, String(req.params.setId));
    if (!set) {
      res.status(404).json({ error: "We couldn’t find that Set." });
      return;
    }
    const reportSummaries = await repository.listReportSummaries(req.user!.id);
    const rows = [];
    for (const summary of reportSummaries.filter((item) => item.session.speakingSetId === set.id)) {
      const items = await repository.listResults(summary.activity.id, summary.session.id, req.user!.id);
      rows.push(...speakingCsvRowsForResults(items, summary.session.speakingSetNameSnapshot ?? ""));
    }
    const csv = buildSpeakingCsv(rows);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="speaking-${csvFilenamePart(set.name)}-${speakingTeacherDate(deps.now())}.csv"`);
    res.send(csv);
  });

  // A result URL is never sufficient by itself. Student access still requires
  // their opaque Speaking token; otherwise the existing teacher JWT is used.
  app.use("/api/speaking/results/:participantId", (req, res, next: NextFunction) => {
    res.setHeader("Cache-Control", "no-store");
    if (parseParticipantToken(req)) return next();
    return deps.requireTeacher(req, res, next);
  });

  app.get("/api/speaking/results/:participantId/reading-review", async (req: AuthedRequest, res) => {
    const result = await repository.getResult(String(req.params.participantId));
    if (!result?.session.readingAssignment || result.activity.teacherId !== req.user?.id) {
      return res.status(404).json({ error: "Reading result not found." });
    }
    return res.json({ reviews: await repository.listReadingReviews(result.participant.id) });
  });

  app.post("/api/speaking/results/:participantId/reading-review", async (req: AuthedRequest, res) => {
    if (!readingEnabled) return res.status(503).json(localSpeechUnavailable);
    const result = await repository.getResult(String(req.params.participantId));
    const assignment = result?.session.readingAssignment;
    if (!result || !assignment || result.activity.teacherId !== req.user?.id) {
      return res.status(404).json({ error: "Reading result not found." });
    }
    const input = SpeakingReadingReviewSchema.safeParse(req.body);
    const enabled = assignment.rubric.filter((item) => item.weight > 0);
    if (!input.success || input.data.status === "confirmed" && (
      Object.keys(input.data.scores).length !== enabled.length || !enabled.every(({ id }) => Object.hasOwn(input.data.scores, id))
    )) {
      return res.status(400).json({ error: "Enter a score or N/A for each enabled reading criterion." });
    }
    if (!result.evaluation) return res.status(409).json({ error: "Wait for the provisional result before reviewing." });
    const review = await repository.appendReadingReview(result.participant.id, input.data, deps.now());
    if (!review) return res.status(409).json({ error: "The review changed. Reload the current revision and try again." });
    return res.status(201).json({ review });
  });

  app.post("/api/speaking/results/:participantId/retry-evaluation", async (req: AuthedRequest, res) => {
    const participantId = String(req.params.participantId);
    const result = await repository.getResult(participantId);
    if (!result) {
      res.status(404).json({ error: "We couldn’t find that speaking result." });
      return;
    }
    const token = parseParticipantToken(req);
    const ownsParticipant = token ? Boolean((await repository.getParticipantAccessByTokenHash(hashSpeakingToken(token)))?.participant.id === participantId) : false;
    const ownsTeacher = result.activity.teacherId === req.user?.id;
    if (!ownsParticipant && !ownsTeacher) {
      res.status(403).json({ error: "You do not have access to this speaking result." });
      return;
    }
    const rateKey = ownsParticipant
      ? `evaluation-retry:${hashSpeakingToken(token ?? "")}`
      : `evaluation-retry-teacher:${req.user?.id ?? "unknown"}:${participantId}`;
    const decision = consumeSpeakingRateLimit(state.requestWindows, rateKey, 3, 60_000);
    if (!decision.allowed) {
      sendRateLimit(res, decision, "SPEAKING_EVALUATION_RETRY_RATE_LIMITED", "Please wait before retrying feedback again.");
      return;
    }
    if (result.evaluation) {
      res.json({ result: safeResult(toResult(result.activity, result.session, result.participant, result.turns, result.evaluation)), ...evaluationState({ status: "completed", attempt: 0, id: "completed", participantId, queuedAt: result.evaluation.createdAt, updatedAt: result.evaluation.createdAt }) });
      return;
    }
    if (!canEvaluateSession(result.session)) {
      res.status(503).json(localSpeechUnavailable);
      return;
    }
    const existingJob = await repository.getEvaluationJob(participantId);
    const retryAt = manualEvaluationRetryAt(existingJob);
    if (!retryAt) {
      res.status(409).json({ code: "SPEAKING_EVALUATION_RETRY_UNAVAILABLE", error: "Feedback is not ready for a manual retry yet." });
      return;
    }
    const retryAtMs = Date.parse(retryAt);
    const nowMs = Date.parse(deps.now());
    if (!Number.isFinite(nowMs) || !Number.isFinite(retryAtMs) || retryAtMs > nowMs) {
      res.status(409).json({ code: "SPEAKING_EVALUATION_RETRY_COOLDOWN", error: "Please wait before retrying feedback again.", evaluationManualRetryAt: retryAt, retryAfterSeconds: Math.max(1, Math.ceil((retryAtMs - nowMs) / 1_000)) });
      return;
    }
    const job = await scheduleEvaluation({ session: result.session, activity: result.activity, participant: result.participant }, { manual: true });
    const completed = await waitForEvaluationGrace(participantId);
    const latest = completed ?? await repository.getResult(participantId) ?? result;
    const currentJob = await repository.getEvaluationJob(participantId) ?? job;
    res.status(latest.evaluation ? 200 : 202).json({ result: safeResult(toResult(latest.activity, latest.session, latest.participant, latest.turns, latest.evaluation)), ...evaluationState(currentJob) });
  });

  app.get("/api/speaking/results/:participantId", async (req: AuthedRequest, res) => {
    const result = await repository.getResult(String(req.params.participantId));
    if (!result) {
      res.status(404).json({ error: "We couldn’t find that speaking result." });
      return;
    }
    const token = parseParticipantToken(req);
    const ownsParticipant = token ? Boolean((await repository.getParticipantAccessByTokenHash(hashSpeakingToken(token)))?.participant.id === result.participant.id) : false;
    if (!ownsParticipant && result.activity.teacherId !== req.user?.id) {
      res.status(403).json({ error: "You do not have access to this speaking result." });
      return;
    }
    const job = await repository.getEvaluationJob(result.participant.id);
    const retryReady = job?.status === "retrying" && (!job.nextRetryAt || Date.parse(job.nextRetryAt) <= Date.parse(deps.now()));
    if (canEvaluateSession(result.session) && job && (job.status === "queued" || isSchemaRecoveryPending(job) || retryReady || (job.status === "running" && job.leaseUntil && Date.parse(job.leaseUntil) <= Date.parse(deps.now()))) && !evaluationRuns.has(result.participant.id)) {
      void scheduleEvaluation({ session: result.session, activity: result.activity, participant: result.participant }, false).catch(() => undefined);
    }
    const currentJob = await repository.getEvaluationJob(result.participant.id) ?? job;
    let readingReview = result.session.reading ? (await repository.listReadingReviews(result.participant.id)).at(-1) : undefined;
    if (ownsParticipant && readingReview) {
      const { verifiedTranscript: _verifiedTranscript, ...studentReview } = readingReview;
      readingReview = studentReview;
    }
    res.json({ result: safeResult({ ...toResult(result.activity, result.session, result.participant, result.turns, result.evaluation), readingReview }), ...evaluationState(currentJob) });
  });

  return state;
};

export { createState as createSpeakingRouteState };
