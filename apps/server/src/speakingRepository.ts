import { createHash } from "node:crypto";
import { Prisma, PrismaClient, type SpeakingEvaluationJob as PrismaSpeakingEvaluationJob } from "@prisma/client";
import { SPEAKING_EVALUATION_MAX_ATTEMPTS, SPEAKING_GEMINI_SCHEMA_RECOVERY_CODE } from "./speakingEvaluation.js";
import {
  SpeakingStructuredPlanSchema,
  SpeakingReadingAssignmentSchema,
  speakingPassageKey,
  type SpeakingPassage,
  type SpeakingPassageInput,
  type SpeakingReadingAssignment,
  type SpeakingReadingReview,
  type SpeakingReadingReviewInput,
  type SpeakingStructuredPlan,
  SPEAKING_LIMITS,
  SPEAKING_LIBRARY_CATEGORY_IDS,
  recommendedSpeakingSupportSettings,
  resolveSpeakingSupportSettings,
  speakingOverallScore,
  type SpeakingActivity,
  type SpeakingCreateActivityInput,
  type SpeakingEvaluation,
  type SpeakingEvaluationJob,
  type SpeakingEvaluationJobStatus,
  type SpeakingParticipant,
  type SpeakingParticipantStatus,
  type SpeakingLibraryItem,
  type SpeakingLocalSpeechReadiness,
  type SpeakingReportSummary,
  type SpeakingRubricCriterion,
  type SpeakingContext,
  type SpeakingScenarioResources,
  type SpeakingSetDetail,
  type SpeakingSetSummary,
  type SpeakingSession,
  type SpeakingSessionStatus,
  type SpeakingTurn
} from "@quizstrike/shared";

export type SpeakingActivitySnapshot = Pick<
  SpeakingActivity,
  | "title"
  | "scenario"
  | "aiRole"
  | "studentRole"
  | "level"
  | "difficulty"
  | "nativeLanguage"
  | "durationSeconds"
  | "identifierMode"
  | "mode"
  | "supportSettings"
  | "targetExpressions"
  | "rubric"
  | "scenarioResources"
  | "context"
>;

export type StoredSpeakingParticipant = SpeakingParticipant & {
  tokenHash: string;
  helpPending: boolean;
  joinRequestId?: string;
};

export type SpeakingRosterItem = {
  participant: SpeakingParticipant;
  latestActivityAt?: string;
  latestTurnSpeaker?: "ai" | "student";
  evaluationJob?: SpeakingEvaluationJob;
};

export class SpeakingParticipantAdmissionError extends Error {
  constructor(public readonly code: "full" | "duplicate") { super(code); }
}

export type SpeakingSessionAccess = {
  session: SpeakingSession;
  activity: SpeakingActivity;
};

export type SpeakingResultRecord = {
  readingReviewStatus?: SpeakingReadingReview["status"];
  session: SpeakingSession;
  participant: SpeakingParticipant;
  activity: SpeakingActivity;
  turns: SpeakingTurn[];
  evaluation?: SpeakingEvaluation;
};

export type SpeakingContextImageRecord = {
  id: string;
  teacherId: string;
  mimeType: string;
  bytes: Uint8Array;
  byteLength: number;
  width: number;
  height: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
};

export type SpeakingTurnPair = {
  studentTurn: SpeakingTurn;
  aiTurn?: SpeakingTurn;
};

const cloneSpeakingContext = (context?: SpeakingContext): SpeakingContext | undefined =>
  context ? { ...context } : undefined;

const turnPairForRequest = (turns: SpeakingTurn[], requestId: string): SpeakingTurnPair | undefined => {
  const studentIndex = turns.findIndex((turn) => turn.speaker === "student" && turn.requestId === requestId);
  if (studentIndex < 0) return undefined;
  const explicitlyLinkedAiTurn = turns.find((turn) => turn.speaker === "ai" && turn.requestId === `${requestId}:ai`);
  if (explicitlyLinkedAiTurn) return { studentTurn: turns[studentIndex]!, aiTurn: explicitlyLinkedAiTurn };
  const followingTurns = turns.slice(studentIndex + 1);
  const nextStudentIndex = followingTurns.findIndex((turn) => turn.speaker === "student");
  const aiTurn = followingTurns.slice(0, nextStudentIndex < 0 ? followingTurns.length : nextStudentIndex).find((turn) => turn.speaker === "ai");
  return { studentTurn: turns[studentIndex]!, ...(aiTurn ? { aiTurn } : {}) };
};

export const findSpeakingTurnPair = (turns: SpeakingTurn[], requestId: string) => turnPairForRequest(turns, requestId);

export interface SpeakingRepository {
  listActivities(teacherId: string): Promise<SpeakingActivity[]>;
  listActivityLibrary(teacherId: string): Promise<SpeakingLibraryItem[]>;
  listReportSummaries(teacherId: string): Promise<SpeakingReportSummary[]>;
  getActivity(id: string): Promise<SpeakingActivity | undefined>;
  getOwnedActivity(id: string, teacherId: string): Promise<SpeakingActivity | undefined>;
  createActivity(teacherId: string, input: SpeakingCreateActivityInput, id: string, now: string): Promise<SpeakingActivity>;
  updateActivity(teacherId: string, activityId: string, input: SpeakingCreateActivityInput, now: string): Promise<SpeakingActivity | undefined>;
  createContextImage(input: Omit<SpeakingContextImageRecord, "updatedAt" | "deletedAt">): Promise<SpeakingContextImageRecord>;
  getContextImage(id: string): Promise<SpeakingContextImageRecord | undefined>;
  softDeleteContextImage(teacherId: string, id: string, now: string): Promise<boolean>;
  archiveActivity(teacherId: string, activityId: string): Promise<boolean>;
  deleteSession(teacherId: string, sessionId: string): Promise<boolean>;
  listSets(teacherId: string): Promise<SpeakingSetSummary[]>;
  getSet(teacherId: string, setId: string): Promise<SpeakingSetDetail | undefined>;
  createSet(teacherId: string, input: { name: string; description?: string; focus?: string }, id: string, now: string): Promise<SpeakingSetSummary>;
  updateSet(teacherId: string, setId: string, input: { name?: string; description?: string; focus?: string }, now: string): Promise<SpeakingSetSummary | undefined>;
  deleteSet(teacherId: string, setId: string): Promise<boolean>;
  addSetActivity(teacherId: string, setId: string, activityId: string): Promise<SpeakingSetDetail | undefined>;
  removeSetActivity(teacherId: string, setId: string, activityId: string): Promise<SpeakingSetDetail | undefined>;
  reorderSetActivities(teacherId: string, setId: string, activityIds: string[]): Promise<SpeakingSetDetail | undefined>;
  isJoinCodeTaken(joinCode: string): Promise<boolean>;
  listPassages(teacherId: string): Promise<SpeakingPassage[]>;
  getPassage(teacherId: string, id: string): Promise<SpeakingPassage | undefined>;
  importPassages(teacherId: string, passages: SpeakingPassageInput[], id: () => string): Promise<void>;
  listReadingReviews(participantId: string): Promise<SpeakingReadingReview[]>;
  appendReadingReview(participantId: string, input: SpeakingReadingReviewInput, now: string): Promise<SpeakingReadingReview | undefined>;
  createSession(input: {
    localTranscription?: boolean;
    structuredPlan?: SpeakingStructuredPlan;
    readingAssignment?: SpeakingReadingAssignment;
    speakingSetId?: string;
    speakingSetNameSnapshot?: string;
    speakingSetFocusSnapshot?: string;
    id: string;
    activity: SpeakingActivity;
    joinCode: string;
    createdAt: string;
    expiresAt: string;
  }): Promise<SpeakingSession>;
  getSession(id: string): Promise<SpeakingSessionAccess | undefined>;
  /** Refresh runtime state after an authorized read without fetching the activity and rubric again. */
  getSessionState(id: string): Promise<SpeakingSession | undefined>;
  findJoinableSession(joinCode: string, now: string): Promise<SpeakingSessionAccess | undefined>;
  listSessions(activityId: string, teacherId: string): Promise<SpeakingSession[]>;
  createParticipant(input: {
    id: string;
    activity: SpeakingActivity;
    session: SpeakingSession;
    displayIdentifier?: string;
    tokenHash: string;
    joinRequestId?: string;
    maxParticipants?: number;
  }): Promise<SpeakingParticipant>;
  findParticipantByJoinRequest(sessionId: string, joinRequestId: string): Promise<SpeakingParticipant | undefined>;
  countParticipants(sessionId: string): Promise<number>;
  listRoster(sessionId: string): Promise<SpeakingRosterItem[]>;
  getParticipant(id: string): Promise<StoredSpeakingParticipant | undefined>;
  getParticipantAccessByTokenHash(tokenHash: string): Promise<(SpeakingSessionAccess & { participant: StoredSpeakingParticipant }) | undefined>;
  startParticipant(participantId: string, startedAt: string): Promise<SpeakingParticipant | undefined>;
  markParticipantReady(participantId: string, readyAt: string): Promise<SpeakingParticipant | undefined>;
  touchParticipant(participantId: string, lastSeenAt: string): Promise<SpeakingParticipant | undefined>;
  updateParticipant(participantId: string, patch: { status?: SpeakingParticipantStatus; finishedAt?: string | null; helpPending?: boolean; helpCount?: number; readyAt?: string | null; lastSeenAt?: string | null; localSpeechReadiness?: SpeakingLocalSpeechReadiness }): Promise<SpeakingParticipant | undefined>;
  updateSession(sessionId: string, patch: { status?: SpeakingSessionStatus; startedAt?: string | null; pausedAt?: string | null; endedAt?: string | null }): Promise<SpeakingSession | undefined>;
  /** Finalize a currently open pause and add its duration to affected participants. */
  finalizeSessionPause(sessionId: string, pausedUntil: string): Promise<SpeakingSession | undefined>;
  listTurns(participantId: string): Promise<SpeakingTurn[]>;
  findTurnPair(participantId: string, requestId: string): Promise<SpeakingTurnPair | undefined>;
  /** sessionId is supplied by the already-authorized route to avoid a redundant participant lookup. */
  appendTurn(input: Omit<SpeakingTurn, "id"> & { id: string; requestId?: string; sessionId?: string }): Promise<SpeakingTurn>;
  saveEvaluation(participantId: string, evaluation: SpeakingEvaluation): Promise<SpeakingEvaluation>;
  getEvaluationJob(participantId: string): Promise<SpeakingEvaluationJob | undefined>;
  upsertEvaluationJob(participantId: string, input: { id: string; queuedAt: string; updatedAt: string; status?: SpeakingEvaluationJobStatus; attempt?: number; retryable?: boolean; nextRetryAt?: string | null }): Promise<SpeakingEvaluationJob>;
  claimEvaluationJob(participantId: string, startedAt: string, leaseUntil: string): Promise<SpeakingEvaluationJob | undefined>;
  settleEvaluationJob(participantId: string, attempt: number, now: string, outcome: { evaluation?: SpeakingEvaluation; errorCode?: string; retryable?: boolean; nextRetryAt?: string | null }): Promise<boolean>;
  recoverableEvaluationParticipants(now: string, structuredOnly?: boolean): Promise<string[]>;
  updateEvaluationJob(participantId: string, patch: { status?: SpeakingEvaluationJobStatus; startedAt?: string | null; finishedAt?: string | null; leaseUntil?: string | null; lastErrorCode?: string | null; retryable?: boolean; nextRetryAt?: string | null; updatedAt: string }): Promise<SpeakingEvaluationJob | undefined>;
  getResult(participantId: string): Promise<SpeakingResultRecord | undefined>;
  listResults(activityId: string, sessionId: string, teacherId: string): Promise<Array<SpeakingResultRecord & { overallScore?: number }>>;
}

export type InMemorySpeakingState = {
  activities: Map<string, SpeakingActivity>;
  participants: Map<string, StoredSpeakingParticipant>;
  sessions: Map<string, InMemorySession>;
  tokenToParticipant: Map<string, string>;
  evaluationJobs: Map<string, SpeakingEvaluationJob>;
  sets: Map<string, InMemorySpeakingSet>;
  contextImages: Map<string, SpeakingContextImageRecord>;
  passages: Map<string, Map<string, SpeakingPassage>>;
  readingReviews: Map<string, SpeakingReadingReview[]>;
};

export type InMemorySpeakingSet = {
  teacherId: string;
  summary: SpeakingSetSummary;
  activityIds: Map<string, number>;
};

export type InMemorySession = SpeakingSession & {
  activitySnapshot: SpeakingActivitySnapshot;
  turns: SpeakingTurn[];
  evaluations: Map<string, SpeakingEvaluation>;
};

export const createInMemorySpeakingState = (): InMemorySpeakingState => ({
  activities: new Map(),
  participants: new Map(),
  sessions: new Map(),
  tokenToParticipant: new Map(),
  evaluationJobs: new Map(),
  sets: new Map(),
  contextImages: new Map(),
  passages: new Map(),
  readingReviews: new Map()
});

export const hashSpeakingToken = (token: string) => createHash("sha256").update(token).digest("hex");

const samePassage = (previous: SpeakingPassage | undefined, passage: SpeakingPassageInput) => previous
  && Object.entries(passage).every(([key, value]) => previous[key as keyof SpeakingPassageInput] === value)
  && previous.title === passage.title && previous.publisher === passage.publisher && previous.publicationYear === passage.publicationYear;

const prismaPassage = (row: { id: string; version: number; passageJson: Prisma.JsonValue }): SpeakingPassage =>
  ({ ...(row.passageJson as SpeakingPassageInput), id: row.id, version: row.version });

const prismaReadingReview = (row: { revision: number; createdAt: Date; reviewJson: Prisma.JsonValue }): SpeakingReadingReview =>
  ({ ...(row.reviewJson as Omit<SpeakingReadingReview, "revision" | "createdAt">), revision: row.revision, createdAt: row.createdAt.toISOString() });

const canAppendReadingReview = (previous: SpeakingReadingReview | undefined, input: SpeakingReadingReviewInput) =>
  (previous?.revision ?? 0) === input.expectedRevision &&
  (input.status === "reopened" ? previous?.status === "confirmed" : previous?.status !== "confirmed");

const newReadingReview = ({ expectedRevision, ...input }: SpeakingReadingReviewInput, createdAt: string): SpeakingReadingReview =>
  ({ ...input, revision: expectedRevision + 1, createdAt });

export const snapshotActivity = (activity: SpeakingActivity): SpeakingActivitySnapshot => ({
  title: activity.title,
  scenario: activity.scenario,
  aiRole: activity.aiRole,
  studentRole: activity.studentRole,
  level: activity.level,
  difficulty: activity.difficulty,
  nativeLanguage: activity.nativeLanguage,
  durationSeconds: activity.durationSeconds,
  identifierMode: activity.identifierMode,
  mode: activity.mode,
  supportSettings: { ...resolveSpeakingSupportSettings(activity.supportSettings) },
  targetExpressions: [...activity.targetExpressions],
  rubric: activity.rubric.map((criterion) => ({ ...criterion })),
  ...(activity.scenarioResources ? { scenarioResources: cloneScenarioResources(activity.scenarioResources) } : {}),
  ...(activity.context ? { context: cloneSpeakingContext(activity.context) } : {})
});

const cloneScenarioResources = (resources?: SpeakingScenarioResources) => resources ? ({
  ...resources,
  ...(resources.communicationSkills ? { communicationSkills: [...resources.communicationSkills] } : {}),
  ...(resources.successConditions ? { successConditions: [...resources.successConditions] } : {}),
  ...(resources.suggestedSteps ? { suggestedSteps: [...resources.suggestedSteps] } : {}),
  ...(resources.usefulVocabulary ? { usefulVocabulary: [...resources.usefulVocabulary] } : {}),
  ...(resources.referenceItems ? { referenceItems: resources.referenceItems.map((item) => ({ ...item })) } : {}),
  ...(resources.context ? { context: cloneSpeakingContext(resources.context) } : {})
}) : undefined;

const scenarioResourcesForStorage = (activity: Pick<SpeakingActivity, "scenarioResources" | "context">): SpeakingScenarioResources => ({
  ...(activity.scenarioResources ? cloneScenarioResources(activity.scenarioResources) : {}),
  ...(activity.context ? { context: cloneSpeakingContext(activity.context) } : {})
});

const activityFromSnapshot = (activity: SpeakingActivity, snapshot: SpeakingActivitySnapshot): SpeakingActivity => ({
  ...activity,
  ...snapshot,
  // Sessions created before modes existed are historical speaking tasks, not
  // newly edited practice activities. Keep their neutral legacy behavior.
  mode: snapshot.mode === "practice" || snapshot.mode === "assessment" ? snapshot.mode : "assessment",
  supportSettings: resolveSpeakingSupportSettings(snapshot.supportSettings),
  targetExpressions: [...snapshot.targetExpressions],
  rubric: snapshot.rubric.map((criterion) => ({ ...criterion })),
  ...(snapshot.scenarioResources ? { scenarioResources: cloneScenarioResources(snapshot.scenarioResources) } : { scenarioResources: undefined }),
  // An absent field is meaningful for historical sessions. Explicitly clear
  // the current activity value so a later edit cannot backfill new support.
  ...(snapshot.context ? { context: cloneSpeakingContext(snapshot.context) } : { context: undefined })
});

const cloneActivity = (activity: SpeakingActivity): SpeakingActivity => ({
  ...activity,
  mode: activity.mode ?? "assessment",
  supportSettings: { ...resolveSpeakingSupportSettings(activity.supportSettings) },
  targetExpressions: [...activity.targetExpressions],
  rubric: activity.rubric.map((criterion) => ({ ...criterion })),
  ...(activity.scenarioResources ? { scenarioResources: cloneScenarioResources(activity.scenarioResources) } : {}),
  ...(activity.context ? { context: cloneSpeakingContext(activity.context) } : {})
});

const cloneSession = (session: SpeakingSession): SpeakingSession => ({
  ...(session.reading ? { reading: true } : {}),
  ...(session.readingAssignment ? { readingAssignment: structuredClone(session.readingAssignment) } : {}),
  ...(session.localTranscription ? { localTranscription: true } : {}),
  ...(session.structured ? { structured: true } : {}),
  ...(session.structuredPlan ? { structuredPlan: structuredClone(session.structuredPlan) } : {}),
  ...(session.speakingSetId ? { speakingSetId: session.speakingSetId, speakingSetNameSnapshot: session.speakingSetNameSnapshot, ...(session.speakingSetFocusSnapshot === undefined ? {} : { speakingSetFocusSnapshot: session.speakingSetFocusSnapshot }) } : {}),
  id: session.id,
  activityId: session.activityId,
  joinCode: session.joinCode,
  createdAt: session.createdAt,
  status: session.status,
  ...(session.startedAt ? { startedAt: session.startedAt } : {}),
  ...(session.pausedAt ? { pausedAt: session.pausedAt } : {}),
  ...(session.endedAt ? { endedAt: session.endedAt } : {}),
  expiresAt: session.expiresAt,
  ...(session.revision === undefined ? {} : { revision: session.revision })
});

const cloneSetSummary = (summary: SpeakingSetSummary): SpeakingSetSummary => ({ ...summary });

const historicalSetMemberships = (session: SpeakingSession): SpeakingSetSummary[] =>
  session.speakingSetId ? [{ id: session.speakingSetId, name: session.speakingSetNameSnapshot ?? "Deleted Set", description: "", focus: session.speakingSetFocusSnapshot ?? "", activityCount: 0, createdAt: session.createdAt, updatedAt: session.createdAt }] : [];

const sessionForActivity = (state: InMemorySpeakingState, activityId: string) =>
  [...state.sessions.values()]
    .filter((session) => session.activityId === activityId)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id));

const setMembershipsForActivity = (state: InMemorySpeakingState, teacherId: string, activityId: string) =>
  [...state.sets.values()]
    .filter((set) => set.teacherId === teacherId && set.activityIds.has(activityId))
    .map((set) => cloneSetSummary(set.summary));

const refreshSetSummary = (state: InMemorySpeakingState, set: InMemorySpeakingSet) => {
  const sessions = [...set.activityIds.keys()].flatMap((activityId) => sessionForActivity(state, activityId));
  const lastUsedAt = sessions.sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0]?.createdAt;
  set.summary = {
    ...set.summary,
    activityCount: set.activityIds.size,
    ...(lastUsedAt ? { lastUsedAt } : {})
  };
  if (!lastUsedAt) delete set.summary.lastUsedAt;
  return cloneSetSummary(set.summary);
};

const setDetailFromMemory = (state: InMemorySpeakingState, set: InMemorySpeakingSet): SpeakingSetDetail | undefined => {
  const activities = [...set.activityIds.entries()]
    .map(([activityId, position]) => {
      const activity = state.activities.get(activityId);
      if (!activity) return undefined;
      const sessions = sessionForActivity(state, activityId);
      return {
        activity: cloneActivity(activity),
        position,
        sessionCount: sessions.length,
        ...(sessions[0] ? { lastSessionAt: sessions[0].createdAt } : {})
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((left, right) => left.position - right.position || left.activity.title.localeCompare(right.activity.title));
  refreshSetSummary(state, set);
  return { ...cloneSetSummary(set.summary), activities };
};

const cloneParticipant = (participant: SpeakingParticipant): SpeakingParticipant => ({ ...participant });

const cloneEvaluationJob = (job: SpeakingEvaluationJob): SpeakingEvaluationJob => ({ ...job });

const cloneContextImage = (image: SpeakingContextImageRecord): SpeakingContextImageRecord => ({
  ...image,
  bytes: new Uint8Array(image.bytes)
});

const participantPublic = (participant: StoredSpeakingParticipant): SpeakingParticipant => {
  const { tokenHash: _tokenHash, helpPending: _helpPending, joinRequestId: _joinRequestId, ...publicParticipant } = participant;
  return cloneParticipant(publicParticipant);
};

const normalizeActivityInput = (
  input: SpeakingCreateActivityInput,
  id: string,
  teacherId: string,
  now: string,
  fallback?: Pick<SpeakingActivity, "mode" | "supportSettings">
): SpeakingActivity => {
  const mode = input.mode ?? fallback?.mode ?? "assessment";
  const supportSettings = input.supportSettings
    ? resolveSpeakingSupportSettings(input.supportSettings)
    : fallback?.supportSettings
      ? resolveSpeakingSupportSettings(fallback.supportSettings)
      : recommendedSpeakingSupportSettings(mode);
  return {
  id,
  teacherId,
  title: input.title.trim().slice(0, SPEAKING_LIMITS.title),
  scenario: input.scenario.trim().slice(0, SPEAKING_LIMITS.scenario),
  aiRole: input.aiRole.trim().slice(0, SPEAKING_LIMITS.role),
  studentRole: input.studentRole.trim().slice(0, SPEAKING_LIMITS.role),
  level: input.level,
  difficulty: input.difficulty,
  nativeLanguage: input.nativeLanguage,
  durationSeconds: Math.min(SPEAKING_LIMITS.maxDurationSeconds, Math.max(120, Math.round(input.durationSeconds))),
  status: "ready",
  identifierMode: input.identifierMode,
  mode,
  supportSettings,
  targetExpressions: input.targetExpressions.map((expression) => expression.trim().slice(0, SPEAKING_LIMITS.expression)).filter(Boolean).slice(0, SPEAKING_LIMITS.expressions),
  // Persist the complete teacher configuration. Evaluation filters enabled
  // criteria later, while historical session snapshots retain this exact list.
  rubric: input.rubric.slice(0, SPEAKING_LIMITS.rubricCriteria).map((criterion) => ({ ...criterion })),
  ...(input.scenarioResources ? { scenarioResources: cloneScenarioResources(input.scenarioResources) } : {}),
  ...(input.context ? { context: cloneSpeakingContext(input.context) } : {}),
  createdAt: now,
  updatedAt: now
  };
};

const participantFromInput = (input: {
  id: string;
  activity: SpeakingActivity;
  session: SpeakingSession;
  displayIdentifier?: string;
  tokenHash: string;
  joinRequestId?: string;
}): StoredSpeakingParticipant => ({
  id: input.id,
  activityId: input.activity.id,
  sessionId: input.session.id,
  ...(input.displayIdentifier ? { displayIdentifier: input.displayIdentifier } : {}),
  startedAt: undefined,
  pausedDurationMs: 0,
  status: "joined",
  helpCount: 0,
  tokenHash: input.tokenHash,
  helpPending: false,
  ...(input.joinRequestId ? { joinRequestId: input.joinRequestId } : {})
});

export class InMemorySpeakingRepository implements SpeakingRepository {
  constructor(private readonly state: InMemorySpeakingState = createInMemorySpeakingState()) {}

  async listActivities(teacherId: string) {
    return [...this.state.activities.values()]
      .filter((activity) => activity.teacherId === teacherId)
      .map(cloneActivity);
  }

  async listActivityLibrary(teacherId: string) {
    return [...this.state.activities.values()]
      .filter((activity) => activity.teacherId === teacherId && activity.status !== "archived")
      .map((activity): SpeakingLibraryItem => {
        const sessions = sessionForActivity(this.state, activity.id);
        const latest = sessions[0];
        return {
          activity: cloneActivity(activity),
          sessionCount: sessions.length,
          ...(latest ? { lastSessionAt: latest.createdAt, latestSessionStatus: latest.status } : {}),
          ...(latest && ["ready", "active", "paused"].includes(latest.status) ? { activeSession: cloneSession(latest) } : {}),
          setMemberships: setMembershipsForActivity(this.state, teacherId, activity.id)
        };
      });
  }

  async listReportSummaries(teacherId: string) {
    return [...this.state.activities.values()]
      .filter((activity) => activity.teacherId === teacherId)
      .flatMap((activity): SpeakingReportSummary[] => sessionForActivity(this.state, activity.id).filter((session) => ["ended", "expired"].includes(session.status)).map((session) => {
        const participants = [...this.state.participants.values()].filter((participant) => participant.sessionId === session.id);
        const snapshot = activityFromSnapshot(activity, session.activitySnapshot);
        return {
          activity: { id: activity.id, title: snapshot.title, scenario: snapshot.scenario, rubric: snapshot.rubric.map((criterion) => ({ ...criterion })), mode: snapshot.mode, supportSettings: { ...snapshot.supportSettings } },
          session: cloneSession(session),
          setMemberships: historicalSetMemberships(session),
          participantCount: participants.length,
          completedCount: participants.filter((participant) => participant.status === "completed").length,
          needsReviewCount: participants.filter((participant) => participant.status === "error" || session.evaluations.get(participant.id)?.assessmentStatus === "insufficient_evidence").length
        };
      }));
  }

  async getActivity(id: string) {
    const activity = this.state.activities.get(id);
    return activity ? cloneActivity(activity) : undefined;
  }

  async getOwnedActivity(id: string, teacherId: string) {
    const activity = this.state.activities.get(id);
    return activity && activity.teacherId === teacherId ? cloneActivity(activity) : undefined;
  }

  async createActivity(teacherId: string, input: SpeakingCreateActivityInput, id: string, now: string) {
    const activity = normalizeActivityInput(input, id, teacherId, now);
    this.state.activities.set(id, activity);
    return cloneActivity(activity);
  }

  async updateActivity(teacherId: string, activityId: string, input: SpeakingCreateActivityInput, now: string) {
    const current = this.state.activities.get(activityId);
    if (!current || current.teacherId !== teacherId || current.status === "archived") return undefined;
    const normalized = normalizeActivityInput(input, activityId, teacherId, now, current);
    const activity = { ...normalized, status: current.status, createdAt: current.createdAt };
    this.state.activities.set(activityId, activity);
    return cloneActivity(activity);
  }

  async createContextImage(input: Omit<SpeakingContextImageRecord, "updatedAt" | "deletedAt">) {
    const image: SpeakingContextImageRecord = { ...input, updatedAt: input.createdAt, bytes: new Uint8Array(input.bytes) };
    this.state.contextImages.set(image.id, image);
    return cloneContextImage(image);
  }

  async getContextImage(id: string) {
    const image = this.state.contextImages.get(id);
    return image ? cloneContextImage(image) : undefined;
  }

  async softDeleteContextImage(teacherId: string, id: string, now: string) {
    const image = this.state.contextImages.get(id);
    if (!image || image.teacherId !== teacherId || image.deletedAt) return false;
    image.deletedAt = now;
    image.updatedAt = now;
    return true;
  }

  async archiveActivity(teacherId: string, activityId: string) {
    const activity = this.state.activities.get(activityId);
    if (!activity || activity.teacherId !== teacherId) return false;
    activity.status = "archived";
    activity.updatedAt = new Date().toISOString();
    return true;
  }

  async deleteSession(teacherId: string, sessionId: string) {
    const session = this.state.sessions.get(sessionId);
    const activity = session ? this.state.activities.get(session.activityId) : undefined;
    if (!session || !activity || activity.teacherId !== teacherId || !["ended", "expired"].includes(session.status)) return false;
    for (const participant of [...this.state.participants.values()]) {
      if (participant.sessionId !== sessionId) continue;
      this.state.tokenToParticipant.delete(participant.tokenHash);
      this.state.evaluationJobs.delete(participant.id);
      this.state.participants.delete(participant.id);
    }
    this.state.sessions.delete(sessionId);
    return true;
  }

  async listSets(teacherId: string) {
    return [...this.state.sets.values()]
      .filter((set) => set.teacherId === teacherId)
      .sort((left, right) => right.summary.updatedAt.localeCompare(left.summary.updatedAt))
      .map((set) => refreshSetSummary(this.state, set));
  }

  async getSet(teacherId: string, setId: string) {
    const set = this.state.sets.get(setId);
    return set && set.teacherId === teacherId ? setDetailFromMemory(this.state, set) : undefined;
  }

  async createSet(teacherId: string, input: { name: string; description?: string; focus?: string }, id: string, now: string) {
    const summary: SpeakingSetSummary = { id, name: input.name.trim().slice(0, 120), description: input.description?.trim().slice(0, 500) ?? "", focus: input.focus?.trim().slice(0, 500) ?? "", activityCount: 0, createdAt: now, updatedAt: now };
    this.state.sets.set(id, { teacherId, summary, activityIds: new Map() });
    return cloneSetSummary(summary);
  }

  async updateSet(teacherId: string, setId: string, input: { name?: string; description?: string; focus?: string }, now: string) {
    const set = this.state.sets.get(setId);
    if (!set || set.teacherId !== teacherId) return undefined;
    set.summary = { ...set.summary, ...(input.name === undefined ? {} : { name: input.name.trim().slice(0, 120) }), ...(input.description === undefined ? {} : { description: input.description.trim().slice(0, 500) }), ...(input.focus === undefined ? {} : { focus: input.focus.trim().slice(0, 500) }), updatedAt: now };
    return cloneSetSummary(set.summary);
  }

  async deleteSet(teacherId: string, setId: string) {
    const set = this.state.sets.get(setId);
    if (!set || set.teacherId !== teacherId) return false;
    this.state.sets.delete(setId);
    return true;
  }

  async addSetActivity(teacherId: string, setId: string, activityId: string) {
    const set = this.state.sets.get(setId);
    const activity = this.state.activities.get(activityId);
    if (!set || set.teacherId !== teacherId || !activity || activity.teacherId !== teacherId || activity.status === "archived") return undefined;
    if (!set.activityIds.has(activityId)) set.activityIds.set(activityId, set.activityIds.size);
    set.summary.updatedAt = new Date().toISOString();
    return setDetailFromMemory(this.state, set);
  }

  async removeSetActivity(teacherId: string, setId: string, activityId: string) {
    const set = this.state.sets.get(setId);
    if (!set || set.teacherId !== teacherId) return undefined;
    set.activityIds.delete(activityId);
    [...set.activityIds.entries()].sort((left, right) => left[1] - right[1]).forEach(([id], index) => set.activityIds.set(id, index));
    set.summary.updatedAt = new Date().toISOString();
    return setDetailFromMemory(this.state, set);
  }

  async reorderSetActivities(teacherId: string, setId: string, activityIds: string[]) {
    const set = this.state.sets.get(setId);
    if (!set || set.teacherId !== teacherId) return undefined;
    const current = new Set(set.activityIds.keys());
    if (new Set(activityIds).size !== activityIds.length || activityIds.some((id) => !current.has(id)) || current.size !== activityIds.length) return undefined;
    set.activityIds = new Map(activityIds.map((id, position) => [id, position]));
    set.summary.updatedAt = new Date().toISOString();
    return setDetailFromMemory(this.state, set);
  }

  async isJoinCodeTaken(joinCode: string) {
    return [...this.state.sessions.values()].some((session) => session.joinCode === joinCode);
  }

  async createSession(input: Parameters<SpeakingRepository["createSession"]>[0]) {
    const session: InMemorySession = {
      id: input.id,
      ...(input.readingAssignment ? { reading: true, readingAssignment: structuredClone(input.readingAssignment) } : {}),
      ...(input.localTranscription ? { localTranscription: true } : {}),
      ...(input.structuredPlan ? { structured: true, structuredPlan: structuredClone(input.structuredPlan) } : {}),
      ...(input.speakingSetId ? { speakingSetId: input.speakingSetId, speakingSetNameSnapshot: input.speakingSetNameSnapshot, ...(input.speakingSetFocusSnapshot === undefined ? {} : { speakingSetFocusSnapshot: input.speakingSetFocusSnapshot }) } : {}),
      activityId: input.activity.id,
      joinCode: input.joinCode,
      status: "ready",
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
      revision: 0,
      activitySnapshot: snapshotActivity(input.activity),
      turns: [],
      evaluations: new Map()
    };
    this.state.sessions.set(session.id, session);
    return cloneSession(session);
  }

  async listPassages(teacherId: string) {
    const items = [...(this.state.passages.get(teacherId)?.values() ?? [])];
    return structuredClone([...new Map(items.map((item) => [speakingPassageKey(item), item])).values()]);
  }

  async getPassage(teacherId: string, id: string) {
    return structuredClone(this.state.passages.get(teacherId)?.get(id));
  }

  async importPassages(teacherId: string, passages: SpeakingPassageInput[], id: () => string) {
    const catalog = this.state.passages.get(teacherId) ?? new Map<string, SpeakingPassage>();
    const latest = new Map([...catalog.values()].map((item) => [speakingPassageKey(item), item]));
    for (const passage of passages) {
      const previous = latest.get(speakingPassageKey(passage));
      if (samePassage(previous, passage)) continue;
      const item = { ...passage, id: id(), version: (previous?.version ?? 0) + 1 };
      catalog.set(item.id, item);
    }
    this.state.passages.set(teacherId, catalog);
  }

  async listReadingReviews(participantId: string) {
    return structuredClone(this.state.readingReviews.get(participantId) ?? []);
  }

  async appendReadingReview(participantId: string, input: SpeakingReadingReviewInput, now: string) {
    const history = this.state.readingReviews.get(participantId) ?? [];
    if (!canAppendReadingReview(history.at(-1), input)) return undefined;
    const review = newReadingReview(input, now);
    this.state.readingReviews.set(participantId, [...history, review]);
    return structuredClone(review);
  }

  async getSessionState(id: string) {
    const session = this.state.sessions.get(id);
    return session ? cloneSession(session) : undefined;
  }

  async getSession(id: string) {
    const session = this.state.sessions.get(id);
    const activity = session ? this.state.activities.get(session.activityId) : undefined;
    if (!session || !activity) return undefined;
    return { session: cloneSession(session), activity: activityFromSnapshot(cloneActivity(activity), session.activitySnapshot) };
  }

  async findJoinableSession(joinCode: string, now: string) {
    const session = [...this.state.sessions.values()].find((candidate) => candidate.joinCode === joinCode);
    if (!session || Date.parse(session.expiresAt) <= Date.parse(now) || !["ready", "active"].includes(session.status)) return undefined;
    return this.getSession(session.id);
  }

  async listSessions(activityId: string, teacherId: string) {
    const activity = this.state.activities.get(activityId);
    if (!activity || activity.teacherId !== teacherId) return [];
    return [...this.state.sessions.values()]
      .filter((session) => session.activityId === activityId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
      .map(cloneSession);
  }

  async createParticipant(input: { id: string; activity: SpeakingActivity; session: SpeakingSession; displayIdentifier?: string; tokenHash: string; joinRequestId?: string; maxParticipants?: number }) {
    const existing = [...this.state.participants.values()].filter((participant) => participant.sessionId === input.session.id);
    if (input.joinRequestId && existing.some((participant) => participant.joinRequestId === input.joinRequestId)) throw new SpeakingParticipantAdmissionError("duplicate");
    if (input.maxParticipants !== undefined && existing.length >= input.maxParticipants) throw new SpeakingParticipantAdmissionError("full");
    const participant = participantFromInput(input);
    this.state.participants.set(participant.id, participant);
    this.state.tokenToParticipant.set(participant.tokenHash, participant.id);
    const session = this.state.sessions.get(input.session.id);
    if (session) session.revision = (session.revision ?? 0) + 1;
    return participantPublic(participant);
  }

  async findParticipantByJoinRequest(sessionId: string, joinRequestId: string) {
    const participant = [...this.state.participants.values()].find((candidate) => candidate.sessionId === sessionId && candidate.joinRequestId === joinRequestId);
    return participant ? participantPublic(participant) : undefined;
  }

  async countParticipants(sessionId: string) {
    return [...this.state.participants.values()].filter((participant) => participant.sessionId === sessionId).length;
  }

  async listRoster(sessionId: string) {
    return [...this.state.participants.values()]
      .filter((participant) => participant.sessionId === sessionId)
      .sort((left, right) => left.id.localeCompare(right.id))
      .map((participant) => {
        const session = this.state.sessions.get(sessionId);
        const latestTurn = session?.turns
          .filter((turn) => turn.participantId === participant.id)
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
        const job = this.state.evaluationJobs.get(participant.id);
        return {
          participant: participantPublic(participant),
          evaluationJob: job && cloneEvaluationJob(job),
          ...(latestTurn ? { latestActivityAt: latestTurn.createdAt, latestTurnSpeaker: latestTurn.speaker } : participant.lastSeenAt ? { latestActivityAt: participant.lastSeenAt } : {})
        };
      });
  }

  async getParticipant(id: string) {
    const participant = this.state.participants.get(id);
    return participant ? { ...participant } : undefined;
  }

  async getParticipantAccessByTokenHash(tokenHash: string) {
    const participantId = this.state.tokenToParticipant.get(tokenHash);
    const participant = participantId ? this.state.participants.get(participantId) : undefined;
    if (!participant) return undefined;
    const access = await this.getSession(participant.sessionId!);
    return access ? { ...access, participant: { ...participant } } : undefined;
  }

  async startParticipant(participantId: string, startedAt: string) {
    const participant = this.state.participants.get(participantId);
    if (!participant) return undefined;
    const hadStartedAt = Boolean(participant.startedAt);
    const previousStatus = participant.status;
    if (!participant.startedAt) participant.startedAt = startedAt;
    if (participant.status === "joined") participant.status = "in_progress";
    const session = participant.sessionId ? this.state.sessions.get(participant.sessionId) : undefined;
    if (session && (!hadStartedAt || previousStatus !== participant.status)) session.revision = (session.revision ?? 0) + 1;
    return participantPublic(participant);
  }

  async markParticipantReady(participantId: string, readyAt: string) {
    return this.updateParticipant(participantId, { readyAt });
  }

  async touchParticipant(participantId: string, lastSeenAt: string) {
    const participant = this.state.participants.get(participantId);
    if (!participant) return undefined;
    participant.lastSeenAt = lastSeenAt;
    return participantPublic(participant);
  }

  async updateParticipant(participantId: string, patch: Parameters<SpeakingRepository["updateParticipant"]>[1]) {
    const participant = this.state.participants.get(participantId);
    if (!participant) return undefined;
    Object.assign(participant, patch);
    const session = participant.sessionId ? this.state.sessions.get(participant.sessionId) : undefined;
    if (session && Object.keys(patch).some((key) => key !== "lastSeenAt")) session.revision = (session.revision ?? 0) + 1;
    return participantPublic(participant);
  }

  async updateSession(sessionId: string, patch: { status?: SpeakingSessionStatus; startedAt?: string | null; pausedAt?: string | null; endedAt?: string | null }) {
    const session = this.state.sessions.get(sessionId);
    if (!session) return undefined;
    Object.assign(session, patch);
    session.revision = (session.revision ?? 0) + 1;
    return cloneSession(session);
  }

  async finalizeSessionPause(sessionId: string, pausedUntil: string) {
    const session = this.state.sessions.get(sessionId);
    if (!session) return undefined;
    if (session.pausedAt) {
      const pauseStartedAtMs = Date.parse(session.pausedAt);
      const pauseEndedAtMs = Date.parse(pausedUntil);
      if (Number.isFinite(pauseStartedAtMs) && Number.isFinite(pauseEndedAtMs)) {
        for (const participant of this.state.participants.values()) {
          if (participant.sessionId !== sessionId || !participant.startedAt) continue;
          const participantStartedAtMs = Date.parse(participant.startedAt);
          const participantFinishedAtMs = participant.finishedAt ? Date.parse(participant.finishedAt) : pauseEndedAtMs;
          const overlapStartedAtMs = Math.max(pauseStartedAtMs, participantStartedAtMs);
          const overlapEndedAtMs = Math.min(pauseEndedAtMs, participantFinishedAtMs);
          const pausedDurationMs = Math.max(0, overlapEndedAtMs - overlapStartedAtMs);
          if (pausedDurationMs > 0) participant.pausedDurationMs = (participant.pausedDurationMs ?? 0) + pausedDurationMs;
        }
      }
      session.pausedAt = undefined;
      session.revision = (session.revision ?? 0) + 1;
    }
    return cloneSession(session);
  }

  async listTurns(participantId: string) {
    const participant = this.state.participants.get(participantId);
    const session = participant ? this.state.sessions.get(participant.sessionId!) : undefined;
    return session ? session.turns.filter((turn) => turn.participantId === participantId).map((turn) => ({ ...turn })) : [];
  }

  async findTurnPair(participantId: string, requestId: string) {
    const turns = await this.listTurns(participantId);
    return turnPairForRequest(turns, requestId);
  }

  async appendTurn(input: Omit<SpeakingTurn, "id"> & { id: string; requestId?: string; sessionId?: string }) {
    const participant = this.state.participants.get(input.participantId);
    const session = participant ? this.state.sessions.get(participant.sessionId!) : undefined;
    if (!session) throw new Error("Speaking participant session not found.");
    const turn = { ...input };
    const existing = session.turns.find((candidate) =>
      candidate.id === turn.id || (turn.requestId && candidate.requestId === turn.requestId && candidate.speaker === turn.speaker)
    );
    if (existing) return { ...existing };
    session.turns.push(turn);
    session.revision = (session.revision ?? 0) + 1;
    return { ...turn };
  }

  async saveEvaluation(participantId: string, evaluation: SpeakingEvaluation) {
    const participant = this.state.participants.get(participantId);
    const session = participant ? this.state.sessions.get(participant.sessionId!) : undefined;
    if (!participant || !session) throw new Error("Speaking participant session not found.");
    session.evaluations.set(participantId, { ...evaluation });
    session.revision = (session.revision ?? 0) + 1;
    return { ...evaluation };
  }

  async getEvaluationJob(participantId: string) {
    const job = this.state.evaluationJobs.get(participantId);
    return job ? cloneEvaluationJob(job) : undefined;
  }

  async upsertEvaluationJob(participantId: string, input: { id: string; queuedAt: string; updatedAt: string; status?: SpeakingEvaluationJobStatus; attempt?: number; retryable?: boolean; nextRetryAt?: string | null }) {
    const existing = this.state.evaluationJobs.get(participantId);
    if (existing && existing.status !== "failed") return cloneEvaluationJob(existing);
    const job: SpeakingEvaluationJob = existing
      ? { ...existing, ...(input.status ? { status: input.status } : {}), ...(input.attempt === undefined ? {} : { attempt: input.attempt }), ...(input.retryable === undefined ? {} : { retryable: input.retryable }), ...(input.nextRetryAt === undefined ? {} : input.nextRetryAt ? { nextRetryAt: input.nextRetryAt } : { nextRetryAt: undefined }), updatedAt: input.updatedAt, ...(input.status === "queued" ? { queuedAt: input.queuedAt, startedAt: undefined, finishedAt: undefined, leaseUntil: undefined, lastErrorCode: undefined, retryable: false, nextRetryAt: undefined } : {}) }
      : { id: input.id, participantId, status: input.status ?? "queued", attempt: input.attempt ?? 0, queuedAt: input.queuedAt, ...(input.retryable === undefined ? {} : { retryable: input.retryable }), ...(input.nextRetryAt ? { nextRetryAt: input.nextRetryAt } : {}), updatedAt: input.updatedAt };
    this.state.evaluationJobs.set(participantId, job);
    return cloneEvaluationJob(job);
  }

  async claimEvaluationJob(participantId: string, startedAt: string, leaseUntil: string) {
    const job = this.state.evaluationJobs.get(participantId);
    if (!job) return undefined;
    const nowMs = Date.parse(startedAt);
    const leaseMs = job.leaseUntil ? Date.parse(job.leaseUntil) : Number.NaN;
    const retryAtMs = job.nextRetryAt ? Date.parse(job.nextRetryAt) : Number.NaN;
    const retryReady = job.status === "retrying" && (!Number.isFinite(retryAtMs) || retryAtMs <= nowMs);
    if (job.status !== "queued" && !retryReady && !(job.status === "running" && (!Number.isFinite(leaseMs) || leaseMs <= nowMs))) return undefined;
    if (job.attempt >= SPEAKING_EVALUATION_MAX_ATTEMPTS) {
      job.status = "failed";
      job.finishedAt = startedAt;
      job.updatedAt = startedAt;
      job.leaseUntil = undefined;
      job.nextRetryAt = undefined;
      job.retryable = false;
      job.lastErrorCode = "attempts_exhausted";
      await this.updateParticipant(participantId, { status: "error", helpPending: false });
      return undefined;
    }
    job.status = "running";
    job.attempt += 1;
    job.startedAt = startedAt;
    job.leaseUntil = leaseUntil;
    job.nextRetryAt = undefined;
    job.updatedAt = startedAt;
    const participant = this.state.participants.get(participantId);
    await this.updateParticipant(participantId, { status: "evaluating", finishedAt: participant?.finishedAt ?? startedAt });
    return cloneEvaluationJob(job);
  }

  async settleEvaluationJob(participantId: string, attempt: number, now: string, outcome: { evaluation?: SpeakingEvaluation; errorCode?: string; retryable?: boolean; nextRetryAt?: string | null }) {
    const job = this.state.evaluationJobs.get(participantId);
    if (!job || job.status !== "running" || job.attempt !== attempt) return false;
    const retrying = !outcome.evaluation && outcome.retryable === true && Boolean(outcome.nextRetryAt);
    job.status = outcome.evaluation ? "completed" : retrying ? "retrying" : "failed";
    if (retrying) {
      job.finishedAt = undefined;
      job.queuedAt = outcome.nextRetryAt!;
    }
    else job.finishedAt = now;
    job.leaseUntil = undefined;
    job.retryable = outcome.retryable === true;
    job.nextRetryAt = retrying ? outcome.nextRetryAt ?? undefined : undefined;
    job.updatedAt = now;
    job.lastErrorCode = outcome.errorCode;
    if (outcome.evaluation) await this.saveEvaluation(participantId, outcome.evaluation);
    await this.updateParticipant(participantId, { status: outcome.evaluation ? "completed" : retrying ? "evaluating" : "error", helpPending: false });
    return true;
  }

  async recoverableEvaluationParticipants(now: string, structuredOnly = false) {
    const nowMs = Date.parse(now);
    const eligible = [...this.state.evaluationJobs.values()].filter((job) => {
      if (!structuredOnly) return true;
      const sessionId = this.state.participants.get(job.participantId)?.sessionId;
      const session = sessionId ? this.state.sessions.get(sessionId) : undefined;
      return !!(session?.structuredPlan || session?.readingAssignment);
    });
    return eligible.filter((job) => job.status === "queued" || job.status === "failed" && job.lastErrorCode === SPEAKING_GEMINI_SCHEMA_RECOVERY_CODE || job.status === "retrying" && (!job.nextRetryAt || !Number.isFinite(Date.parse(job.nextRetryAt)) || Date.parse(job.nextRetryAt) <= nowMs) || job.status === "running" && (!job.leaseUntil || Date.parse(job.leaseUntil) <= nowMs)).slice(0, 100).map((job) => job.participantId);
  }

  async updateEvaluationJob(participantId: string, patch: { status?: SpeakingEvaluationJobStatus; startedAt?: string | null; finishedAt?: string | null; leaseUntil?: string | null; lastErrorCode?: string | null; retryable?: boolean; nextRetryAt?: string | null; updatedAt: string }) {
    const job = this.state.evaluationJobs.get(participantId);
    if (!job) return undefined;
    if (patch.status !== undefined) job.status = patch.status;
    if (patch.startedAt !== undefined) job.startedAt = patch.startedAt ?? undefined;
    if (patch.finishedAt !== undefined) job.finishedAt = patch.finishedAt ?? undefined;
    if (patch.leaseUntil !== undefined) job.leaseUntil = patch.leaseUntil ?? undefined;
    if (patch.lastErrorCode !== undefined) job.lastErrorCode = patch.lastErrorCode ?? undefined;
    if (patch.retryable !== undefined) job.retryable = patch.retryable;
    if (patch.nextRetryAt !== undefined) job.nextRetryAt = patch.nextRetryAt ?? undefined;
    job.updatedAt = patch.updatedAt;
    return cloneEvaluationJob(job);
  }

  async getResult(participantId: string) {
    const participant = this.state.participants.get(participantId);
    const session = participant ? this.state.sessions.get(participant.sessionId!) : undefined;
    const activity = session ? this.state.activities.get(session.activityId) : undefined;
    if (!participant || !session || !activity) return undefined;
    const evaluation = session.evaluations.get(participantId);
    return {
      session: cloneSession(session),
      participant: participantPublic(participant),
      activity: activityFromSnapshot(cloneActivity(activity), session.activitySnapshot),
      turns: session.turns.filter((turn) => turn.participantId === participantId).map((turn) => ({ ...turn })),
      ...(evaluation ? { evaluation: { ...evaluation } } : {})
    };
  }

  async listResults(activityId: string, sessionId: string, teacherId: string) {
    const activity = this.state.activities.get(activityId);
    const session = this.state.sessions.get(sessionId);
    if (!activity || activity.teacherId !== teacherId || !session || session.activityId !== activityId) return [];
    const sessionActivity = activityFromSnapshot(cloneActivity(activity), session.activitySnapshot);
    return [...this.state.participants.values()]
      .filter((participant) => participant.sessionId === sessionId)
      .map((participant) => {
        const turns = session.turns.filter((turn) => turn.participantId === participant.id).map((turn) => ({ ...turn }));
        const evaluation = session.evaluations.get(participant.id);
        const overallScore = session.reading ? undefined : speakingOverallScore(evaluation);
        const readingReviewStatus = this.state.readingReviews.get(participant.id)?.at(-1)?.status;
        return { session: cloneSession(session), participant: participantPublic(participant), activity: sessionActivity, turns, readingReviewStatus, ...(evaluation ? { evaluation } : {}), ...(overallScore === undefined ? {} : { overallScore }) };
      });
  }
}

type PrismaActivity = Prisma.SpeakingActivityGetPayload<{ include: { rubric: { orderBy: { position: "asc" } } } }>;
type PrismaSession = Prisma.SpeakingSessionGetPayload<{ include: { activity: { include: { rubric: { orderBy: { position: "asc" } } } } } }>;
type PrismaParticipantResult = Prisma.SpeakingParticipantGetPayload<{
  include: {
    session: { include: { activity: { include: { rubric: { orderBy: { position: "asc" } } } } } };
    turns: true;
    evaluation: true;
  };
}>;
type PrismaContextImage = Prisma.SpeakingContextImageGetPayload<Prisma.SpeakingContextImageDefaultArgs>;

const rubricFromJson = (value: Prisma.JsonValue): SpeakingRubricCriterion[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const candidate = item as Record<string, unknown>;
    if (typeof candidate.id !== "string" || typeof candidate.name !== "string" || typeof candidate.description !== "string") return [];
    return [{ id: candidate.id, name: candidate.name, description: candidate.description, enabled: candidate.enabled !== false }];
  });
};

const stringArrayFromJson = (value: Prisma.JsonValue): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const objectFromJson = (value: Prisma.JsonValue): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

const supportSettingsFromJson = (value: Prisma.JsonValue) => {
  const source = objectFromJson(value);
  return resolveSpeakingSupportSettings({
    ...(typeof source.showTargetExpressions === "boolean" ? { showTargetExpressions: source.showTargetExpressions } : {}),
    ...(typeof source.showContext === "boolean" ? { showContext: source.showContext } : {}),
    ...(typeof source.showTranscript === "boolean" ? { showTranscript: source.showTranscript } : {}),
    ...(typeof source.allowReplay === "boolean" ? { allowReplay: source.allowReplay } : {}),
    ...(typeof source.allowHelp === "boolean" ? { allowHelp: source.allowHelp } : {})
  });
};

const scenarioResourcesFromJson = (value: Prisma.JsonValue): SpeakingScenarioResources | undefined => {
  const source = objectFromJson(value);
  const contextSource = objectFromJson((source.context ?? {}) as Prisma.JsonValue);
  const context: SpeakingContext | undefined = Object.keys(contextSource).length
    ? {
      ...(typeof contextSource.assetId === "string" ? { assetId: contextSource.assetId } : {}),
      ...(typeof contextSource.title === "string" ? { title: contextSource.title } : {}),
      ...(typeof contextSource.description === "string" ? { description: contextSource.description } : {}),
      ...(typeof contextSource.imageUrl === "string" ? { imageUrl: contextSource.imageUrl } : {}),
      ...(typeof contextSource.alt === "string" ? { alt: contextSource.alt } : {}),
      ...(typeof contextSource.type === "string" && ["map", "menu", "subway", "timetable", "chart", "photo", "other"].includes(contextSource.type) ? { type: contextSource.type as SpeakingContext["type"] } : {})
    }
    : undefined;
  const communicationSkills = Array.isArray(source.communicationSkills) ? source.communicationSkills.filter((item): item is string => typeof item === "string") : undefined;
  const successConditions = Array.isArray(source.successConditions) ? source.successConditions.filter((item): item is string => typeof item === "string") : undefined;
  const suggestedSteps = Array.isArray(source.suggestedSteps) ? source.suggestedSteps.filter((item): item is string => typeof item === "string") : undefined;
  const usefulVocabulary = Array.isArray(source.usefulVocabulary) ? source.usefulVocabulary.filter((item): item is string => typeof item === "string") : undefined;
  const referenceItems = Array.isArray(source.referenceItems)
    ? source.referenceItems.flatMap((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return [];
      const candidate = item as Record<string, unknown>;
      return typeof candidate.label === "string" ? [{ label: candidate.label, ...(typeof candidate.detail === "string" ? { detail: candidate.detail } : {}) }] : [];
    })
    : undefined;
  const libraryCollection = source.libraryCollection === "school-english" || source.libraryCollection === "workplace-english"
    ? source.libraryCollection
    : undefined;
  const categoryId = typeof source.categoryId === "string" && SPEAKING_LIBRARY_CATEGORY_IDS.includes(source.categoryId as (typeof SPEAKING_LIBRARY_CATEGORY_IDS)[number])
    ? source.categoryId as (typeof SPEAKING_LIBRARY_CATEGORY_IDS)[number]
    : undefined;
  const resources: SpeakingScenarioResources = {
    ...(libraryCollection ? { libraryCollection } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(typeof source.category === "string" ? { category: source.category } : {}),
    ...(communicationSkills ? { communicationSkills } : {}),
    ...(typeof source.aiContext === "string" ? { aiContext: source.aiContext } : {}),
    ...(typeof source.possibleComplication === "string" ? { possibleComplication: source.possibleComplication } : {}),
    ...(successConditions ? { successConditions } : {}),
    ...(typeof source.builtIn === "boolean" ? { builtIn: source.builtIn } : {}),
    ...(typeof source.sourceTemplateId === "string" ? { sourceTemplateId: source.sourceTemplateId } : {}),
    ...(typeof source.openingLine === "string" ? { openingLine: source.openingLine } : {}),
    ...(typeof source.studentGoal === "string" ? { studentGoal: source.studentGoal } : {}),
    ...(typeof source.teacherFocus === "string" ? { teacherFocus: source.teacherFocus } : {}),
    ...(suggestedSteps ? { suggestedSteps } : {}),
    ...(usefulVocabulary ? { usefulVocabulary } : {}),
    ...(referenceItems ? { referenceItems } : {}),
    ...(typeof source.imageSrc === "string" ? { imageSrc: source.imageSrc } : {}),
    ...(typeof source.imageAlt === "string" ? { imageAlt: source.imageAlt } : {}),
    ...(typeof source.sceneBackground === "string" ? { sceneBackground: source.sceneBackground } : {}),
    ...(context ? { context } : {})
  };
  return Object.keys(resources).length ? resources : undefined;
};

const snapshotFromJson = (value: Prisma.JsonValue, activity: SpeakingActivity): SpeakingActivitySnapshot => {
  const source = objectFromJson(value);
  const context = scenarioResourcesFromJson({ context: source.context } as Prisma.JsonValue)?.context;
  return {
    title: typeof source.title === "string" ? source.title : activity.title,
    scenario: typeof source.scenario === "string" ? source.scenario : activity.scenario,
    aiRole: typeof source.aiRole === "string" ? source.aiRole : activity.aiRole,
    studentRole: typeof source.studentRole === "string" ? source.studentRole : activity.studentRole,
    level: source.level === "beginner" || source.level === "elementary" || source.level === "lower_intermediate" || source.level === "intermediate" ? source.level : activity.level,
    difficulty: source.difficulty === "easy" || source.difficulty === "normal" || source.difficulty === "challenge" ? source.difficulty : activity.difficulty,
    nativeLanguage: source.nativeLanguage === "en" ? "en" : "ja",
    durationSeconds: typeof source.durationSeconds === "number" ? source.durationSeconds : activity.durationSeconds,
    identifierMode: source.identifierMode === "anonymous" || source.identifierMode === "student_number" ? source.identifierMode : "nickname",
    mode: source.mode === "practice" || source.mode === "assessment" ? source.mode : "assessment",
    supportSettings: supportSettingsFromJson((source.supportSettings ?? {}) as Prisma.JsonValue),
    targetExpressions: stringArrayFromJson((source.targetExpressions ?? activity.targetExpressions) as Prisma.JsonValue),
    rubric: rubricFromJson((source.rubric ?? activity.rubric) as Prisma.JsonValue),
    ...(scenarioResourcesFromJson((source.scenarioResources ?? {}) as Prisma.JsonValue) ? { scenarioResources: scenarioResourcesFromJson((source.scenarioResources ?? {}) as Prisma.JsonValue) } : {}),
    ...(context ? { context } : {})
  };
};

const toActivity = (row: PrismaActivity): SpeakingActivity => {
  const scenarioResources = scenarioResourcesFromJson(row.scenarioResourcesJson);
  return {
    id: row.id,
    teacherId: row.teacherId,
    title: row.title,
    scenario: row.scenario,
    aiRole: row.aiRole,
    studentRole: row.studentRole,
    level: row.level as SpeakingActivity["level"],
    difficulty: row.difficulty,
    nativeLanguage: row.nativeLanguage,
    durationSeconds: row.durationSeconds,
    status: row.status === "archived" ? "archived" : row.status === "draft" ? "draft" : "ready",
    identifierMode: row.identifierMode,
    mode: row.mode === "practice" ? "practice" : "assessment",
    supportSettings: supportSettingsFromJson(row.supportSettingsJson),
    targetExpressions: stringArrayFromJson(row.targetExpressionsJson),
    rubric: row.rubric.map((criterion) => ({ id: criterion.criterionId, name: criterion.name, description: criterion.description, enabled: criterion.enabled })),
    ...(scenarioResources ? { scenarioResources } : {}),
    ...(scenarioResources?.context ? { context: cloneSpeakingContext(scenarioResources.context) } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
};

const toContextImage = (row: PrismaContextImage): SpeakingContextImageRecord => ({
  id: row.id,
  teacherId: row.teacherId,
  mimeType: row.mimeType,
  bytes: new Uint8Array(row.bytes),
  byteLength: row.byteLength,
  width: row.width,
  height: row.height,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  ...(row.deletedAt ? { deletedAt: row.deletedAt.toISOString() } : {})
});

const readStructuredPlan = (value: Prisma.JsonValue | undefined): Pick<SpeakingSession, "structured" | "structuredPlan"> => {
  if (value == null) return {};
  const result = SpeakingStructuredPlanSchema.safeParse(value);
  return result.success ? { structured: true, structuredPlan: result.data } : { structured: true };
};

const readReadingAssignment = (value: Prisma.JsonValue | undefined): Pick<SpeakingSession, "reading" | "readingAssignment"> => {
  if (value == null) return {};
  const result = SpeakingReadingAssignmentSchema.safeParse(value);
  return result.success ? { reading: true, readingAssignment: result.data } : { reading: true };
};

const toSession = (row: Pick<PrismaSession, "id" | "activityId" | "joinCode" | "status" | "createdAt" | "startedAt" | "pausedAt" | "endedAt" | "expiresAt" | "revision"> & Partial<Pick<PrismaSession, "speakingSetId" | "speakingSetNameSnapshot" | "speakingSetFocusSnapshot" | "localTranscription" | "structuredPlanJson" | "readingAssignmentJson">>): SpeakingSession => ({
  ...readStructuredPlan(row.structuredPlanJson),
  ...readReadingAssignment(row.readingAssignmentJson),
  ...(row.localTranscription ? { localTranscription: true } : {}),
  ...(row.speakingSetId ? { speakingSetId: row.speakingSetId, speakingSetNameSnapshot: row.speakingSetNameSnapshot ?? undefined, ...(row.speakingSetFocusSnapshot === null || row.speakingSetFocusSnapshot === undefined ? {} : { speakingSetFocusSnapshot: row.speakingSetFocusSnapshot }) } : {}),
  id: row.id,
  activityId: row.activityId,
  joinCode: row.joinCode,
  status: row.status === "completed" ? "ended" : row.status,
  createdAt: row.createdAt.toISOString(),
  ...(row.startedAt ? { startedAt: row.startedAt.toISOString() } : {}),
  ...(row.pausedAt ? { pausedAt: row.pausedAt.toISOString() } : {}),
  ...(row.endedAt ? { endedAt: row.endedAt.toISOString() } : {}),
  expiresAt: row.expiresAt.toISOString(),
  revision: row.revision
});

const toParticipant = (row: { id: string; activityId: string; sessionId: string; displayIdentifier: string | null; startedAt: Date | null; finishedAt: Date | null; readyAt?: Date | null; lastSeenAt?: Date | null; pausedDurationMs: number; status: string; helpCount: number; localSpeechReadiness?: SpeakingLocalSpeechReadiness | null }): SpeakingParticipant => ({
  id: row.id,
  activityId: row.activityId,
  sessionId: row.sessionId,
  ...(row.displayIdentifier ? { displayIdentifier: row.displayIdentifier } : {}),
  ...(row.startedAt ? { startedAt: row.startedAt.toISOString() } : {}),
  ...(row.finishedAt ? { finishedAt: row.finishedAt.toISOString() } : {}),
  ...(row.readyAt ? { readyAt: row.readyAt.toISOString() } : {}),
  ...(row.localSpeechReadiness ? { localSpeechReadiness: row.localSpeechReadiness } : {}),
  ...(row.lastSeenAt ? { lastSeenAt: row.lastSeenAt.toISOString() } : {}),
  pausedDurationMs: Math.max(0, row.pausedDurationMs ?? 0),
  status: row.status as SpeakingParticipant["status"],
  helpCount: row.helpCount
});

const toTurn = (row: { id: string; participantId: string; speaker: string; text: string; createdAt: Date; audioDurationMs: number | null; responseTimeMs: number | null; usedHelp: boolean; transcriptionConfidence: number | null; requestId?: string | null; clientTranscribed?: boolean; transcriptionUncertain?: boolean }): SpeakingTurn => ({
  id: row.id,
  participantId: row.participantId,
  speaker: row.speaker as SpeakingTurn["speaker"],
  text: row.text,
  createdAt: row.createdAt.toISOString(),
  ...(row.audioDurationMs === null ? {} : { audioDurationMs: row.audioDurationMs }),
  ...(row.responseTimeMs === null ? {} : { responseTimeMs: row.responseTimeMs }),
  ...(row.usedHelp ? { usedHelp: true } : {}),
  ...(row.clientTranscribed ? { clientTranscribed: true } : {}),
  ...(row.transcriptionUncertain ? { transcriptionUncertain: true } : {}),
  ...(row.transcriptionConfidence === null ? {} : { transcriptionConfidence: row.transcriptionConfidence }),
  ...(row.requestId ? { requestId: row.requestId } : {})
});

const toEvaluationJob = (row: PrismaSpeakingEvaluationJob): SpeakingEvaluationJob => ({
  id: row.id,
  participantId: row.participantId,
  status: row.status,
  attempt: row.attempt,
  queuedAt: row.queuedAt.toISOString(),
  ...(row.startedAt ? { startedAt: row.startedAt.toISOString() } : {}),
  ...(row.finishedAt ? { finishedAt: row.finishedAt.toISOString() } : {}),
  ...(row.leaseUntil ? { leaseUntil: row.leaseUntil.toISOString() } : {}),
  ...(row.lastErrorCode ? { lastErrorCode: row.lastErrorCode } : {}),
  retryable: row.retryable,
  ...(row.nextRetryAt ? { nextRetryAt: row.nextRetryAt.toISOString() } : {}),
  updatedAt: row.updatedAt.toISOString()
});

const toEvaluation = (row: { participantId: string; language: string; scoresJson: Prisma.JsonValue; evidenceJson: Prisma.JsonValue; strengthsJson: Prisma.JsonValue; improvementsJson: Prisma.JsonValue; usefulEnglishJson: Prisma.JsonValue; metadataJson?: Prisma.JsonValue; overallMessage: string; createdAt: Date }): SpeakingEvaluation => {
  const metadata = objectFromJson(row.metadataJson ?? {});
  const goalCompletion = metadata.goalCompletion && typeof metadata.goalCompletion === "object" && !Array.isArray(metadata.goalCompletion)
    ? metadata.goalCompletion as SpeakingEvaluation["goalCompletion"]
    : undefined;
  const assessmentStatus = metadata.assessmentStatus === "scored" || metadata.assessmentStatus === "insufficient_evidence"
    ? metadata.assessmentStatus
    : Object.values(objectFromJson(row.scoresJson)).some((value) => typeof value === "number") ? "scored" : "insufficient_evidence";
  return {
  participantId: row.participantId,
  language: row.language as SpeakingEvaluation["language"],
  assessmentStatus,
  ...(typeof metadata.notScoredReason === "string" ? { notScoredReason: metadata.notScoredReason } : {}),
  scores: Object.fromEntries(Object.entries(objectFromJson(row.scoresJson)).map(([key, value]) => [key, typeof value === "number" ? value : null])) as Record<string, number | null>,
  evidence: objectFromJson(row.evidenceJson) as Record<string, string>,
  strengths: Array.isArray(row.strengthsJson) ? row.strengthsJson.filter((item): item is string => typeof item === "string") : [],
  improvements: Array.isArray(row.improvementsJson) ? row.improvementsJson.filter((item): item is string => typeof item === "string") : [],
  usefulEnglish: Array.isArray(row.usefulEnglishJson) ? row.usefulEnglishJson.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const candidate = item as Record<string, unknown>;
    return typeof candidate.said === "string" && typeof candidate.try === "string" ? [{ said: candidate.said, try: candidate.try, ...(typeof candidate.sourceTurnId === "string" ? { sourceTurnId: candidate.sourceTurnId } : {}) }] : [];
  }) : [],
  ...(goalCompletion ? { goalCompletion } : {}),
  ...(metadata.assessmentEvidence && typeof metadata.assessmentEvidence === "object" && (metadata.assessmentEvidence as { version?: number }).version === 1
    ? { assessmentEvidence: metadata.assessmentEvidence as SpeakingEvaluation["assessmentEvidence"] } : {}),
  overallMessage: row.overallMessage,
  createdAt: row.createdAt.toISOString()
  };
};

const activityInclude = { rubric: { orderBy: { position: "asc" as const } } } as const;
const sessionInclude = { activity: { include: activityInclude } } as const;
const setInclude = {
  activities: {
    orderBy: [{ position: "asc" }, { activityId: "asc" }],
    include: {
      activity: {
        include: {
          ...activityInclude,
          sessions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { createdAt: true } }
        }
      }
    }
  }
} satisfies Prisma.SpeakingSetInclude;

const toSetSummary = (row: { id: string; name: string; description: string; focus: string; createdAt: Date; updatedAt: Date }, activityCount: number, lastUsedAt?: Date): SpeakingSetSummary => ({
  id: row.id,
  name: row.name,
  description: row.description,
  focus: row.focus,
  activityCount,
  ...(lastUsedAt ? { lastUsedAt: lastUsedAt.toISOString() } : {}),
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString()
});

export class PrismaSpeakingRepository implements SpeakingRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private async sessionAccess(row: PrismaSession): Promise<SpeakingSessionAccess> {
    const activity = toActivity(row.activity);
    const snapshot = snapshotFromJson(row.activitySnapshotJson, activity);
    return { session: toSession(row), activity: activityFromSnapshot(activity, snapshot) };
  }

  async listActivities(teacherId: string) {
    const rows = await this.prisma.speakingActivity.findMany({ where: { teacherId }, include: activityInclude, orderBy: [{ updatedAt: "desc" }, { id: "desc" }] });
    return rows.map(toActivity);
  }

  async listActivityLibrary(teacherId: string) {
    const rows = await this.prisma.speakingActivity.findMany({
      where: { teacherId, status: { not: "archived" } },
      include: {
        ...activityInclude,
        sessions: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { id: true, activityId: true, joinCode: true, status: true, createdAt: true, startedAt: true, pausedAt: true, endedAt: true, expiresAt: true, revision: true, speakingSetId: true, speakingSetNameSnapshot: true, speakingSetFocusSnapshot: true, localTranscription: true }
        },
        setMemberships: { include: { set: { select: { id: true, name: true, description: true, focus: true, createdAt: true, updatedAt: true } } } }
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }]
    });
    return rows.map((row): SpeakingLibraryItem => {
      const latest = row.sessions[0];
      const setMemberships = row.setMemberships.map((membership) => toSetSummary(membership.set, 0));
      return {
        activity: toActivity(row),
        sessionCount: row.sessions.length,
        ...(latest ? { lastSessionAt: latest.createdAt.toISOString(), latestSessionStatus: latest.status === "completed" ? "ended" : latest.status, ...( ["ready", "active", "paused"].includes(latest.status) ? { activeSession: toSession(latest) } : {}) } : {}),
        setMemberships
      };
    });
  }

  async listReportSummaries(teacherId: string) {
    const rows = await this.prisma.speakingActivity.findMany({
      where: { teacherId },
      include: {
        ...activityInclude,
        sessions: {
          where: { status: { in: ["ended", "expired", "completed"] } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          include: { participants: { select: { status: true, evaluation: { select: { scoresJson: true } } } } }
        },
        setMemberships: { include: { set: { select: { id: true, name: true, description: true, focus: true, createdAt: true, updatedAt: true } } } }
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }]
    });
    return rows.flatMap((row): SpeakingReportSummary[] => row.sessions.map((session) => {
      const setMemberships = historicalSetMemberships(toSession(session));
      const snapshot = snapshotFromJson(session.activitySnapshotJson, toActivity(row));
      return {
        activity: { id: row.id, title: snapshot.title, scenario: snapshot.scenario, rubric: snapshot.rubric, mode: snapshot.mode, supportSettings: { ...snapshot.supportSettings } },
        session: toSession(session),
        setMemberships,
        participantCount: session.participants.length,
        completedCount: session.participants.filter((participant) => participant.status === "completed").length,
        needsReviewCount: session.participants.filter((participant) => participant.status === "error" || (participant.evaluation && !Object.values(objectFromJson(participant.evaluation.scoresJson)).some((value) => typeof value === "number"))).length
      };
    }));
  }

  async getActivity(id: string) {
    const row = await this.prisma.speakingActivity.findUnique({ where: { id }, include: activityInclude });
    return row ? toActivity(row) : undefined;
  }

  async getOwnedActivity(id: string, teacherId: string) {
    const row = await this.prisma.speakingActivity.findFirst({ where: { id, teacherId }, include: activityInclude });
    return row ? toActivity(row) : undefined;
  }

  async createActivity(teacherId: string, input: SpeakingCreateActivityInput, id: string, now: string) {
    const activity = normalizeActivityInput(input, id, teacherId, now);
    const row = await this.prisma.speakingActivity.create({
      data: {
        id: activity.id,
        teacherId,
        title: activity.title,
        scenario: activity.scenario,
        aiRole: activity.aiRole,
        studentRole: activity.studentRole,
        level: activity.level,
        difficulty: activity.difficulty,
        nativeLanguage: activity.nativeLanguage,
        durationSeconds: activity.durationSeconds,
        status: activity.status,
        identifierMode: activity.identifierMode,
        mode: activity.mode,
        supportSettingsJson: activity.supportSettings as unknown as Prisma.InputJsonValue,
        targetExpressionsJson: activity.targetExpressions as Prisma.InputJsonValue,
        scenarioResourcesJson: scenarioResourcesForStorage(activity) as Prisma.InputJsonValue,
        rubric: { create: activity.rubric.map((criterion, position) => ({ criterionId: criterion.id, name: criterion.name, description: criterion.description, enabled: criterion.enabled, position })) }
      },
      include: activityInclude
    });
    return toActivity(row);
  }

  async updateActivity(teacherId: string, activityId: string, input: SpeakingCreateActivityInput, now: string) {
    const row = await this.prisma.$transaction(async (transaction) => {
      const owned = await transaction.speakingActivity.findFirst({ where: { id: activityId, teacherId }, select: { id: true, status: true, mode: true, supportSettingsJson: true } });
      if (!owned || owned.status === "archived") return undefined;
      const normalized = normalizeActivityInput(input, activityId, teacherId, now, {
        mode: owned.mode === "practice" ? "practice" : "assessment",
        supportSettings: supportSettingsFromJson(owned.supportSettingsJson)
      });
      await transaction.speakingRubric.deleteMany({ where: { activityId } });
      return transaction.speakingActivity.update({
        where: { id: activityId },
        data: {
          title: normalized.title,
          scenario: normalized.scenario,
          aiRole: normalized.aiRole,
          studentRole: normalized.studentRole,
          level: normalized.level,
          difficulty: normalized.difficulty,
          nativeLanguage: normalized.nativeLanguage,
          durationSeconds: normalized.durationSeconds,
          identifierMode: normalized.identifierMode,
          mode: normalized.mode,
          supportSettingsJson: normalized.supportSettings as unknown as Prisma.InputJsonValue,
          targetExpressionsJson: normalized.targetExpressions as Prisma.InputJsonValue,
          scenarioResourcesJson: scenarioResourcesForStorage(normalized) as Prisma.InputJsonValue,
          rubric: { create: normalized.rubric.map((criterion, position) => ({ criterionId: criterion.id, name: criterion.name, description: criterion.description, enabled: criterion.enabled, position })) }
        },
        include: activityInclude
      });
    });
    return row ? toActivity(row) : undefined;
  }

  async createContextImage(input: Omit<SpeakingContextImageRecord, "updatedAt" | "deletedAt">) {
    const row = await this.prisma.speakingContextImage.create({
      data: {
        id: input.id,
        teacherId: input.teacherId,
        mimeType: input.mimeType,
        bytes: Buffer.from(input.bytes),
        byteLength: input.byteLength,
        width: input.width,
        height: input.height,
        createdAt: new Date(input.createdAt),
        updatedAt: new Date(input.createdAt)
      }
    });
    return toContextImage(row);
  }

  async getContextImage(id: string) {
    const row = await this.prisma.speakingContextImage.findUnique({ where: { id } });
    return row ? toContextImage(row) : undefined;
  }

  async softDeleteContextImage(teacherId: string, id: string, now: string) {
    const result = await this.prisma.speakingContextImage.updateMany({
      where: { id, teacherId, deletedAt: null },
      data: { deletedAt: new Date(now), updatedAt: new Date(now) }
    });
    return result.count > 0;
  }

  async archiveActivity(teacherId: string, activityId: string) {
    const result = await this.prisma.speakingActivity.updateMany({ where: { id: activityId, teacherId, status: { not: "archived" } }, data: { status: "archived" } });
    return result.count > 0;
  }

  async deleteSession(teacherId: string, sessionId: string) {
    const result = await this.prisma.speakingSession.deleteMany({ where: { id: sessionId, activity: { teacherId }, status: { in: ["ended", "expired", "completed"] } } });
    return result.count > 0;
  }

  async listSets(teacherId: string) {
    const rows = await this.prisma.speakingSet.findMany({ where: { teacherId }, include: setInclude, orderBy: [{ updatedAt: "desc" }, { id: "desc" }] });
    return rows.map((row) => {
      const lastUsedAt = row.activities.flatMap((membership) => membership.activity.sessions).sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())[0]?.createdAt;
      return toSetSummary(row, row.activities.length, lastUsedAt);
    });
  }

  async getSet(teacherId: string, setId: string) {
    const row = await this.prisma.speakingSet.findFirst({ where: { id: setId, teacherId }, include: setInclude });
    if (!row) return undefined;
    const lastUsedAt = row.activities.flatMap((membership) => membership.activity.sessions).sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())[0]?.createdAt;
    return {
      ...toSetSummary(row, row.activities.length, lastUsedAt),
      activities: row.activities.filter((membership) => membership.activity.status !== "archived").map((membership) => {
        const lastSessionAt = membership.activity.sessions[0]?.createdAt;
        return { activity: toActivity(membership.activity), position: membership.position, sessionCount: membership.activity.sessions.length, ...(lastSessionAt ? { lastSessionAt: lastSessionAt.toISOString() } : {}) };
      })
    } satisfies SpeakingSetDetail;
  }

  async createSet(teacherId: string, input: { name: string; description?: string; focus?: string }, id: string, now: string) {
    const row = await this.prisma.speakingSet.create({ data: { id, teacherId, name: input.name.trim().slice(0, 120), description: input.description?.trim().slice(0, 500) ?? "", focus: input.focus?.trim().slice(0, 500) ?? "", createdAt: new Date(now), updatedAt: new Date(now) } });
    return toSetSummary(row, 0);
  }

  async updateSet(teacherId: string, setId: string, input: { name?: string; description?: string; focus?: string }, now: string) {
    const owned = await this.prisma.speakingSet.findFirst({ where: { id: setId, teacherId } });
    if (!owned) return undefined;
    const row = await this.prisma.speakingSet.update({ where: { id: setId }, data: { ...(input.name === undefined ? {} : { name: input.name.trim().slice(0, 120) }), ...(input.description === undefined ? {} : { description: input.description.trim().slice(0, 500) }), ...(input.focus === undefined ? {} : { focus: input.focus.trim().slice(0, 500) }), updatedAt: new Date(now) }, include: { _count: { select: { activities: true } } } });
    return toSetSummary(row, row._count.activities);
  }

  async deleteSet(teacherId: string, setId: string) {
    const result = await this.prisma.speakingSet.deleteMany({ where: { id: setId, teacherId } });
    return result.count > 0;
  }

  async addSetActivity(teacherId: string, setId: string, activityId: string) {
    const owned = await this.prisma.speakingActivity.findFirst({ where: { id: activityId, teacherId, status: { not: "archived" } }, select: { id: true } });
    const set = await this.prisma.speakingSet.findFirst({ where: { id: setId, teacherId }, include: { activities: { select: { activityId: true, position: true } } } });
    if (!owned || !set) return undefined;
    if (!set.activities.some((membership) => membership.activityId === activityId)) {
      await this.prisma.speakingSetActivity.create({ data: { setId, activityId, position: set.activities.length } });
    }
    return this.getSet(teacherId, setId);
  }

  async removeSetActivity(teacherId: string, setId: string, activityId: string) {
    const set = await this.prisma.speakingSet.findFirst({ where: { id: setId, teacherId }, include: { activities: { orderBy: { position: "asc" }, select: { activityId: true } } } });
    if (!set) return undefined;
    await this.prisma.$transaction(async (transaction) => {
      await transaction.speakingSetActivity.deleteMany({ where: { setId, activityId } });
      const remaining = set.activities.filter((membership) => membership.activityId !== activityId);
      for (const [position, membership] of remaining.entries()) await transaction.speakingSetActivity.update({ where: { setId_activityId: { setId, activityId: membership.activityId } }, data: { position } });
    });
    return this.getSet(teacherId, setId);
  }

  async reorderSetActivities(teacherId: string, setId: string, activityIds: string[]) {
    const set = await this.prisma.speakingSet.findFirst({ where: { id: setId, teacherId }, include: { activities: { select: { activityId: true } } } });
    if (!set || new Set(activityIds).size !== activityIds.length || activityIds.length !== set.activities.length || activityIds.some((id) => !set.activities.some((membership) => membership.activityId === id))) return undefined;
    await this.prisma.$transaction(async (transaction) => {
      for (const [position, activityId] of activityIds.entries()) await transaction.speakingSetActivity.update({ where: { setId_activityId: { setId, activityId } }, data: { position } });
    });
    return this.getSet(teacherId, setId);
  }

  async isJoinCodeTaken(joinCode: string) {
    return Boolean(await this.prisma.speakingSession.findUnique({ where: { joinCode }, select: { id: true } }));
  }

  async createSession(input: Parameters<SpeakingRepository["createSession"]>[0]) {
    const row = await this.prisma.speakingSession.create({
      data: {
        id: input.id,
        activityId: input.activity.id,
        speakingSetId: input.speakingSetId,
        speakingSetNameSnapshot: input.speakingSetNameSnapshot,
        speakingSetFocusSnapshot: input.speakingSetFocusSnapshot,
        joinCode: input.joinCode,
        status: "ready",
        createdAt: new Date(input.createdAt),
        expiresAt: new Date(input.expiresAt),
        revision: 0,
        activitySnapshotJson: snapshotActivity(input.activity) as unknown as Prisma.InputJsonValue,
        localTranscription: input.localTranscription,
        structuredPlanJson: input.structuredPlan,
        readingAssignmentJson: input.readingAssignment
      },
      include: sessionInclude
    });
    return (await this.sessionAccess(row)).session;
  }

  async listPassages(teacherId: string) {
    const rows = await this.prisma.speakingPassageVersion.findMany({
      where: { teacherId }, distinct: ["passageKey"], orderBy: [{ passageKey: "asc" }, { version: "desc" }]
    });
    return rows.map(prismaPassage);
  }

  async getPassage(teacherId: string, id: string) {
    const row = await this.prisma.speakingPassageVersion.findFirst({ where: { teacherId, id } });
    return row ? prismaPassage(row) : undefined;
  }

  async importPassages(teacherId: string, passages: SpeakingPassageInput[], id: () => string) {
    await this.prisma.$transaction(async (tx) => {
      // Serialize imports for this owner so concurrent imports assign stable versions.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${teacherId} FOR UPDATE`;
      for (const passage of passages) {
        const passageKey = speakingPassageKey(passage);
        const previous = await tx.speakingPassageVersion.findFirst({
          where: { teacherId, passageKey }, orderBy: { version: "desc" }
        });
        if (samePassage(previous ? prismaPassage(previous) : undefined, passage)) continue;
        await tx.speakingPassageVersion.create({
          data: { id: id(), teacherId, passageKey, version: (previous?.version ?? 0) + 1, passageJson: passage }
        });
      }
    });
  }

  async listReadingReviews(participantId: string) {
    const rows = await this.prisma.speakingReadingReview.findMany({ where: { participantId }, orderBy: { revision: "asc" } });
    return rows.map(prismaReadingReview);
  }

  async appendReadingReview(participantId: string, input: SpeakingReadingReviewInput, now: string) {
    const previous = await this.prisma.speakingReadingReview.findFirst({ where: { participantId }, orderBy: { revision: "desc" } });
    if (!canAppendReadingReview(previous ? prismaReadingReview(previous) : undefined, input)) return undefined;
    const { revision, createdAt, ...reviewJson } = newReadingReview(input, now);
    const inserted = await this.prisma.speakingReadingReview.createMany({
      data: { participantId, revision, createdAt: new Date(createdAt), reviewJson }, skipDuplicates: true
    });
    return inserted.count ? { revision, createdAt, ...reviewJson } : undefined;
  }

  async getSessionState(id: string) {
    const row = await this.prisma.speakingSession.findUnique({ where: { id }, omit: { activitySnapshotJson: true } });
    return row ? toSession(row) : undefined;
  }

  async getSession(id: string) {
    const row = await this.prisma.speakingSession.findUnique({ where: { id }, include: sessionInclude });
    return row ? this.sessionAccess(row) : undefined;
  }

  async findJoinableSession(joinCode: string, now: string) {
    const row = await this.prisma.speakingSession.findFirst({
      where: { joinCode, expiresAt: { gt: new Date(now) }, status: { in: ["ready", "active"] } },
      include: sessionInclude
    });
    return row ? this.sessionAccess(row) : undefined;
  }

  async listSessions(activityId: string, teacherId: string) {
    const rows = await this.prisma.speakingSession.findMany({ where: { activityId, activity: { teacherId } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    return rows.map(toSession);
  }

  async createParticipant(input: { id: string; activity: SpeakingActivity; session: SpeakingSession; displayIdentifier?: string; tokenHash: string; joinRequestId?: string; maxParticipants?: number }) {
    return this.prisma.$transaction(async (tx) => {
      // Serialize admission on the session row before counting, across instances.
      await tx.speakingSession.update({ where: { id: input.session.id }, data: { revision: { increment: 1 } } });
      if (input.joinRequestId && await tx.speakingParticipant.findFirst({ where: { sessionId: input.session.id, joinRequestId: input.joinRequestId } })) throw new SpeakingParticipantAdmissionError("duplicate");
      if (input.maxParticipants !== undefined && await tx.speakingParticipant.count({ where: { sessionId: input.session.id } }) >= input.maxParticipants) throw new SpeakingParticipantAdmissionError("full");
      const row = await tx.speakingParticipant.create({
        data: {
          id: input.id,
          activityId: input.activity.id,
          sessionId: input.session.id,
          ...(input.displayIdentifier ? { displayIdentifier: input.displayIdentifier } : {}),
          anonymousTokenHash: input.tokenHash,
          ...(input.joinRequestId ? { joinRequestId: input.joinRequestId } : {}),
          startedAt: null,
          pausedDurationMs: 0,
          status: "joined",
          helpCount: 0,
          helpPending: false
        }
      });
      return toParticipant(row);
    });
  }

  async findParticipantByJoinRequest(sessionId: string, joinRequestId: string) {
    const row = await this.prisma.speakingParticipant.findFirst({ where: { sessionId, joinRequestId } });
    return row ? toParticipant(row) : undefined;
  }

  async countParticipants(sessionId: string) {
    return this.prisma.speakingParticipant.count({ where: { sessionId } });
  }

  async listRoster(sessionId: string) {
    const rows = await this.prisma.speakingParticipant.findMany({
      where: { sessionId },
      include: {
        turns: { orderBy: [{ createdAt: "desc" }], take: 1, select: { createdAt: true, speaker: true } },
        evaluationJob: true
      },
      orderBy: [{ id: "asc" }]
    });
    return rows.map((row) => ({
      participant: toParticipant(row),
      evaluationJob: row.evaluationJob ? toEvaluationJob(row.evaluationJob) : undefined,
      ...(row.turns[0]?.createdAt ? { latestActivityAt: row.turns[0].createdAt.toISOString(), latestTurnSpeaker: row.turns[0].speaker as "ai" | "student" } : row.lastSeenAt ? { latestActivityAt: row.lastSeenAt.toISOString() } : {})
    }));
  }

  async getParticipant(id: string) {
    const row = await this.prisma.speakingParticipant.findUnique({ where: { id } });
    return row ? { ...toParticipant(row), tokenHash: row.anonymousTokenHash, helpPending: row.helpPending } : undefined;
  }

  async getParticipantAccessByTokenHash(tokenHash: string) {
    const row = await this.prisma.speakingParticipant.findUnique({ where: { anonymousTokenHash: tokenHash }, include: { session: { include: sessionInclude } } });
    if (!row) return undefined;
    const access = await this.sessionAccess(row.session);
    return { ...access, participant: { ...toParticipant(row), tokenHash: row.anonymousTokenHash, helpPending: row.helpPending } };
  }

  async startParticipant(participantId: string, startedAt: string) {
    const row = await this.prisma.speakingParticipant.updateMany({ where: { id: participantId, startedAt: null }, data: { startedAt: new Date(startedAt), status: "in_progress" } });
    if (!row.count) {
      const current = await this.prisma.speakingParticipant.findUnique({ where: { id: participantId } });
      return current ? toParticipant(current) : undefined;
    }
    const updated = await this.prisma.speakingParticipant.findUnique({ where: { id: participantId } });
    if (updated) await this.prisma.speakingSession.update({ where: { id: updated.sessionId }, data: { revision: { increment: 1 } } });
    return updated ? toParticipant(updated) : undefined;
  }

  async markParticipantReady(participantId: string, readyAt: string) {
    const row = await this.prisma.speakingParticipant.update({ where: { id: participantId }, data: { readyAt: new Date(readyAt) } });
    await this.prisma.speakingSession.update({ where: { id: row.sessionId }, data: { revision: { increment: 1 } } });
    return toParticipant(row);
  }

  async touchParticipant(participantId: string, lastSeenAt: string) {
    const row = await this.prisma.speakingParticipant.update({ where: { id: participantId }, data: { lastSeenAt: new Date(lastSeenAt) } });
    return toParticipant(row);
  }

  async updateParticipant(participantId: string, patch: Parameters<SpeakingRepository["updateParticipant"]>[1]) {
    const row = await this.prisma.speakingParticipant.update({ where: { id: participantId }, data: {
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.finishedAt !== undefined ? { finishedAt: patch.finishedAt ? new Date(patch.finishedAt) : null } : {}),
      ...(patch.helpPending !== undefined ? { helpPending: patch.helpPending } : {}),
      ...(patch.helpCount !== undefined ? { helpCount: patch.helpCount } : {}),
      ...(patch.readyAt !== undefined ? { readyAt: patch.readyAt ? new Date(patch.readyAt) : null } : {}),
      ...(patch.localSpeechReadiness ? { localSpeechReadiness: patch.localSpeechReadiness } : {}),
      ...(patch.lastSeenAt !== undefined ? { lastSeenAt: patch.lastSeenAt ? new Date(patch.lastSeenAt) : null } : {})
    } });
    await this.prisma.speakingSession.update({ where: { id: row.sessionId }, data: { revision: { increment: 1 } } });
    return toParticipant(row);
  }

  async updateSession(sessionId: string, patch: { status?: SpeakingSessionStatus; startedAt?: string | null; pausedAt?: string | null; endedAt?: string | null }) {
    const row = await this.prisma.speakingSession.update({ where: { id: sessionId }, data: {
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.startedAt !== undefined ? { startedAt: patch.startedAt ? new Date(patch.startedAt) : null } : {}),
      ...(patch.pausedAt !== undefined ? { pausedAt: patch.pausedAt ? new Date(patch.pausedAt) : null } : {}),
      ...(patch.endedAt !== undefined ? { endedAt: patch.endedAt ? new Date(patch.endedAt) : null } : {}),
      revision: { increment: 1 }
    } });
    return toSession(row);
  }

  async finalizeSessionPause(sessionId: string, pausedUntil: string) {
    const row = await this.prisma.$transaction(async (transaction) => {
      const current = await transaction.speakingSession.findUnique({ where: { id: sessionId }, select: { pausedAt: true } });
      if (!current) return undefined;
      if (current.pausedAt) {
        const pauseStartedAtMs = current.pausedAt.getTime();
        const pauseEndedAtMs = Date.parse(pausedUntil);
        const claimed = await transaction.speakingSession.updateMany({
          where: { id: sessionId, pausedAt: current.pausedAt },
          data: { pausedAt: null, revision: { increment: 1 } }
        });
        if (claimed.count === 0) return transaction.speakingSession.findUnique({ where: { id: sessionId } });
        if (Number.isFinite(pauseEndedAtMs)) {
          const participants = await transaction.speakingParticipant.findMany({
            where: {
              sessionId,
              startedAt: { not: null },
              OR: [{ finishedAt: null }, { finishedAt: { gt: current.pausedAt } }]
            },
            select: { id: true, startedAt: true, finishedAt: true }
          });
          for (const participant of participants) {
            const overlapStartedAtMs = Math.max(pauseStartedAtMs, participant.startedAt!.getTime());
            const overlapEndedAtMs = Math.min(pauseEndedAtMs, participant.finishedAt?.getTime() ?? pauseEndedAtMs);
            const pausedDurationMs = Math.max(0, overlapEndedAtMs - overlapStartedAtMs);
            if (pausedDurationMs > 0) {
              await transaction.speakingParticipant.update({
                where: { id: participant.id },
                data: { pausedDurationMs: { increment: pausedDurationMs } }
              });
            }
          }
        }
        return transaction.speakingSession.findUnique({ where: { id: sessionId } });
      }
      return transaction.speakingSession.findUnique({ where: { id: sessionId } });
    });
    return row ? toSession(row) : undefined;
  }

  async listTurns(participantId: string) {
    const rows = await this.prisma.speakingTurn.findMany({ where: { participantId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    return rows.map(toTurn);
  }

  async findTurnPair(participantId: string, requestId: string) {
    return turnPairForRequest(await this.listTurns(participantId), requestId);
  }

  async appendTurn(input: Omit<SpeakingTurn, "id"> & { id: string; requestId?: string; sessionId?: string }) {
    let row;
    try {
      row = await this.prisma.speakingTurn.create({ data: {
        id: input.id,
        participantId: input.participantId,
        sessionId: input.sessionId ?? (await this.prisma.speakingParticipant.findUniqueOrThrow({ where: { id: input.participantId }, select: { sessionId: true } })).sessionId,
        speaker: input.speaker,
        text: input.text,
        createdAt: new Date(input.createdAt),
        ...(input.audioDurationMs === undefined ? {} : { audioDurationMs: input.audioDurationMs }),
        ...(input.responseTimeMs === undefined ? {} : { responseTimeMs: input.responseTimeMs }),
        usedHelp: input.usedHelp === true,
        clientTranscribed: input.clientTranscribed,
        transcriptionUncertain: input.transcriptionUncertain,
        ...(input.transcriptionConfidence === undefined ? {} : { transcriptionConfidence: input.transcriptionConfidence }),
        ...(input.requestId ? { requestId: input.requestId } : {})
      } });
    } catch (error) {
      if (input.requestId && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await this.prisma.speakingTurn.findFirst({ where: { participantId: input.participantId, requestId: input.requestId, speaker: input.speaker } });
        if (existing) return toTurn(existing);
      }
      throw error;
    }
    await this.prisma.speakingSession.update({
      where: { id: input.sessionId ?? row.sessionId },
      select: { revision: true },
      data: { revision: { increment: 1 } }
    });
    return toTurn(row);
  }

  async saveEvaluation(participantId: string, evaluation: SpeakingEvaluation) {
    const row = await this.prisma.speakingEvaluation.upsert({
      where: { participantId },
      create: {
        participantId,
        language: evaluation.language,
        scoresJson: evaluation.scores as Prisma.InputJsonValue,
        evidenceJson: evaluation.evidence as Prisma.InputJsonValue,
        strengthsJson: evaluation.strengths as Prisma.InputJsonValue,
        improvementsJson: evaluation.improvements as Prisma.InputJsonValue,
        usefulEnglishJson: evaluation.usefulEnglish as Prisma.InputJsonValue,
        metadataJson: {
          assessmentStatus: evaluation.assessmentStatus,
          ...(evaluation.notScoredReason ? { notScoredReason: evaluation.notScoredReason } : {}),
          ...(evaluation.goalCompletion ? { goalCompletion: evaluation.goalCompletion } : {}),
          ...(evaluation.assessmentEvidence ? { assessmentEvidence: evaluation.assessmentEvidence } : {})
        } as unknown as Prisma.InputJsonValue,
        overallMessage: evaluation.overallMessage,
        createdAt: new Date(evaluation.createdAt)
      },
      update: {
        language: evaluation.language,
        scoresJson: evaluation.scores as Prisma.InputJsonValue,
        evidenceJson: evaluation.evidence as Prisma.InputJsonValue,
        strengthsJson: evaluation.strengths as Prisma.InputJsonValue,
        improvementsJson: evaluation.improvements as Prisma.InputJsonValue,
        usefulEnglishJson: evaluation.usefulEnglish as Prisma.InputJsonValue,
        metadataJson: {
          assessmentStatus: evaluation.assessmentStatus,
          ...(evaluation.notScoredReason ? { notScoredReason: evaluation.notScoredReason } : {}),
          ...(evaluation.goalCompletion ? { goalCompletion: evaluation.goalCompletion } : {}),
          ...(evaluation.assessmentEvidence ? { assessmentEvidence: evaluation.assessmentEvidence } : {})
        } as unknown as Prisma.InputJsonValue,
        overallMessage: evaluation.overallMessage
      }
    });
    return toEvaluation(row);
  }

  async getEvaluationJob(participantId: string) {
    const row = await this.prisma.speakingEvaluationJob.findUnique({ where: { participantId } });
    return row ? toEvaluationJob(row) : undefined;
  }

  async upsertEvaluationJob(participantId: string, input: { id: string; queuedAt: string; updatedAt: string; status?: SpeakingEvaluationJobStatus; attempt?: number; retryable?: boolean; nextRetryAt?: string | null }) {
    if (input.status === "queued") await this.prisma.speakingEvaluationJob.updateMany({
      where: { participantId, status: "failed" },
      data: { status: "queued", attempt: input.attempt ?? 0, queuedAt: new Date(input.queuedAt), startedAt: null, finishedAt: null, leaseUntil: null, lastErrorCode: null, retryable: false, nextRetryAt: null, updatedAt: new Date(input.updatedAt) }
    });
    const row = await this.prisma.speakingEvaluationJob.upsert({
      where: { participantId },
      create: {
        id: input.id,
        participantId,
        status: input.status ?? "queued",
        attempt: input.attempt ?? 0,
        queuedAt: new Date(input.queuedAt),
        retryable: input.retryable ?? false,
        ...(input.nextRetryAt ? { nextRetryAt: new Date(input.nextRetryAt) } : {}),
        updatedAt: new Date(input.updatedAt)
      },
      update: {}
    });
    return {
      id: row.id,
      participantId: row.participantId,
      status: row.status as SpeakingEvaluationJobStatus,
      attempt: row.attempt,
      queuedAt: row.queuedAt.toISOString(),
      ...(row.startedAt ? { startedAt: row.startedAt.toISOString() } : {}),
      ...(row.finishedAt ? { finishedAt: row.finishedAt.toISOString() } : {}),
      ...(row.leaseUntil ? { leaseUntil: row.leaseUntil.toISOString() } : {}),
      ...(row.lastErrorCode ? { lastErrorCode: row.lastErrorCode } : {}),
      retryable: row.retryable,
      ...(row.nextRetryAt ? { nextRetryAt: row.nextRetryAt.toISOString() } : {}),
      updatedAt: row.updatedAt.toISOString()
    };
  }

  async claimEvaluationJob(participantId: string, startedAt: string, leaseUntil: string) {
    const now = new Date(startedAt);
    const due: Prisma.SpeakingEvaluationJobWhereInput = {
      participantId,
      OR: [
        { status: "queued" },
        { status: "retrying", OR: [{ nextRetryAt: { lte: now } }, { nextRetryAt: null }] },
        { status: "running", leaseUntil: { lte: now } },
        { status: "running", leaseUntil: null }
      ]
    };
    return this.prisma.$transaction(async (tx) => {
      const exhausted = await tx.speakingEvaluationJob.updateMany({
        where: { ...due, attempt: { gte: SPEAKING_EVALUATION_MAX_ATTEMPTS } },
        data: { status: "failed", finishedAt: now, leaseUntil: null, nextRetryAt: null, retryable: false, lastErrorCode: "attempts_exhausted", updatedAt: now }
      });
      if (exhausted.count) {
        await new PrismaSpeakingRepository(tx as PrismaClient).updateParticipant(participantId, { status: "error", helpPending: false });
        return undefined;
      }
      const claimed = await tx.speakingEvaluationJob.updateMany({
        where: { ...due, attempt: { lt: SPEAKING_EVALUATION_MAX_ATTEMPTS } },
        data: { status: "running", attempt: { increment: 1 }, startedAt: now, leaseUntil: new Date(leaseUntil), nextRetryAt: null, updatedAt: now }
      });
      if (!claimed.count) return undefined;
      const repository = new PrismaSpeakingRepository(tx as PrismaClient);
      const participant = await repository.getParticipant(participantId);
      await repository.updateParticipant(participantId, { status: "evaluating", finishedAt: participant?.finishedAt ?? startedAt });
      return repository.getEvaluationJob(participantId);
    });
  }

  async settleEvaluationJob(participantId: string, attempt: number, now: string, outcome: { evaluation?: SpeakingEvaluation; errorCode?: string; retryable?: boolean; nextRetryAt?: string | null }) {
    return this.prisma.$transaction(async (tx) => {
      const retrying = !outcome.evaluation && outcome.retryable === true && Boolean(outcome.nextRetryAt);
      const claimed = await tx.speakingEvaluationJob.updateMany({
        where: { participantId, attempt, status: "running" },
        data: { status: outcome.evaluation ? "completed" : retrying ? "retrying" : "failed", ...(retrying ? { queuedAt: new Date(outcome.nextRetryAt!) } : {}), finishedAt: retrying ? null : new Date(now), leaseUntil: null, lastErrorCode: outcome.errorCode ?? null, retryable: outcome.retryable === true, nextRetryAt: retrying ? new Date(outcome.nextRetryAt!) : null, updatedAt: new Date(now) }
      });
      if (!claimed.count) return false;
      const repository = new PrismaSpeakingRepository(tx as PrismaClient);
      if (outcome.evaluation) await repository.saveEvaluation(participantId, outcome.evaluation);
      await repository.updateParticipant(participantId, { status: outcome.evaluation ? "completed" : retrying ? "evaluating" : "error", helpPending: false });
      return true;
    });
  }

  async recoverableEvaluationParticipants(now: string, structuredOnly = false) {
    const rows = await this.prisma.speakingEvaluationJob.findMany({
      where: {
        ...(structuredOnly ? { participant: { session: { OR: [{ structuredPlanJson: { not: Prisma.DbNull } }, { readingAssignmentJson: { not: Prisma.DbNull } }] } } } : {}),
        OR: [{ status: "queued" }, { status: "failed", lastErrorCode: SPEAKING_GEMINI_SCHEMA_RECOVERY_CODE }, { status: "retrying", OR: [{ nextRetryAt: { lte: new Date(now) } }, { nextRetryAt: null }] }, { status: "running", leaseUntil: { lte: new Date(now) } }, { status: "running", leaseUntil: null }]
      },
      select: { participantId: true }, orderBy: { queuedAt: "asc" }, take: 100
    });
    return rows.map((row) => row.participantId);
  }

  async updateEvaluationJob(participantId: string, patch: { status?: SpeakingEvaluationJobStatus; startedAt?: string | null; finishedAt?: string | null; leaseUntil?: string | null; lastErrorCode?: string | null; retryable?: boolean; nextRetryAt?: string | null; updatedAt: string }) {
    const row = await this.prisma.speakingEvaluationJob.update({ where: { participantId }, data: {
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.startedAt !== undefined ? { startedAt: patch.startedAt ? new Date(patch.startedAt) : null } : {}),
      ...(patch.finishedAt !== undefined ? { finishedAt: patch.finishedAt ? new Date(patch.finishedAt) : null } : {}),
      ...(patch.leaseUntil !== undefined ? { leaseUntil: patch.leaseUntil ? new Date(patch.leaseUntil) : null } : {}),
      ...(patch.lastErrorCode !== undefined ? { lastErrorCode: patch.lastErrorCode } : {}),
      ...(patch.retryable !== undefined ? { retryable: patch.retryable } : {}),
      ...(patch.nextRetryAt !== undefined ? { nextRetryAt: patch.nextRetryAt ? new Date(patch.nextRetryAt) : null } : {})
    } });
    return {
      id: row.id,
      participantId: row.participantId,
      status: row.status as SpeakingEvaluationJobStatus,
      attempt: row.attempt,
      queuedAt: row.queuedAt.toISOString(),
      ...(row.startedAt ? { startedAt: row.startedAt.toISOString() } : {}),
      ...(row.finishedAt ? { finishedAt: row.finishedAt.toISOString() } : {}),
      ...(row.leaseUntil ? { leaseUntil: row.leaseUntil.toISOString() } : {}),
      ...(row.lastErrorCode ? { lastErrorCode: row.lastErrorCode } : {}),
      retryable: row.retryable,
      ...(row.nextRetryAt ? { nextRetryAt: row.nextRetryAt.toISOString() } : {}),
      updatedAt: row.updatedAt.toISOString()
    };
  }

  async getResult(participantId: string) {
    const row = await this.prisma.speakingParticipant.findUnique({ where: { id: participantId }, include: { session: { include: sessionInclude }, turns: true, evaluation: true } }) as PrismaParticipantResult | null;
    if (!row) return undefined;
    const access = await this.sessionAccess(row.session);
    return {
      session: access.session,
      participant: toParticipant(row),
      activity: access.activity,
      turns: row.turns.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map(toTurn),
      ...(row.evaluation ? { evaluation: toEvaluation(row.evaluation) } : {})
    };
  }

  async listResults(activityId: string, sessionId: string, teacherId: string) {
    const rows = await this.prisma.speakingParticipant.findMany({
      where: { activityId, sessionId, session: { activity: { teacherId } } },
      include: { session: { include: sessionInclude }, turns: true, evaluation: true, readingReviews: { orderBy: { revision: "desc" }, take: 1 } },
      orderBy: [{ id: "asc" }]
    });
    return rows.map((row) => {
      const accessActivity = toActivity(row.session.activity);
      const activity = activityFromSnapshot(accessActivity, snapshotFromJson(row.session.activitySnapshotJson, accessActivity));
      const turns = row.turns.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map(toTurn);
      const evaluation = row.evaluation ? toEvaluation(row.evaluation) : undefined;
      const session = toSession(row.session);
      const overallScore = session.reading ? undefined : speakingOverallScore(evaluation);
      const readingReviewStatus = row.readingReviews[0] ? prismaReadingReview(row.readingReviews[0]).status : undefined;
      return { session, participant: toParticipant(row), activity, turns, readingReviewStatus, ...(evaluation ? { evaluation } : {}), ...(overallScore === undefined ? {} : { overallScore }) };
    });
  }
}

export const createSpeakingRepository = ({
  environment = process.env.NODE_ENV ?? "development",
  prisma,
  state
}: {
  environment?: string;
  prisma?: PrismaClient;
  state?: InMemorySpeakingState;
} = {}): SpeakingRepository => {
  if (environment.trim().toLowerCase() === "production" && !prisma) {
    throw new Error("Speaking tasks require a durable Prisma database in production. Set DATABASE_URL before starting the server.");
  }
  return prisma ? new PrismaSpeakingRepository(prisma) : new InMemorySpeakingRepository(state);
};
