import { useSiteTranslation } from "../../../ui/siteTranslation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Monitor,
  AlertCircle,
  Clock3,
  Mic,
  ClipboardCheck,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  Copy,
  Edit3,
  LoaderCircle,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
  Trophy,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { createPortal } from "react-dom";
import { QRCodeSVG } from "qrcode.react";
import {
  DEFAULT_SPEAKING_RUBRIC,
  hasHwgDoctorRubric,
  hwgDoctorGrade,
  speakingCriterionMax,
  recommendedSpeakingSupportSettings,
  resolveSpeakingSupportSettings,
  SPEAKING_MODE_LABELS,
  SPEAKING_CATEGORIES,
  SPEAKING_COMMUNICATION_SKILLS,
  SPEAKING_CONTEXT_TYPES,
  SPEAKING_IDENTIFIER_MODE_LABELS,
  SPEAKING_IDENTIFIER_MODES,
  SPEAKING_NATIVE_LANGUAGE_LABELS,
  SPEAKING_NATIVE_LANGUAGES,
  SPEAKING_MODES,
  SPEAKING_LIBRARY_COLLECTION_DEFINITIONS,
  SPEAKING_LIBRARY_CATEGORY_DEFINITIONS,
  SPEAKING_LIBRARY_COLLECTION_LABELS,
  speakingScenarioResources,
  type SpeakingActivity,
  type SpeakingCreateActivityInput,
  type SpeakingContext,
  type SpeakingEvaluation,
  type SpeakingLibraryItem,
  type SpeakingIdentifierMode,
  type SpeakingNativeLanguage,
  type SpeakingParticipant,
  type SpeakingRubricCriterion,
  type SpeakingScenarioResources,
  type SpeakingSession,
  type SpeakingSetSummary,
  type SpeakingMode,
  type SpeakingSupportSettings,
  type SpeakingLibraryCollection,
  type SpeakingLibraryCategoryId,
} from "@quizstrike/shared";
import { ApiError, speakingApi } from "../../../api/client";
import { buildTeacherSpeakingPath } from "../../../navigation";
import GyakutenEigoBrand from "../../../ui/GyakutenEigoBrand";
import { formatDuration } from "../speakingData";
import { ResultPanel, scoreFor } from "../SpeakingResultPanel";
import { SpeakingReadingResults } from "../SpeakingReadingResults";
import SpeakingReadingSetup from "./SpeakingReadingSetup";
import SpeakingReadAloudTab from "./SpeakingReadAloudTab";
import SpeakingAdaptiveEditor, { emptyAdaptivePlan } from "./SpeakingAdaptiveEditor";
import { SpeakingStructuredPlanSchema, type SpeakingParticipantResult, type SpeakingPassage, type SpeakingReadingRubric, type SpeakingStructuredPlan } from "@quizstrike/shared";
import { SpeakingKeywords, SpeakingReferenceSheet } from "../SpeakingSupportPanel";
import { SpeakingTextbookSupport } from "../SpeakingTextbookSupport";
import { SpeakingRubricGuide } from "../SpeakingRubricGuide";
import { SpeakingSetDetailPage, SpeakingSetsPage } from "./SpeakingSetsPage";
import SpeakingReportsPanel from "./SpeakingReportsPanel";
import { coreFallbackActivities, isCompatibleCoreLibraryResponse } from "./speakingLibrary";
import { speakingModeDescription, speakingModeLabel, speakingSupportSummary } from "../speakingCopy";
import "../speaking.css";
import "../speaking-layout.css";
import "../speaking-reading.css";
import "./speaking-dashboard.css";

type Navigate = (nextPath: string) => void;
type SpeakingEvaluationStatus = "queued" | "running" | "retrying" | "completed" | "failed";
type ResultResponse = {
  result: SpeakingParticipantResult;
  evaluationStatus?: SpeakingEvaluationStatus;
  evaluationRetryable?: boolean;
  nextRetryAt?: string;
};
type SessionResultsResponse = {
  activity: SpeakingActivity;
  session: SpeakingSession;
  readingPassage?: Omit<SpeakingPassage, "text">;
  items: Array<{
    participant: SpeakingParticipant;
    readingReviewStatus?: "confirmed" | "reopened";
    readingSubmitted?: boolean;
    status: SpeakingParticipant["status"];
    durationSeconds: number;
    overallScore?: number;
    helpCount: number;
    evaluation?: SpeakingEvaluation;
    evaluationStatus?: SpeakingEvaluationStatus;
    evaluationRetryable?: boolean;
    nextRetryAt?: string;
  }>;
};

type SpeakingRosterStatus = "joined" | "ready" | "practicing" | "processing" | "evaluating" | "retrying" | "finished" | "error";
type SpeakingRosterResponse = {
  session: SpeakingSession;
  counts: Partial<Record<SpeakingRosterStatus, number>>;
  items: Array<{
    participant: SpeakingParticipant;
    status: SpeakingRosterStatus;
    latestActivityAt?: string;
    latestTurnSpeaker?: "ai" | "student";
    evaluationStatus?: SpeakingEvaluationStatus;
    evaluationRetryable?: boolean;
  }>;
};

const ROSTER_STATUS_LABELS: Record<SpeakingRosterStatus, string> = {
  joined: "Joined",
  ready: "Ready",
  practicing: "Practicing",
  processing: "Processing",
  evaluating: "Evaluating",
  retrying: "Evaluation retrying",
  finished: "Finished",
  error: "Needs attention"
};

const rosterStatusOrder: SpeakingRosterStatus[] = ["joined", "ready", "practicing", "processing", "evaluating", "retrying", "finished", "error"];
const localReadinessLabels = {
  preparing: "Preparing model",
  downloading: "Downloading model",
  ready: "Device ready",
  issue: "Device issue",
  alternative: "Alternative assessment needed"
};

const formatRosterActivity = (value?: string, locale?: string) => {
  if (!value) return "No activity yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "No activity yet";
  return date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
};

const normalizePath = (path: string) =>
  path === "/" ? path : path.replace(/\/+$/u, "");
const decodeRouteSegment = (segment: string) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};
const parseTeacherRoute = (path: string) => {
  const segments = normalizePath(path)
    .split("/")
    .filter(Boolean)
    .map(decodeRouteSegment);
  if (segments[1] === "teacher" && segments[2] === "create")
    return { kind: "create" as const };
  if (segments[1] === "teacher" && segments[2] === "sets")
    return { kind: "sets" as const };
  if (segments[1] === "teacher" && segments[2] === "reports")
    return { kind: "speaking-reports" as const };
  if (segments[1] === "teacher" && segments[2] === "set" && segments[3])
    return { kind: "set" as const, id: segments[3] };
  if (segments[1] === "teacher" && segments[2] === "activity" && segments[3])
    return {
      kind: "activity" as const,
      id: segments[3],
      results: segments[4] === "results",
      edit: segments[4] === "edit",
    };
  if (segments[1] === "teacher" && segments[2] === "result" && segments[3])
    return { kind: "teacher-result" as const, id: segments[3] };
  const tab: DashboardTab = segments[2] === "core" || segments[2] === "read-aloud" ? segments[2] : "tests";
  return { kind: "teacher" as const, tab };
};

const toSpeakingTeacherPath = (path: string) => {
  const normalized = normalizePath(path);
  const canonicalPrefix = "/quiz-strike/teacher/speaking";
  if (
    normalized === canonicalPrefix ||
    normalized.startsWith(`${canonicalPrefix}/`)
  ) {
    return `/speak/teacher${normalized.slice(canonicalPrefix.length)}`;
  }
  return normalized.startsWith("/speak/teacher")
    ? normalized
    : "/speak/teacher";
};

const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.message : fallback;

function MissingSpeakingSession({
  navigate,
  message = "This teacher activity may have ended or no longer exists.",
}: {
  navigate: Navigate;
  message?: string;
}) {
  const { t } = useSiteTranslation();
  return (
    <div className="speaking-empty-page">
      <CircleCheck size={38} aria-hidden="true" />
      <h1>{t("Activity not found")}</h1>
      <p>{t(message)}</p>
      <button
        className="speaking-primary-button"
        type="button"
        onClick={() => navigate("/speak/teacher")}
      >{t("Back to Speaking Tasks")}</button>
    </div>
  );
}

function ShieldIcon() {
  return (
    <span className="speaking-privacy-dot" aria-hidden="true">
      <CircleCheck size={14} />
    </span>
  );
}

/**
 * Teacher-only speaking task surface embedded in the unified QuizStrike
 * workspace. Student routes continue to use SpeakingPracticeApp directly.
 */
export function SpeakingTeacherWorkspace({
  initialPath,
  onNavigate,
}: {
  initialPath: string;
  onNavigate: Navigate;
}) {
  const { t } = useSiteTranslation();
  const [path, setPath] = useState(() => toSpeakingTeacherPath(initialPath));

  useEffect(() => {
    setPath(toSpeakingTeacherPath(initialPath));
  }, [initialPath]);

  const navigate = useCallback<Navigate>(
    (nextPath) => {
      const target = new URL(nextPath, window.location.origin);
      const nextPathname = normalizePath(target.pathname);
      setPath(nextPathname);
      const canonicalPath = buildTeacherSpeakingPath(nextPathname);
      onNavigate(`${canonicalPath}${target.search}${target.hash}`);
    },
    [onNavigate],
  );

  const route = parseTeacherRoute(path);
  return (
    <div
      className="speaking-app speaking-embedded-teacher"
      aria-label={t("Speaking Tasks teacher tools")}
    >
      {route.kind === "teacher" && (
        <SpeakingTeacherDashboard navigate={navigate} initialTab={route.tab} />
      )}
      {route.kind === "create" && <SpeakingCreatePage navigate={navigate} />}
      {route.kind === "sets" && <SpeakingSetsPage navigate={navigate} />}
      {route.kind === "speaking-reports" && <SpeakingReportsPanel navigate={navigate} />}
      {route.kind === "set" && <SpeakingSetDetailPage navigate={navigate} setId={route.id} />}
      {route.kind === "activity" && (
        <SpeakingActivityPage
          navigate={navigate}
          activityId={route.id}
          results={route.results === true}
          edit={route.edit === true}
        />
      )}
      {route.kind === "teacher-result" && (
        <SpeakingTeacherResultPage
          navigate={navigate}
          participantId={route.id}
        />
      )}
    </div>
  );
}

type DashboardTab = "tests" | "core" | "read-aloud";
type CoreLibraryView =
  | { kind: "collections" }
  | { kind: "categories"; collectionId: SpeakingLibraryCollection }
  | { kind: "tasks"; collectionId: SpeakingLibraryCollection; categoryId: SpeakingLibraryCategoryId };

const speakingCategory = (activity: Pick<SpeakingActivity, "scenarioResources">) =>
  speakingScenarioResources(activity.scenarioResources).category ?? "Everyday Communication";

const speakingSkills = (activity: Pick<SpeakingActivity, "scenarioResources">) =>
  speakingScenarioResources(activity.scenarioResources).communicationSkills;

const speakingCollection = (activity: Pick<SpeakingActivity, "scenarioResources">): SpeakingLibraryCollection =>
  speakingScenarioResources(activity.scenarioResources).libraryCollection ?? "school-english";

const speakingMinutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));

function SpeakingTeacherDashboard({ navigate, initialTab = "tests" }: { navigate: Navigate; initialTab?: DashboardTab }) {
  const { t, locale, language } = useSiteTranslation();
  const [library, setLibrary] = useState<SpeakingLibraryItem[]>([]);
  const [coreLibrary, setCoreLibrary] = useState<SpeakingActivity[]>(() => coreFallbackActivities());
  const [sets, setSets] = useState<SpeakingSetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const activeTab = initialTab;
  const setActiveTab = (tab: DashboardTab) => navigate(tab === "tests" ? "/speak/teacher" : `/speak/teacher/${tab}`);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [skill, setSkill] = useState("all");
  const [source, setSource] = useState("all");
  const [sort, setSort] = useState("recent");
  const [coreView, setCoreView] = useState<CoreLibraryView>({ kind: "collections" });
  const [previewTemplate, setPreviewTemplate] = useState<SpeakingActivity | null>(null);
  const [workingTemplateId, setWorkingTemplateId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const [libraryResult, setsResult, templatesResult] = await Promise.allSettled([
      speakingApi.library(),
      speakingApi.sets(),
      speakingApi.templates()
    ]);
    const failures: string[] = [];
    if (libraryResult.status === "fulfilled") {
      setLibrary((libraryResult.value as { items: SpeakingLibraryItem[] }).items ?? []);
    } else {
      setLibrary([]);
      failures.push("My Speaking Tasks");
    }
    if (setsResult.status === "fulfilled") {
      setSets((setsResult.value as { items: SpeakingSetSummary[] }).items ?? []);
    } else {
      setSets([]);
      failures.push("My Sets");
    }
    if (templatesResult.status === "fulfilled") {
      const items = (templatesResult.value as { items?: unknown }).items;
      setCoreLibrary(isCompatibleCoreLibraryResponse(items) ? items : coreFallbackActivities());
    } else {
      setCoreLibrary(coreFallbackActivities());
    }
    setError(failures.length ? `Could not load ${failures.join(" or ")}. Built-in scenarios are still available.` : "");
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!previewTemplate) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewTemplate(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [previewTemplate]);

  const query = search.trim().toLocaleLowerCase();
  const matchesMetadata = (activity: SpeakingActivity) => {
    const resources = speakingScenarioResources(activity.scenarioResources);
    const haystack = [
      activity.title,
      activity.scenario,
      activity.aiRole,
      activity.studentRole,
      resources.category ?? "",
      resources.communicationSkills.join(" "),
      resources.studentGoal,
      resources.aiContext ?? ""
    ].join(" ").toLocaleLowerCase();
    const isBuiltIn = resources.builtIn === true || activity.teacherId === "speaking-template";
    const sourceMatches = activeTab === "core"
      ? isBuiltIn
      : source === "all" || (source === "built-in" ? isBuiltIn : !isBuiltIn);
    return (!query || haystack.includes(query))
      && (category === "all" || speakingCategory(activity) === category)
      && (skill === "all" || resources.communicationSkills.includes(skill))
      && sourceMatches;
  };
  const visibleItems = [...library]
    .filter((item) => matchesMetadata(item.activity))
    .sort((left, right) => sort === "az"
      ? left.activity.title.localeCompare(right.activity.title)
      : sort === "za"
        ? right.activity.title.localeCompare(left.activity.title)
        : Date.parse(right.lastSessionAt ?? right.activity.updatedAt) - Date.parse(left.lastSessionAt ?? left.activity.updatedAt));
  const lastCoreUse = (templateId: string) => Math.max(0, ...library
    .filter((item) => item.activity.scenarioResources?.sourceTemplateId === templateId)
    .map((item) => Date.parse(item.lastSessionAt ?? "") || 0));
  const coreScopeCollection = coreView.kind === "collections" ? undefined : coreView.collectionId;
  const coreScopeCategory = coreView.kind === "tasks" ? coreView.categoryId : undefined;
  const matchesCoreMetadata = (activity: SpeakingActivity) => {
    const resources = speakingScenarioResources(activity.scenarioResources);
    const haystack = [
      activity.title,
      activity.scenario,
      activity.aiRole,
      activity.studentRole,
      resources.libraryCollection ?? "",
      resources.category ?? "",
      resources.communicationSkills.join(" "),
      resources.studentGoal,
      resources.aiContext ?? "",
      resources.usefulVocabulary.join(" "),
      activity.targetExpressions.join(" ")
    ].join(" ").toLocaleLowerCase();
    return (!query || haystack.includes(query))
      && (!coreScopeCollection || speakingCollection(activity) === coreScopeCollection)
      && (!coreScopeCategory || resources.categoryId === coreScopeCategory)
      && (skill === "all" || resources.communicationSkills.includes(skill));
  };
  const visibleCore = [...coreLibrary]
    .filter(matchesCoreMetadata)
    .sort((left, right) => sort === "az"
      ? left.title.localeCompare(right.title)
      : sort === "za"
        ? right.title.localeCompare(left.title)
        : lastCoreUse(right.id) - lastCoreUse(left.id) || left.title.localeCompare(right.title));
  const openSessions = library.flatMap((item) => item.activeSession ? [{ activity: item.activity, session: item.activeSession }] : []);
  const completedItems = [...library]
    .filter((item) => !item.activeSession && (item.latestSessionStatus === "ended" || item.latestSessionStatus === "expired"))
    .sort((left, right) => Date.parse(right.lastSessionAt ?? "") - Date.parse(left.lastSessionAt ?? ""))
    .slice(0, 4);

  const addCoreTemplate = async (template: SpeakingActivity) => {
    setWorkingTemplateId(template.id);
    try {
      const { id: _templateId, teacherId: _teacherId, createdAt: _createdAt, updatedAt: _updatedAt, status: _status, ...input } = template;
      const resources = speakingScenarioResources(template.scenarioResources);
      const payload = {
        ...input,
        scenarioResources: {
          ...resources,
          builtIn: false,
          sourceTemplateId: template.id,
          communicationSkills: [...resources.communicationSkills],
          successConditions: [...resources.successConditions],
          suggestedSteps: [...resources.suggestedSteps],
          usefulVocabulary: [...resources.usefulVocabulary],
          referenceItems: resources.referenceItems.map((item) => ({ ...item }))
        }
      } satisfies SpeakingCreateActivityInput;
      const result = await speakingApi.createActivity(payload) as { activity: SpeakingActivity };
      setPreviewTemplate(null);
      navigate(`/speak/teacher/activity/${result.activity.id}`);
    } catch (useError) {
      window.alert(getErrorMessage(useError, "This built-in scenario could not be added to My Speaking Tasks."));
    } finally {
      setWorkingTemplateId("");
    }
  };

  const customizeTemplate = (template: SpeakingActivity) => {
    setPreviewTemplate(null);
    navigate(`/speak/teacher/create?templateId=${encodeURIComponent(template.id)}`);
  };

  const clearFilters = () => {
    setSearch("");
    setCategory("all");
    setSkill("all");
    setSource("all");
    setCoreView({ kind: "collections" });
  };

  const showCoreTaskResults = coreView.kind === "tasks" || Boolean(query) || skill !== "all";
  const currentCollection = coreView.kind === "collections"
    ? undefined
    : SPEAKING_LIBRARY_COLLECTION_DEFINITIONS.find((collection) => collection.id === coreView.collectionId);
  const currentCategory = coreView.kind === "tasks"
    ? SPEAKING_LIBRARY_CATEGORY_DEFINITIONS.find((categoryDefinition) => categoryDefinition.id === coreView.categoryId)
    : undefined;
  const collectionCount = (collectionId: SpeakingLibraryCollection) => coreLibrary.filter((activity) => speakingCollection(activity) === collectionId).length;
  const categoryCount = (categoryId: SpeakingLibraryCategoryId) => coreLibrary.filter((activity) => speakingScenarioResources(activity.scenarioResources).categoryId === categoryId).length;

  if (loading) return <TeacherLoading />;
  return (
    <div className="speaking-page-shell speaking-teacher-shell speaking-dashboard-shell">
      <main className="speaking-teacher-layout speaking-dashboard-layout">
        <section className="speaking-teacher-content speaking-library-page speaking-dashboard-page">
          <div className="speaking-dashboard-heading">
            <div>
              <span className="speaking-eyebrow"><Mic size={15} aria-hidden="true" />{" "}{t("Teacher workspace")}</span>
              <h1>{t("Speaking Tasks")}</h1>
              <p>{t("Create real communication tasks and collect evidence of what students can do.")}</p>
            </div>
            {activeTab !== "read-aloud" && <button className="speaking-primary-button speaking-new-test-button" type="button" onClick={() => navigate("/speak/teacher/create")}>
              <Plus size={18} aria-hidden="true" />{" "}{t("New Speaking Task")}</button>}
          </div>
          {error && <p className="speaking-error speaking-dashboard-error" role="status">{t(error)}</p>}
          <div className="speaking-library-tabs speaking-dashboard-tabs" role="tablist" aria-label={t("Speaking Tasks library")}>
            <button type="button" role="tab" aria-selected={activeTab === "tests"} className={activeTab === "tests" ? "is-active" : ""} onClick={() => setActiveTab("tests")}>{t("My Speaking Tasks")}{" "}<span>{library.length}</span>
            </button>
            <button type="button" role="tab" aria-selected={activeTab === "core"} className={activeTab === "core" ? "is-active" : ""} onClick={() => setActiveTab("core")}>{t("Core Library")}{" "}<span>{coreLibrary.length}</span>
            </button>
            <button id="speaking-read-aloud-tab" type="button" role="tab" aria-selected={activeTab === "read-aloud"} aria-controls="speaking-read-aloud-panel"
              className={activeTab === "read-aloud" ? "is-active" : ""} onClick={() => setActiveTab("read-aloud")}>{language === "ja" ? "音読チェック" : "Read Aloud"}</button>
            <button type="button" role="tab" aria-selected={false} onClick={() => navigate("/speak/teacher/sets")}>{t("My Sets")}{" "}<span>{sets.length}</span>
            </button>
          </div>
          {activeTab === "tests" ? (
            <>
              {openSessions.length > 0 && <section className="speaking-session-strip speaking-dashboard-live" aria-label={t("Active classroom sessions")}><div className="speaking-section-title"><div><span className="speaking-card-kicker">{t("Live now")}</span><h2>{t("Active classroom sessions")}</h2></div><span>{openSessions.length}{" "}{t("open")}</span></div>{openSessions.map(({ activity, session }) => <button className="speaking-session-row" key={session.id} type="button" onClick={() => navigate(`/speak/teacher/activity/${activity.id}?sessionId=${encodeURIComponent(session.id)}`)}><span className={`speaking-status-pill speaking-status-${session.status}`}>{session.status === "ready" ? t("Students joining") : session.status === "paused" ? t("Paused") : t("Running")}</span><strong>{activity.title}</strong><code>{session.joinCode}</code><span>{t("Open classroom")}{" "}<ArrowRight size={16} aria-hidden="true" /></span></button>)}</section>}
              <div className="speaking-section-title speaking-library-section-heading"><div><span className="speaking-card-kicker">{t("Your workspace")}</span><h2>{t("My Speaking Tasks")}</h2><p>{t("Launch a saved task, edit its conversation, or add it to a Set.")}</p></div><button type="button" className="speaking-text-button" onClick={() => setActiveTab("core")}>{t("Browse Core Library")}{" "}<ArrowRight size={15} aria-hidden="true" /></button></div>
              <SpeakingLibraryToolbar search={search} setSearch={setSearch} category={category} setCategory={setCategory} skill={skill} setSkill={setSkill} source={source} setSource={setSource} sort={sort} setSort={setSort} clearFilters={clearFilters} />
              {library.length ? visibleItems.length ? <div className="speaking-activity-list speaking-dashboard-activity-list">{visibleItems.map((item) => <TeacherActivityRow key={item.activity.id} item={item} sets={sets} navigate={navigate} onRefresh={load} />)}</div> : <SpeakingNoMatches onClear={clearFilters} /> : <div className="speaking-empty-card"><img className="speaking-empty-art" src="/assets/speaking/empty-performance-tests.webp" alt="" width={132} height={132} /><h2>{t("Create your first Speaking Task")}</h2><p>{t("Start with a core scenario or build an open-ended conversation from scratch.")}</p><button type="button" className="speaking-primary-button" onClick={() => setActiveTab("core")}>{t("Browse Core Library")}</button></div>}
              {completedItems.length > 0 && <section className="speaking-recent-sessions" aria-labelledby="recent-completed-sessions"><div className="speaking-section-title"><div><span className="speaking-card-kicker">{t("Classroom history")}</span><h2 id="recent-completed-sessions">{t("Recent completed sessions")}</h2></div><button type="button" className="speaking-text-button" onClick={() => navigate("/speak/teacher/reports")}>{t("View reports")}{" "}<ArrowRight size={15} aria-hidden="true" /></button></div><div className="speaking-recent-session-list">{completedItems.map((item) => <div className="speaking-recent-session" key={item.activity.id}><div><strong>{item.activity.title}</strong><span>{t(item.sessionCount === 1 ? "{value0} session" : "{value0} sessions", { value0: item.sessionCount })} · {item.lastSessionAt ? t("Completed {value0}", { value0: new Date(item.lastSessionAt).toLocaleDateString(locale) }) : t("Completed recently")}</span></div><span className="speaking-status-pill speaking-status-ended">{t("Completed")}</span></div>)}</div></section>}
            </>
          ) : activeTab === "read-aloud" ? (
            <SpeakingReadAloudTab onOpen={(activityId) => navigate(`/speak/teacher/activity/${encodeURIComponent(activityId)}?mode=read-aloud`)} />
          ) : (
            <section className="speaking-core-library" aria-labelledby="core-library-heading">
              {showCoreTaskResults ? (
                <>
                  <SpeakingCoreBreadcrumbs view={coreView} onNavigate={setCoreView} />
                  <div className="speaking-section-title speaking-library-section-heading"><div><span className="speaking-card-kicker">{t(currentCategory?.name) ?? t(currentCollection?.name) ?? t("Core Library")}</span><h2 id="core-library-heading">{query ? t("Search results") : t("Speaking Tasks")}</h2><p>{query ? t("Results across {value0}.", { value0: currentCategory?.name ?? currentCollection?.name ?? "the Core Library" }) : currentCategory?.description ?? t("Choose a ready-made speaking task to preview or adapt.")}</p></div><span className="speaking-core-count">{visibleCore.length}{" "}{t("shown")}</span></div>
                  <SpeakingLibraryToolbar search={search} setSearch={setSearch} category={category} setCategory={setCategory} skill={skill} setSkill={setSkill} source="built-in" setSource={() => undefined} sort={sort} setSort={setSort} clearFilters={clearFilters} coreOnly showCategory={false} />
                  {visibleCore.length ? <div className="speaking-core-grid">{visibleCore.map((template) => <SpeakingCoreCard key={template.id} template={template} showHierarchy={coreView.kind !== "tasks"} working={workingTemplateId === template.id} onPreview={() => setPreviewTemplate(template)} onUse={() => void addCoreTemplate(template)} onCustomize={() => customizeTemplate(template)} />)}</div> : <SpeakingNoMatches onClear={clearFilters} />}
                </>
              ) : coreView.kind === "collections" ? (
                <>
                  <div className="speaking-section-title speaking-library-section-heading"><div><span className="speaking-card-kicker">{t("Built-in scenarios")}</span><h2 id="core-library-heading">{t("Core Library")}</h2><p>{t("Ready-made speaking tasks for school and workplace English.")}</p></div><span className="speaking-core-count">{coreLibrary.length}{" "}{t("total")}</span></div>
                  <SpeakingLibraryToolbar search={search} setSearch={setSearch} category={category} setCategory={setCategory} skill={skill} setSkill={setSkill} source="built-in" setSource={() => undefined} sort={sort} setSort={setSort} clearFilters={clearFilters} coreOnly showCategory={false} />
                  <div className="speaking-collection-grid">{SPEAKING_LIBRARY_COLLECTION_DEFINITIONS.map((collection) => <SpeakingCollectionCard key={collection.id} collection={collection} count={collectionCount(collection.id)} onOpen={() => setCoreView({ kind: "categories", collectionId: collection.id })} />)}</div>
                </>
              ) : (
                <>
                  <SpeakingCoreBreadcrumbs view={coreView} onNavigate={setCoreView} />
                  <div className="speaking-section-title speaking-library-section-heading"><div><span className="speaking-card-kicker">{t("Collection")}</span><h2 id="core-library-heading">{t(currentCollection?.name)}</h2><p>{t(currentCollection?.description)}</p></div><span className="speaking-core-count">{currentCollection ? collectionCount(currentCollection.id) : 0}{" "}{t("tasks")}</span></div>
                  <SpeakingLibraryToolbar search={search} setSearch={setSearch} category={category} setCategory={setCategory} skill={skill} setSkill={setSkill} source="built-in" setSource={() => undefined} sort={sort} setSort={setSort} clearFilters={clearFilters} coreOnly showCategory={false} />
                  <div className="speaking-category-grid">{currentCollection?.categories.map((categoryDefinition) => <SpeakingCategoryCard key={categoryDefinition.id} category={categoryDefinition} count={categoryCount(categoryDefinition.id)} onOpen={() => setCoreView({ kind: "tasks", collectionId: categoryDefinition.collectionId, categoryId: categoryDefinition.id })} />)}</div>
                </>
              )}
            </section>
          )}
        </section>
      </main>
      {previewTemplate && <SpeakingCorePreview template={previewTemplate} working={workingTemplateId === previewTemplate.id} onClose={() => setPreviewTemplate(null)} onUse={() => void addCoreTemplate(previewTemplate)} onCustomize={() => customizeTemplate(previewTemplate)} />}
    </div>
  );
}

function SpeakingLibraryToolbar({
  search,
  setSearch,
  category,
  setCategory,
  skill,
  setSkill,
  source,
  setSource,
  sort,
  setSort,
  clearFilters,
  coreOnly = false,
  showCategory = true
}: {
  search: string;
  setSearch: (value: string) => void;
  category: string;
  setCategory: (value: string) => void;
  skill: string;
  setSkill: (value: string) => void;
  source: string;
  setSource: (value: string) => void;
  sort: string;
  setSort: (value: string) => void;
  clearFilters: () => void;
  coreOnly?: boolean;
  showCategory?: boolean;
}) {
  const { t } = useSiteTranslation();
  return <div className="speaking-library-toolbar speaking-dashboard-toolbar">
    <label className="speaking-task-search"><span className="sr-only">{t("Search scenarios")}</span><input aria-label={t("Search scenarios")} value={search} onChange={(event) => setSearch(event.target.value)} placeholder={coreOnly ? t("Search scenarios") : t("Search tasks, roles or scenarios")} /></label>
    {showCategory && <label><span className="sr-only">{t("Filter by category")}</span><select aria-label={t("Filter by category")} value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">{t("All categories")}</option>{SPEAKING_CATEGORIES.map((item) => <option key={item} value={item}>{t(item)}</option>)}</select></label>}
    <label><span className="sr-only">{t("Filter by communication skill")}</span><select aria-label={t("Filter by communication skill")} value={skill} onChange={(event) => setSkill(event.target.value)}><option value="all">{t("All skills")}</option>{SPEAKING_COMMUNICATION_SKILLS.map((item) => <option key={item} value={item}>{t(item)}</option>)}</select></label>
    {!coreOnly && <label><span className="sr-only">{t("Filter by source")}</span><select aria-label={t("Filter by source")} value={source} onChange={(event) => setSource(event.target.value)}><option value="all">{t("Built-in & My versions")}</option><option value="built-in">{t("Built-in")}</option><option value="mine">{t("My versions")}</option></select></label>}
    <label><span className="sr-only">{t("Sort Speaking Tasks")}</span><select aria-label={t("Sort Speaking Tasks")} value={sort} onChange={(event) => setSort(event.target.value)}><option value="recent">{t("Recently used")}</option><option value="az">A–Z</option><option value="za">Z–A</option></select></label>
    <button type="button" className="speaking-filter-icon" aria-label={t("Clear filters")} onClick={clearFilters}><SlidersHorizontal size={17} aria-hidden="true" /><span className="speaking-filter-label">{t("Clear filters")}</span></button>
  </div>;
}

function SpeakingNoMatches({ onClear }: { onClear: () => void }) {
  const { t } = useSiteTranslation();
  return <div className="speaking-empty-card speaking-no-matches"><h2>{t("No scenarios match")}</h2><p>{t("Try a different search or filter.")}</p><button type="button" className="speaking-outline-button" onClick={onClear}>{t("Clear filters")}</button></div>;
}

function SpeakingCoreBreadcrumbs({ view, onNavigate }: { view: CoreLibraryView; onNavigate: (view: CoreLibraryView) => void }) {
  const { t } = useSiteTranslation();
  const collection = view.kind === "collections" ? undefined : SPEAKING_LIBRARY_COLLECTION_DEFINITIONS.find((item) => item.id === view.collectionId);
  const category = view.kind === "tasks" ? SPEAKING_LIBRARY_CATEGORY_DEFINITIONS.find((item) => item.id === view.categoryId) : undefined;
  return <nav className="speaking-library-breadcrumbs" aria-label={t("Core Library location")}>
    <button type="button" onClick={() => onNavigate({ kind: "collections" })}>{t("Core Library")}</button>
    {collection && <><ChevronRight size={14} aria-hidden="true" /><button type="button" onClick={() => onNavigate({ kind: "categories", collectionId: collection.id })}>{t(collection.name)}</button></>}
    {category && <><ChevronRight size={14} aria-hidden="true" /><span aria-current="page">{t(category.name)}</span></>}
  </nav>;
}

function SpeakingCollectionCard({ collection, count, onOpen }: { collection: (typeof SPEAKING_LIBRARY_COLLECTION_DEFINITIONS)[number]; count: number; onOpen: () => void }) {
  const { t } = useSiteTranslation();
  return <button type="button" className="speaking-collection-card" onClick={onOpen}>
    <span className="speaking-collection-card-top"><span className="speaking-collection-card-kicker">{t("Collection")}</span><strong>{count}</strong></span>
    <span className="speaking-collection-card-title">{t(collection.name)}</span>
    <span className="speaking-collection-card-description">{t(collection.description)}</span>
    <span className="speaking-collection-card-audience">{t(collection.audience)}</span>
    <span className="speaking-collection-card-action">{t("Explore collection")}{" "}<ArrowRight size={16} aria-hidden="true" /></span>
  </button>;
}

function SpeakingCategoryCard({ category, count, onOpen }: { category: (typeof SPEAKING_LIBRARY_CATEGORY_DEFINITIONS)[number]; count: number; onOpen: () => void }) {
  const { t } = useSiteTranslation();
  return <button type="button" className="speaking-category-card" onClick={onOpen}>
    <span className="speaking-category-card-top"><span>{t(category.name)}</span><strong>{count}</strong></span>
    <span className="speaking-category-card-description">{t(category.description)}</span>
    <span className="speaking-category-card-action">{t("View tasks")}{" "}<ArrowRight size={16} aria-hidden="true" /></span>
  </button>;
}

function SpeakingCoreCard({ template, showHierarchy = false, working, onPreview, onUse, onCustomize }: { template: SpeakingActivity; showHierarchy?: boolean; working: boolean; onPreview: () => void; onUse: () => void; onCustomize: () => void }) {
  const { t } = useSiteTranslation();
  const resources = speakingScenarioResources(template.scenarioResources);
  return <article className="speaking-core-card">
    <div className="speaking-core-card-image">{resources.imageSrc ? <img src={resources.imageSrc} alt={resources.imageAlt ?? ""} loading="lazy" /> : <span className="speaking-core-card-placeholder" aria-hidden="true"><ClipboardCheck size={28} /></span>}<span>{t("Built-in")}</span></div>
    <div className="speaking-core-card-body"><div className="speaking-core-card-heading"><div>{showHierarchy && <span className="speaking-card-hierarchy">{t(SPEAKING_LIBRARY_COLLECTION_LABELS[resources.libraryCollection ?? "school-english"])} / {t(speakingCategory(template))}</span>}<span className="speaking-category-chip">{t(speakingCategory(template))}</span><h3>{template.title}</h3></div><span className="speaking-core-duration"><Clock3 size={14} aria-hidden="true" /> {t("{value0} min", { value0: speakingMinutes(template.durationSeconds) })}</span></div><p>{template.scenario}</p><div className="speaking-skill-tags" aria-label={t("Communication skills for {value0}", { value0: template.title })}>{speakingSkills(template).slice(0, 4).map((item) => <span key={item}>{t(item)}</span>)}</div><div className="speaking-core-card-footer"><span><UserRound size={14} aria-hidden="true" />{" "}{t("Speaking partner:")}{" "}{template.aiRole}</span><div><button type="button" className="speaking-outline-button" onClick={onPreview}>{t("Preview")}</button><button type="button" className="speaking-text-button" onClick={onCustomize}>{t("Customize")}</button><button type="button" className="speaking-row-launch" onClick={onUse} disabled={working}>{working ? t("Adding…") : t("Use as-is")}</button></div></div></div>
  </article>;
}

function SpeakingCorePreview({ template, working, onClose, onUse, onCustomize }: { template: SpeakingActivity; working: boolean; onClose: () => void; onUse: () => void; onCustomize: () => void }) {
  const { t } = useSiteTranslation();
  const previewRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    const preview = previewRef.current;
    if (!preview) return;
    const focusable = () => Array.from(preview.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input, select, textarea, [tabindex="0"]'));
    focusable()[0]?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0];
      const last = items.at(-1);
      if (event.shiftKey && (document.activeElement === first || document.activeElement === preview)) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    };
    const contain = (event: FocusEvent) => {
      if (event.target instanceof Node && !preview.contains(event.target)) (focusable()[0] ?? preview).focus();
    };
    preview.addEventListener("keydown", trap);
    document.addEventListener("focusin", contain);
    return () => {
      preview.removeEventListener("keydown", trap);
      document.removeEventListener("focusin", contain);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  const resources = speakingScenarioResources(template.scenarioResources);
  return <div className="speaking-preview-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
    <section ref={previewRef} tabIndex={-1} className="speaking-core-preview" role="dialog" aria-modal="true" aria-labelledby="speaking-preview-title">
      <button type="button" className="speaking-preview-close" onClick={onClose} aria-label={t("Close preview")}><X size={19} aria-hidden="true" /></button>
      <div className="speaking-preview-top">
        {resources.imageSrc ? <img src={resources.imageSrc} alt={resources.imageAlt ?? ""} /> : <div className="speaking-preview-placeholder" aria-hidden="true"><ClipboardCheck size={34} /></div>}
        <div><span className="speaking-card-hierarchy">{t(SPEAKING_LIBRARY_COLLECTION_LABELS[resources.libraryCollection ?? "school-english"])} / {t(speakingCategory(template))}</span><span className={`speaking-mode-badge speaking-mode-${template.mode}`}>{t(speakingModeLabel(template.mode))}</span><h2 id="speaking-preview-title">{template.title}</h2><p>{template.scenario}</p></div>
      </div>
      <div className="speaking-preview-grid">
        <div><span className="speaking-preview-label">{t("Student goal")}</span><p>{resources.studentGoal}</p></div>
        <div><span className="speaking-preview-label">{t("Learner role")}</span><p>{template.studentRole}</p></div>
        <div><span className="speaking-preview-label">{t("Speaking partner context")}</span><p>{resources.aiContext ?? t("Act as {value0} in this situation.", { value0: template.aiRole })}</p></div>
        <div><span className="speaking-preview-label">{t("Possible complication")}</span><p>{resources.possibleComplication ?? t("Respond naturally if the student takes a different direction.")}</p></div>
        <div><span className="speaking-preview-label">{t("Duration")}</span><p>{t("{value0} min", { value0: speakingMinutes(template.durationSeconds) })}{" "}{t("· Assessment by default")}</p></div>
        <div><span className="speaking-preview-label">{t("Target English")}</span><p>{t("Examples, not compulsory wording.")}</p><ul>{template.targetExpressions.map((expression) => <li key={expression}>{expression}</li>)}</ul></div>
        <div><span className="speaking-preview-label">{t("Success conditions")}</span><ul>{(resources.successConditions.length ? resources.successConditions : ["Communicate the main idea.", "Respond and keep the conversation moving."]).map((item) => <li key={item}>{item}</li>)}</ul></div>
        {resources.suggestedSteps.length > 0 && <div><span className="speaking-preview-label">{t("Suggested steps")}</span><ol>{resources.suggestedSteps.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ol></div>}
      </div>
      <SpeakingTextbookSupport resources={resources} />
      <SpeakingKeywords words={resources.usefulVocabulary} />
      <SpeakingReferenceSheet items={resources.referenceItems} />
      <div className="speaking-preview-skills"><span className="speaking-preview-label">{t("Speaking partner role")}</span><p>{template.aiRole}</p><span className="speaking-preview-label">{t("Assessment criteria")}</span><ul>{template.rubric.filter((criterion) => criterion.enabled).map((criterion) => <li key={criterion.id}><strong>{criterion.name}</strong>: {criterion.description}</li>)}</ul></div>
      <div className="speaking-preview-skills"><span className="speaking-preview-label">{t("Communication skills")}</span><div className="speaking-skill-tags">{speakingSkills(template).map((item) => <span key={item}>{t(item)}</span>)}</div></div>
      <SpeakingRubricGuide rubric={template.rubric} />
      <div className="speaking-preview-actions"><button type="button" className="speaking-outline-button" onClick={onClose}>{t("Close")}</button><button type="button" className="speaking-text-button" onClick={onCustomize}>{t("Customize")}</button><button type="button" className="speaking-primary-button" onClick={onUse} disabled={working}>{working ? t("Adding…") : t("Use as-is")}</button></div>
    </section>
  </div>;
}

function TeacherLoading() {
  const { t } = useSiteTranslation();
  return (
    <div className="speaking-empty-page">
      <LoaderCircle size={34} className="speaking-spin" aria-hidden="true" />
      <h1>{t("Loading teacher workspace")}</h1>
      <p>{t("Getting your speaking tasks…")}</p>
    </div>
  );
}

function TeacherActivityRow({
  item,
  sets,
  navigate,
  onRefresh,
}: {
  item: SpeakingLibraryItem;
  sets: SpeakingSetSummary[];
  navigate: Navigate;
  onRefresh: () => Promise<void>;
}) {
  const { t, locale } = useSiteTranslation();
  const activity = item.activity;
  const duplicate = async () => { try { await speakingApi.duplicateActivity(activity.id); await onRefresh(); } catch (error) { window.alert(getErrorMessage(error, "The Speaking Task could not be duplicated.")); } };
  const remove = async () => { if (!window.confirm(`Delete “${activity.title}”?\n\nExisting historical reports will remain available.`)) return; try { await speakingApi.deleteActivity(activity.id); await onRefresh(); } catch (error) { window.alert(getErrorMessage(error, "The Speaking Task could not be deleted.")); } };
  const addToSet = async (setId: string) => { if (!setId) return; try { await speakingApi.addToSet(setId, activity.id); await onRefresh(); } catch (error) { window.alert(getErrorMessage(error, "The Speaking Task could not be added to that Set.")); } };
  const resources = speakingScenarioResources(activity.scenarioResources);
  const isBuiltIn = resources.builtIn === true || activity.teacherId === "speaking-template";
  return <article className="speaking-activity-row"><SpeakingActivityThumbnail activity={activity} /><div className="speaking-activity-row-main"><div><strong>{activity.title}</strong><span>{activity.studentRole} · {t(speakingCategory(activity))}</span></div><p>{activity.scenario}</p><small>{t("{value0} min", { value0: speakingMinutes(activity.durationSeconds) })} · {activity.rubric.filter((criterion) => criterion.enabled).length}{" "}{t("criteria ·")}{" "}{t(item.sessionCount === 1 ? "{value0} session" : "{value0} sessions", { value0: item.sessionCount })}{item.lastSessionAt ? t(" · Last used {value0}", { value0: new Date(item.lastSessionAt).toLocaleDateString(locale) }) : ""}</small><div className="speaking-row-context-tags"><span className="speaking-mode-badge speaking-mode-badge-compact">{t(speakingModeLabel(activity.mode))}</span><span>{isBuiltIn ? t("Built-in") : t("My version")}</span>{speakingSkills(activity).slice(0, 2).map((item) => <span key={item}>{t(item)}</span>)}{item.setMemberships.map((set) => <span key={set.id}>{set.name}</span>)}</div></div><div className="speaking-activity-row-meta">{item.activeSession ? <span className={`speaking-status-pill speaking-status-${item.activeSession.status}`}>{item.activeSession.status === "ready" ? t("Students joining") : item.activeSession.status === "paused" ? t("Paused") : t("Live")}</span> : <span className="speaking-status-pill speaking-status-ready">{t("Ready to launch")}</span>}<span>{t("Speaking partner ·")}{" "}{activity.aiRole}</span></div><div className="speaking-activity-row-actions"><button type="button" className="speaking-row-launch" onClick={() => navigate(`/speak/teacher/activity/${activity.id}`)}>{item.activeSession ? t("Open") : t("Launch")}</button><button type="button" onClick={() => navigate(`/speak/teacher/activity/${activity.id}`)} aria-label={t("Open {value0}", { value0: activity.title })}><ChevronRight size={18} aria-hidden="true" /></button><details><summary aria-label={t("More actions for {value0}", { value0: activity.title })}><MoreHorizontal size={18} aria-hidden="true" /></summary><div className="speaking-overflow-menu"><button type="button" onClick={() => navigate(`/speak/teacher/activity/${activity.id}/edit`)}>{t("Edit")}</button><button type="button" onClick={() => void duplicate()}>{t("Duplicate")}</button><label>{t("Add to Set")}<select aria-label={t("Add {value0} to a Set", { value0: activity.title })} defaultValue="" onChange={(event) => void addToSet(event.target.value)}><option value="">{t("Choose a Set…")}</option>{sets.filter((set) => !item.setMemberships.some((membership) => membership.id === set.id)).map((set) => <option key={set.id} value={set.id}>{set.name}</option>)}</select></label><button type="button" className="is-danger" onClick={() => void remove()}><Trash2 size={15} aria-hidden="true" />{t("Delete")}</button></div></details></div></article>;
}

function SpeakingActivityThumbnail({ activity }: { activity: SpeakingActivity }) {
  const { t } = useSiteTranslation();
  const resources = speakingScenarioResources(activity.scenarioResources);
  return resources.imageSrc
    ? <img className="speaking-activity-thumbnail" src={resources.imageSrc} alt="" loading="lazy" />
    : <div className="speaking-activity-thumbnail speaking-activity-thumbnail-placeholder" aria-hidden="true"><ClipboardCheck size={25} />{speakingCollection(activity) === "workplace-english" && <span>{t("Workplace")}</span>}</div>;
}

const draftFromTemplate = (
  template: SpeakingActivity,
): SpeakingCreateActivityInput => {
  const isCoreTemplate = template.teacherId === "speaking-template" || template.scenarioResources?.builtIn === true;
  const mode = isCoreTemplate ? "assessment" : (template.mode ?? "assessment");
  return {
  title: template.title,
  scenario: template.scenario,
  aiRole: template.aiRole,
  studentRole: template.studentRole,
  level: template.level,
  difficulty: template.difficulty,
  nativeLanguage: template.nativeLanguage,
  durationSeconds: template.durationSeconds,
  identifierMode: template.identifierMode,
  mode,
  supportSettings: resolveSpeakingSupportSettings(template.supportSettings ?? recommendedSpeakingSupportSettings(mode)),
  targetExpressions: [...template.targetExpressions],
  rubric: template.rubric.map((criterion) => ({ ...criterion })),
  ...((template.context ?? template.scenarioResources?.context) ? { context: { ...(template.context ?? template.scenarioResources?.context) } } : {}),
  scenarioResources: (() => {
    const resources = speakingScenarioResources(template.scenarioResources);
    return {
      ...(resources.libraryCollection ? { libraryCollection: resources.libraryCollection } : {}),
      ...(resources.categoryId ? { categoryId: resources.categoryId } : {}),
      ...(resources.category ? { category: resources.category } : {}),
      ...(resources.teacherFocus ? { teacherFocus: resources.teacherFocus } : {}),
      communicationSkills: [...resources.communicationSkills],
      ...(resources.aiContext ? { aiContext: resources.aiContext } : {}),
      ...(resources.possibleComplication ? { possibleComplication: resources.possibleComplication } : {}),
      successConditions: [...resources.successConditions],
      builtIn: false,
      ...((resources.builtIn || template.teacherId === "speaking-template") ? { sourceTemplateId: template.id } : resources.sourceTemplateId ? { sourceTemplateId: resources.sourceTemplateId } : {}),
      openingLine: resources.openingLine,
      studentGoal: resources.studentGoal,
      suggestedSteps: [...resources.suggestedSteps],
      usefulVocabulary: [...resources.usefulVocabulary],
      ...(resources.exampleDialogue ? { exampleDialogue: resources.exampleDialogue } : {}),
      ...(resources.textbookReferences?.length ? { textbookReferences: resources.textbookReferences.map((reference) => ({ ...reference, pdfPages: [...reference.pdfPages] })) } : {}),
      referenceItems: resources.referenceItems.map((item) => ({ ...item })),
      ...(resources.imageSrc ? { imageSrc: resources.imageSrc } : {}),
      ...(resources.sceneBackground ? { sceneBackground: resources.sceneBackground } : {}),
      ...(resources.imageAlt ? { imageAlt: resources.imageAlt } : {})
    };
  })(),
  };
};

const blankSpeakingDraft = (): SpeakingCreateActivityInput => ({
  title: "",
  scenario: "",
  aiRole: "",
  studentRole: "",
  // These fields stay populated for the existing API contract while the
  // teacher-facing workflow is organized around scenarios and skills.
  level: "elementary",
  difficulty: "normal",
  nativeLanguage: "ja",
  durationSeconds: 180,
  identifierMode: "nickname",
  mode: "assessment",
  supportSettings: recommendedSpeakingSupportSettings("assessment"),
  targetExpressions: [],
  rubric: DEFAULT_SPEAKING_RUBRIC.map((criterion) => ({ ...criterion })),
  scenarioResources: {
    category: SPEAKING_CATEGORIES[0],
    studentGoal: ""
  }
});

function SpeakingCreateChoice({
  onBrowseCore,
  onStartScratch,
  onBack
}: {
  onBrowseCore: () => void;
  onStartScratch: () => void;
  onBack: () => void;
}) {
  const { t } = useSiteTranslation();
  return (
    <div className="speaking-page-shell speaking-teacher-shell speaking-dashboard-shell">
      <main className="speaking-teacher-layout speaking-dashboard-layout">
        <section className="speaking-teacher-content speaking-create-choice" aria-labelledby="speaking-create-choice-title">
          <button type="button" className="speaking-text-button speaking-create-back" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden="true" />{" "}{t("Back to Speaking Tasks")}</button>
          <span className="speaking-eyebrow"><Plus size={15} aria-hidden="true" />{" "}{t("New Speaking Task")}</span>
          <h1 id="speaking-create-choice-title">{t("How would you like to start?")}</h1>
          <p className="speaking-create-choice-intro">{t("Choose a complete real-world scenario to customise, or build an open-ended conversation for your class.")}</p>
          <div className="speaking-choice-grid">
            <button type="button" className="speaking-choice-card is-featured" onClick={onBrowseCore}>
              <span className="speaking-choice-icon"><ClipboardCheck size={22} aria-hidden="true" /></span>
              <span className="speaking-choice-card-copy"><strong>{t("Use the Core Library")}</strong><span>{t("Start with a ready-made School or Workplace speaking task, then adapt it for your learners.")}</span></span>
              <span className="speaking-choice-action">{t("Browse Core Library")}{" "}<ArrowRight size={16} aria-hidden="true" /></span>
            </button>
            <button type="button" className="speaking-choice-card" onClick={onStartScratch}>
              <span className="speaking-choice-icon"><Pencil size={22} aria-hidden="true" /></span>
              <span className="speaking-choice-card-copy"><strong>{t("Start from scratch")}</strong><span>{t("Write your own situation, set the student goal, and shape the classroom task in a few clear steps.")}</span></span>
              <span className="speaking-choice-action">{t("Build a new task")}{" "}<ArrowRight size={16} aria-hidden="true" /></span>
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}

const SPEAKING_DURATION_PRESETS = [120, 180, 300, 420] as const;

const SPEAKING_SUPPORT_OPTIONS: Array<{ key: keyof SpeakingSupportSettings; label: string; description: string }> = [
  { key: "showTargetExpressions", label: "Target expressions", description: "Show useful expressions and keywords for this task." },
  { key: "showContext", label: "Context", description: "Show reference facts, maps, images, menus or other task material." },
  { key: "showTranscript", label: "Conversation transcript", description: "Let students read the conversation while speaking." },
  { key: "allowReplay", label: "Replay partner", description: "Let students replay the partner’s latest message." },
  { key: "allowHelp", label: "Help", description: "Let students request an extra hint during the task." }
];

function SpeakingDurationField({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const { t } = useSiteTranslation();
  const isCustom = !SPEAKING_DURATION_PRESETS.includes(
    value as (typeof SPEAKING_DURATION_PRESETS)[number],
  );
  return (
    <label>{t("Speaking time")}<select
        value={isCustom ? "custom" : String(value)}
        onChange={(event) =>
          onChange(
            event.target.value === "custom"
              ? isCustom
                ? value
                : 240
              : Number(event.target.value),
          )
        }
      >
        <option value={120}>{t("2 minutes")}</option>
        <option value={180}>{t("3 minutes")}</option>
        <option value={300}>{t("5 minutes")}</option>
        <option value={420}>{t("7 minutes")}</option>
        <option value="custom">{t("Custom")}</option>
      </select>
      {isCustom && (
        <div className="speaking-custom-duration">
          <input
            type="number"
            min={2}
            max={7}
            step={1}
            value={Math.round(value / 60)}
            onChange={(event) => {
              const minutes = Number(event.target.value);
              onChange(
                (Number.isFinite(minutes)
                  ? Math.min(7, Math.max(2, Math.round(minutes)))
                  : 2) * 60,
              );
            }}
            aria-label={t("Custom speaking time in minutes")}
          />
          <span>{t("minutes")}</span>
        </div>
      )}
    </label>
  );
}

function SpeakingCreatePage({
  navigate,
  activityId,
}: {
  navigate: Navigate;
  activityId?: string;
}) {
  const { t } = useSiteTranslation();
  const editing = Boolean(activityId);
  const templateId = typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("templateId") ?? "";
  const initialTemplate = coreFallbackActivities().find((template) => template.id === templateId) ?? coreFallbackActivities()[9]!;
  const [draft, setDraft] = useState<SpeakingCreateActivityInput>(() => draftFromTemplate(initialTemplate));
  const [createMode, setCreateMode] = useState(() => editing || Boolean(templateId));
  const expressionIds = useRef<string[]>([]);
  const isDirtyRef = useRef(false);
  const expressionId = (index: number) => expressionIds.current[index] ?? (expressionIds.current[index] = crypto.randomUUID());
  const [newExpression, setNewExpression] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadingActivity, setLoadingActivity] = useState(editing);
  const [activityLoadFailed, setActivityLoadFailed] = useState(false);
  const contextImageInputRef = useRef<HTMLInputElement>(null);
  const [uploadingContextImage, setUploadingContextImage] = useState(false);
  const [contextImageError, setContextImageError] = useState("");
  const leaveBuilder = (nextPath: string) => {
    if (isDirtyRef.current && !window.confirm("Leave this Speaking Task? Unsaved changes will be lost.")) return;
    navigate(nextPath);
  };
  const update = <K extends keyof SpeakingCreateActivityInput>(
    key: K,
    value: SpeakingCreateActivityInput[K],
  ) => {
    isDirtyRef.current = true;
    setFormError("");
    setDraft((current) => ({ ...current, [key]: value }));
  };
  // Keep spaces, blank lines and empty fields intact until the save boundary.
  const resourceDraft = { ...speakingScenarioResources(), ...draft.scenarioResources };
  const contextDraft = draft.context;
  const selectedMode: SpeakingMode = draft.mode ?? "assessment";
  const selectedSupportSettings = resolveSpeakingSupportSettings(draft.supportSettings ?? recommendedSpeakingSupportSettings(selectedMode));
  const updateResources = (patch: SpeakingScenarioResources) =>
    update("scenarioResources", { ...resourceDraft, ...patch });
  const updateContext = (patch: Partial<SpeakingContext>) =>
    update("context", { ...(draft.context ?? {}), ...patch });
  const removeContext = async () => {
    const assetId = draft.context?.assetId;
    update("context", undefined);
    setContextImageError("");
    if (!assetId) return;
    try {
      await speakingApi.deleteContextImage(assetId);
    } catch (removeError) {
      setContextImageError(getErrorMessage(removeError, "The image was removed from this task, but its stored asset could not be cleaned up yet."));
    }
  };
  const uploadContextImage = async (file: File) => {
    setContextImageError("");
    if (!(["image/jpeg", "image/png", "image/webp"] as string[]).includes(file.type)) {
      setContextImageError("Choose a JPEG, PNG, or WebP image.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setContextImageError("That image is too large. Choose an image smaller than 10 MB.");
      return;
    }
    const previousAssetId = draft.context?.assetId;
    setUploadingContextImage(true);
    try {
      const result = await speakingApi.uploadContextImage(file);
      const image = result.image;
      const currentContext = draft.context ?? {};
      const fallbackAlt = currentContext.alt?.trim() || currentContext.description?.trim() || `Visual support for ${draft.title.trim() || "this speaking task"}`;
      update("context", {
        ...currentContext,
        assetId: image.id,
        imageUrl: speakingApi.contextImageUrl(image.id),
        type: "photo",
        alt: fallbackAlt,
        title: currentContext.title?.trim() || "Context image"
      });
      if (previousAssetId && previousAssetId !== image.id) {
        try { await speakingApi.deleteContextImage(previousAssetId); } catch { /* Historical snapshots keep the old asset available. */ }
      }
    } catch (uploadError) {
      setContextImageError(getErrorMessage(uploadError, "The image could not be uploaded. Please try another file."));
    } finally {
      setUploadingContextImage(false);
    }
  };
  const updateSupportSetting = (key: keyof SpeakingSupportSettings, value: boolean) =>
    update("supportSettings", { ...selectedSupportSettings, [key]: value });
  const applyRecommendedSupport = () => update("supportSettings", recommendedSpeakingSupportSettings(selectedMode));
  const updateCriterion = (
    index: number,
    patch: Partial<SpeakingRubricCriterion>,
  ) =>
    update(
      "rubric",
      draft.rubric.map((criterion, candidateIndex) =>
        candidateIndex === index ? { ...criterion, ...patch } : criterion,
      ),
    );
  const addExpression = () => {
    if (!newExpression.trim() || draft.targetExpressions.length >= 12) return;
    update("targetExpressions", [
      ...draft.targetExpressions,
      newExpression.trim(),
    ]);
    setNewExpression("");
  };
  useEffect(() => {
    if (activityId || !templateId) return;
    let cancelled = false;
    void speakingApi
      .templates()
      .then((payload) => {
        if (cancelled || isDirtyRef.current) return;
        const template = ((payload as { items?: SpeakingActivity[] }).items ?? []).find((item) => item.id === templateId);
        if (template) {
          setDraft(draftFromTemplate(template));
          isDirtyRef.current = false;
        }
      })
      .catch(() => {
        // The complete built-in fallback is already in the initial draft.
      });
    return () => {
      cancelled = true;
    };
  }, [activityId, templateId]);
  useEffect(() => {
    if (!activityId) return;
    let cancelled = false;
    void speakingApi
      .activity(activityId)
      .then((payload) => {
        if (cancelled) return;
        const activity = (payload as { activity: SpeakingActivity }).activity;
        setDraft(draftFromTemplate(activity));
        isDirtyRef.current = false;
        setLoadingActivity(false);
      })
      .catch((loadError) => {
        if (cancelled) return;
        setFormError(
          getErrorMessage(loadError, "This activity could not be loaded."),
        );
        setActivityLoadFailed(true);
        setLoadingActivity(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activityId]);
  useEffect(() => {
    if (!createMode) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!isDirtyRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [createMode, saving]);
  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || activityLoadFailed) return;
    if (!draft.title.trim() || !draft.scenario.trim() || !draft.aiRole.trim() || !draft.studentRole.trim()) {
      setFormError("Task name, speaking situation, partner role, and student role are required.");
      return;
    }
    if (!resourceDraft.studentGoal.trim()) {
      setFormError("Add a student goal so the task has a clear assessment target.");
      return;
    }
    if (!draft.rubric.some((criterion) => criterion.enabled)) {
      setFormError("Choose at least one rubric skill.");
      return;
    }
    setSaving(true);
    try {
      const normalizedResources = speakingScenarioResources({
        ...draft.scenarioResources,
        studentGoal: resourceDraft.studentGoal,
        successConditions: resourceDraft.successConditions.length ? resourceDraft.successConditions : [resourceDraft.studentGoal]
      });
      const payloadInput = { ...draft, scenarioResources: normalizedResources };
      const payload = (
        editing && activityId
          ? await speakingApi.updateActivity(activityId, payloadInput)
          : await speakingApi.createActivity(payloadInput)
      ) as { activity: SpeakingActivity };
      isDirtyRef.current = false;
      navigate(`/speak/teacher/activity/${payload.activity.id}`);
    } catch (createError) {
      setFormError(
        getErrorMessage(
          createError,
          editing
            ? "The activity could not be updated. Please try again."
            : "The activity could not be saved. Please try again.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };
  if (loadingActivity) return <TeacherLoading />;
  if (activityLoadFailed) return <MissingSpeakingSession navigate={navigate} message={formError} />;
  if (!editing && !templateId && !createMode) {
    return <SpeakingCreateChoice onBrowseCore={() => navigate("/speak/teacher/core")} onStartScratch={() => { setDraft(blankSpeakingDraft()); setCreateMode(true); }} onBack={() => navigate("/speak/teacher")} />;
  }
  return (
    <div className="speaking-page-shell speaking-teacher-shell">
      <main className="speaking-teacher-layout">
        <form className="speaking-builder" onSubmit={handleCreate}>
          <div className="speaking-builder-header">
            <div>
              <span className="speaking-eyebrow">
                  <Edit3 size={15} aria-hidden="true" />{" "}{t("Speaking task")}</span>
              <h1>{editing ? t("Edit Speaking Task") : t("Create a Speaking Task")}</h1>
              <p>
                {editing
                  ? t("Update the reusable activity. Existing classroom sessions keep their original setup.")
                  : t("Adapt a conversation from your textbook. Save the task, then launch it for your class.")}
              </p>
            </div>
            <div className="speaking-builder-header-actions">
              <button
                type="button"
                className="speaking-text-button"
                onClick={() =>
                  leaveBuilder(
                    editing && activityId
                      ? `/speak/teacher/activity/${activityId}`
                      : "/speak/teacher",
                  )
                }
              >
                <ArrowLeft size={15} aria-hidden="true" />{t("Back")}</button>
              <button
                type="submit"
                className="speaking-primary-button"
                disabled={saving}
              >
                {saving ? (
                  <LoaderCircle
                    size={17}
                    className="speaking-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Check size={17} aria-hidden="true" />
                )}
                {editing ? t("Save changes") : t("Create task")}
              </button>
            </div>
          </div>
          <section id="speaking-template" className="speaking-builder-card">
            <div className="speaking-builder-card-heading">
              <div>
                  <span className="speaking-card-kicker">{t("Start with a task")}</span>
                <h2>{t("Pick a familiar conversation")}</h2>
              </div>
               <span className="speaking-builder-step">{t("Optional")}</span>
            </div>
            <div className="speaking-template-grid">
              {coreFallbackActivities().map((template) => (
                <button
                  type="button"
                  className={`speaking-template-card${draft.title === template.title ? " is-selected" : ""}`}
                  key={template.id}
                  onClick={() => {
                    if (isDirtyRef.current && !window.confirm("Replace your unsaved changes with this template?")) return;
                    isDirtyRef.current = true;
                    setFormError("");
                    setDraft(draftFromTemplate(template));
                  }}
                >
                  {template.scenarioResources?.imageSrc ? <img className="speaking-template-image" src={template.scenarioResources.imageSrc} alt="" width={52} height={52} loading="lazy" /> : <span className="speaking-template-image speaking-template-image-placeholder" aria-hidden="true"><ClipboardCheck size={21} /></span>}
                  <span className="speaking-template-copy">
                    <strong>{template.title}</strong>
                    <small>{template.scenario}</small>
                    <small>{t(speakingCategory(template))} · {speakingSkills(template).slice(0, 2).map((skill) => t(skill)).join(" · ")}</small>
                  </span>
                  {draft.title === template.title && (
                    <Check size={16} aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>
          </section>
          <section id="speaking-situation" className="speaking-builder-card">
            <div className="speaking-builder-card-heading">
              <div>
                <span className="speaking-card-kicker">{t("The conversation")}</span>
                <h2>{t("Give students a clear situation")}</h2>
              </div>
               <span className="speaking-builder-step">01</span>
            </div>
            <div className="speaking-builder-form-grid">
              <label>{t("Task name")}<input
                  value={draft.title}
                  onChange={(event) => update("title", event.target.value)}
                />
              </label>
              <label>{t("Speaking partner role")}<input
                  value={draft.aiRole}
                  onChange={(event) => update("aiRole", event.target.value)}
                />
              </label>
              <label>{t("Student role")}<input
                  value={draft.studentRole}
                  onChange={(event) =>
                    update("studentRole", event.target.value)
                  }
                />
              </label>
              <label className="speaking-span-2">{t("Speaking situation")}<textarea
                  value={draft.scenario}
                  onChange={(event) => update("scenario", event.target.value)}
                  rows={3}
                />
              </label>
              <label className="speaking-span-2">{t("Student goal")}<textarea
                  value={resourceDraft.studentGoal}
                  onChange={(event) => updateResources({ studentGoal: event.target.value })}
                  placeholder={t("What should the student accomplish in this conversation?")}
                  rows={2}
                />
                <small>{t("This is the main requirement used to assess the task.")}</small>
              </label>

            </div>
          </section>
          <section id="speaking-language" className="speaking-builder-card">
            <div className="speaking-builder-card-heading">
              <div>
                <span className="speaking-card-kicker">{t("Target English")}</span>
                <h2>{t("Help students prepare")}</h2>
              </div>
              <span className="speaking-builder-step">{t("Optional")}</span>
            </div>
            <section className="speaking-context-editor speaking-span-2" aria-labelledby="speaking-context-editor-title">
              <input
                ref={contextImageInputRef}
                className="speaking-visually-hidden-file-input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void uploadContextImage(file);
                }}
              />
              <div className="speaking-resource-editor-heading">
                <div>
                  <span className="speaking-card-kicker">{t("Optional visual support")}</span>
                  <h3 id="speaking-context-editor-title">{t("Context image")}</h3>
                  <p>{t("Add an image students can use during the task. Maps, menus, photos and timetables work well.")}</p>
                </div>
              </div>
              {contextDraft ? (
                <>
                  <div className="speaking-context-editor-preview">
                    {contextDraft.imageUrl ? <img src={contextDraft.imageUrl} alt={contextDraft.alt ?? t("Context image preview")} loading="lazy" /> : <div className="speaking-context-editor-empty">{t("No image uploaded yet.")}</div>}
                    <div><strong>{contextDraft.title || t("Context image")}</strong><span>{contextDraft.description || t("Students can use this visual while speaking.")}</span><small>{contextDraft.assetId ? t("Uploaded image") : t("Built-in image")}{" "}{t("· Student support")}</small></div>
                  </div>
                  <div className="speaking-context-editor-actions">
                    <button type="button" className="speaking-outline-button" onClick={() => contextImageInputRef.current?.click()} disabled={uploadingContextImage}>
                      {uploadingContextImage ? <LoaderCircle size={16} className="speaking-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                      {uploadingContextImage ? t("Uploading…") : t("Replace image")}
                    </button>
                    <button type="button" className="speaking-text-button speaking-context-remove" onClick={() => void removeContext()} disabled={uploadingContextImage}>{t("Remove image")}</button>
                  </div>
                  <label className="speaking-context-instruction">{t("Student instruction")}{" "}<small>{t("(optional)")}</small>
                    <textarea rows={2} value={contextDraft.description ?? ""} onChange={(event) => updateContext({ description: event.target.value || undefined })} placeholder={t("Use the menu to choose what you want to order.")} />
                  </label>
                </>
              ) : (
                <div className="speaking-context-editor-empty-state">
                  <p>{t("Add an image students can use during the task.")}</p>
                  <button type="button" className="speaking-outline-button" onClick={() => contextImageInputRef.current?.click()} disabled={uploadingContextImage}>
                    {uploadingContextImage ? <LoaderCircle size={16} className="speaking-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                    {uploadingContextImage ? t("Uploading…") : t("Add image")}
                  </button>
                </div>
              )}
              {contextImageError && <p className="speaking-error" role="alert">{contextImageError}</p>}
            </section>
            <div className="speaking-target-english-heading">
              <div><span className="speaking-card-kicker">{t("Target English")}</span><p>{t("Optional phrases students may use.")}</p></div>
            </div>
            <div className="speaking-expression-editor">
              {draft.targetExpressions.map((expression, index) => (
                <div
                  className="speaking-expression-chip"
                  key={expressionId(index)}
                >
                  <MessageCircle size={16} aria-hidden="true" />
                  <input
                    value={expression}
                    aria-label={t("Target expression {value0}", { value0: index + 1 })}
                    onChange={(event) =>
                      update(
                        "targetExpressions",
                        draft.targetExpressions.map((item, candidateIndex) =>
                          candidateIndex === index ? event.target.value : item,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() => {
                      expressionIds.current.splice(index, 1);
                      update("targetExpressions", draft.targetExpressions.filter((_, candidateIndex) => candidateIndex !== index));
                    }}
                    aria-label={t("Remove {value0}", { value0: expression })}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                </div>
              ))}
              <div className="speaking-add-expression">
                <input
                  value={newExpression}
                  aria-label={t("New target expression")}
                  onChange={(event) => setNewExpression(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addExpression();
                    }
                  }}
                  placeholder={t("Add an expression")}
                />
                <button
                  type="button"
                  className="speaking-outline-button"
                  onClick={addExpression}
                >
                  <Plus size={16} aria-hidden="true" />{t("Add")}</button>
              </div>
            </div>
          </section>
          <section id="speaking-settings" className="speaking-builder-card">
            <div className="speaking-builder-card-heading">
              <div>
                  <span className="speaking-card-kicker">{t("Classroom settings")}</span>
                  <h2>{t("Choose how the class will use it")}</h2>
                </div>
              <span className="speaking-builder-step">02</span>
            </div>
            <section className="speaking-mode-support-config speaking-span-2" aria-labelledby="speaking-mode-title">
              <div className="speaking-mode-config-heading">
                <div>
                  <span className="speaking-card-kicker">{t("Mode and student support")}</span>
                  <h3 id="speaking-mode-title">{t("How will students use this task?")}</h3>
                  <p>{t("Choose the conditions that fit the classroom goal. Changing the mode keeps your current custom support choices.")}</p>
                </div>
                <span className={`speaking-mode-badge speaking-mode-${selectedMode}`}>{t(speakingModeLabel(selectedMode))}</span>
              </div>
              <fieldset className="speaking-mode-picker">
                <legend className="sr-only">{t("Speaking task mode")}</legend>
                <div className="speaking-mode-option-grid">
                  {SPEAKING_MODES.map((mode) => <label className={`speaking-mode-option${selectedMode === mode ? " is-selected" : ""}`} key={mode}>
                    <input type="radio" name="speaking-mode" value={mode} checked={selectedMode === mode} onChange={() => update("mode", mode)} />
                    <span><strong>{t(SPEAKING_MODE_LABELS[mode])}</strong><small>{t(speakingModeDescription(mode))}</small></span>
                  </label>)}
                </div>
              </fieldset>
              <fieldset className="speaking-support-picker">
                <legend>{t("Student support")}</legend>
                <p>{t("Choose what students can use while speaking. Context and target English may be part of the task, so you decide what is appropriate.")}</p>
                <div className="speaking-support-option-list">
                  {SPEAKING_SUPPORT_OPTIONS.map((option) => <label key={option.key}>
                    <input type="checkbox" checked={selectedSupportSettings[option.key]} onChange={(event) => updateSupportSetting(option.key, event.target.checked)} />
                    <span><strong>{t(option.label)}</strong><small>{t(option.description)}</small></span>
                  </label>)}
                </div>
                <div className="speaking-support-recommendation">
                  <p>{selectedMode === "practice" ? t("Practice starts with all support available.") : t("Assessment starts with transcript, replay and Help off. You can turn them on when they are appropriate for the task.")}</p>
                  <button type="button" className="speaking-outline-button" onClick={applyRecommendedSupport}>{t("Use recommended settings")}</button>
                </div>
              </fieldset>
            </section>
            <div className="speaking-settings-grid">
              <SpeakingDurationField
                value={draft.durationSeconds}
                onChange={(value) => update("durationSeconds", value)}
              />
              <label>{t("Feedback language")}<select
                  value={draft.nativeLanguage}
                  onChange={(event) =>
                    update(
                      "nativeLanguage",
                      event.target.value as SpeakingNativeLanguage,
                    )
                  }
                >
                  {SPEAKING_NATIVE_LANGUAGES.map((language) => (
                    <option key={language} value={language}>
                      {t(SPEAKING_NATIVE_LANGUAGE_LABELS[language])}
                    </option>
                  ))}
                </select>
              </label>
              <label>{t("Student identification")}<select
                  value={draft.identifierMode}
                  onChange={(event) =>
                    update(
                      "identifierMode",
                      event.target.value as SpeakingIdentifierMode,
                    )
                  }
                >
                  {SPEAKING_IDENTIFIER_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {t(SPEAKING_IDENTIFIER_MODE_LABELS[mode])}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>
          <section id="speaking-rubric" className="speaking-builder-card speaking-advanced-card">
            <details className="speaking-advanced-settings">
              <summary>{t("Advanced settings")}{" "}<span>{t("Task metadata, conversation guidance, image details, and rubric customization")}</span></summary>
              <div className="speaking-advanced-content">
                <div className="speaking-resource-editor">
                  <div className="speaking-resource-grid">
                    <label>{t("Opening line")}<input value={resourceDraft.openingLine} onChange={(event) => updateResources({ openingLine: event.target.value })} />
                    </label>
                    <label>{t("Speaking partner context")}<textarea rows={2} value={resourceDraft.aiContext ?? ""} onChange={(event) => updateResources({ aiContext: event.target.value || undefined })} placeholder={t("What your speaking partner knows, wants, or can offer in this situation")} />
                    </label>
                    <label>{t("Possible complication")}<textarea rows={2} value={resourceDraft.possibleComplication ?? ""} onChange={(event) => updateResources({ possibleComplication: event.target.value || undefined })} placeholder={t("A natural change or problem the speaking partner may introduce")} />
                    </label>
                    <label>{t("Success conditions")}{" "}<small>{t("(one per line)")}</small>
                      <textarea rows={3} value={resourceDraft.successConditions.join("\n")} onChange={(event) => updateResources({ successConditions: event.target.value.split(/\r?\n/u) })} placeholder={t("Leave blank to use the Student goal.")} />
                    </label>
                    <label className="speaking-span-2">{t("Suggested steps")}{" "}<small>{t("(one per line)")}</small>
                      <textarea rows={4} value={resourceDraft.suggestedSteps.join("\n")} onChange={(event) => updateResources({ suggestedSteps: event.target.value.split(/\r?\n/u) })} />
                    </label>
                    <label>{t("Useful vocabulary")}{" "}<small>{t("(one per line)")}</small>
                      <textarea rows={4} value={resourceDraft.usefulVocabulary.join("\n")} onChange={(event) => updateResources({ usefulVocabulary: event.target.value.split(/\r?\n/u) })} />
                    </label>
                    <label className="speaking-span-2">{t("Example dialogue")}
                      <textarea aria-label={t("Example dialogue")} rows={6} maxLength={2400} value={resourceDraft.exampleDialogue ?? ""} onChange={(event) => updateResources({ exampleDialogue: event.target.value || undefined })} placeholder={t("You: ...\nPartner: ...")} />
                      <small>{t("Optional language support, not a required script. Use bracketed placeholders for task details.")}</small>
                    </label>
                    <label>{t("Reference material")}{" "}<small>{t("(one item per line: label | detail)")}</small>
                      <textarea rows={4} value={resourceDraft.referenceItems.map((item) => item.detail !== undefined ? `${item.label}|${item.detail}` : item.label).join("\n")} onChange={(event) => updateResources({ referenceItems: event.target.value.split(/\r?\n/u).map((line) => { const [label, ...detail] = line.split("|"); return { label: label ?? "", ...(detail.length ? { detail: detail.join("|") } : {}) }; }) })} />
                    </label>
                  </div>
                </div>
                {contextDraft && (
                  <div className="speaking-context-advanced">
                    <div className="speaking-advanced-subheading">
                      <strong>{t("Advanced image details")}</strong>
                      <span>{t("Optional metadata retained for built-in and uploaded visuals.")}</span>
                    </div>
                    <div className="speaking-context-editor-fields">
                      <label>{t("Context title")}<input value={contextDraft.title ?? ""} onChange={(event) => updateContext({ title: event.target.value || undefined })} placeholder={t("Museum map")} /></label>
                      <label>{t("Context type")}<select value={contextDraft.type ?? "photo"} onChange={(event) => updateContext({ type: event.target.value as SpeakingContext["type"] })}>{SPEAKING_CONTEXT_TYPES.map((type) => <option key={type} value={type}>{t(type)}</option>)}</select></label>
                      <label className="speaking-span-2">{t("Alt text")}<textarea rows={2} value={contextDraft.alt ?? ""} onChange={(event) => updateContext({ alt: event.target.value || undefined })} placeholder={t("A simple map showing the nearby museum")} /></label>
                    </div>
                  </div>
                )}
                <div className="speaking-advanced-grid">
                  <label>{t("Task category")}<select value={resourceDraft.category ?? SPEAKING_CATEGORIES[0]} onChange={(event) => updateResources({ category: event.target.value })}>
                      {SPEAKING_CATEGORIES.map((item) => <option key={item} value={item}>{t(item)}</option>)}
                    </select>
                  </label>
                  <label>{t("Additional focus or class content")}<textarea value={resourceDraft.teacherFocus ?? ""} onChange={(event) => updateResources({ teacherFocus: event.target.value })} maxLength={500} rows={2} placeholder={t("Optional vocabulary or follow-up questions.")} />
                  </label>
                </div>
                <div className="speaking-builder-card-heading"><div><span className="speaking-card-kicker">{t("Evaluation rubric")}</span><h2>{t("Customize the standard rubric")}</h2></div><span className="speaking-builder-step">{t("Advanced")}</span></div>
            <p className="speaking-rubric-intro">{draft.rubric.some((criterion) => criterion.enabled && speakingCriterionMax(criterion.id) === 5)
              ? t("See the scoring guide for the point scale. Insufficient speech is left unscored.")
              : t("Each enabled criterion is scored from 0 to 4, with conversation evidence. Insufficient speech is left unscored.")}</p>
            <SpeakingRubricGuide rubric={draft.rubric} />
            <div className="speaking-rubric-editor-heading">
              <div>
                <span className="speaking-card-kicker">{t("Editable rubric")}</span>
                <p>{t("Keep the skills that matter for this activity. Pronunciation scoring is not included.")}</p>
              </div>
              <button
                type="button"
                className="speaking-outline-button"
                disabled={draft.rubric.length >= 10}
                onClick={() =>
                  update("rubric", [
                    ...draft.rubric,
                    {
                      id: `custom-${Date.now()}`,
                      name: "New skill",
                      description: "What should students show?",
                      enabled: true,
                    },
                  ])
                }
              >
                <Plus size={16} aria-hidden="true" />{t("Add criterion")}</button>
            </div>
            <div className="speaking-rubric-editor">
              {draft.rubric.map((criterion, index) => (
                <div
                  className={`speaking-rubric-row${criterion.enabled ? " is-enabled" : ""}`}
                  key={criterion.id}
                >
                  <label className="speaking-rubric-toggle">
                    <input
                      type="checkbox"
                      aria-label={t("Evaluate {value0}", { value0: criterion.name })}
                      checked={criterion.enabled}
                      onChange={(event) =>
                        updateCriterion(index, {
                          enabled: event.target.checked,
                        })
                      }
                    />
                    <span>{criterion.enabled ? t("On") : t("Off")}</span>
                  </label>
                  <div>
                    <input
                      aria-label={t("{value0} name", { value0: criterion.name })}
                      value={criterion.name}
                      onChange={(event) =>
                        updateCriterion(index, { name: event.target.value })
                      }
                    />
                    <textarea
                      aria-label={t("{value0} description", { value0: criterion.name })}
                      rows={2}
                      value={criterion.description}
                      onChange={(event) =>
                        updateCriterion(index, {
                          description: event.target.value,
                        })
                      }
                    />
                  </div>
                  <button
                    type="button"
                    className="speaking-icon-button speaking-danger-icon"
                    onClick={() =>
                      update(
                        "rubric",
                        draft.rubric.filter(
                          (_, candidateIndex) => candidateIndex !== index,
                        ),
                      )
                    }
                    aria-label={t("Remove {value0}", { value0: criterion.name })}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
              </div>
            </details>
          </section>
          <section id="speaking-review" className="speaking-builder-card speaking-review-card">
             <div className="speaking-builder-card-heading"><div><span className="speaking-card-kicker">{t("Review & save")}</span><h2>{draft.title || t("Your Speaking Task")}</h2></div><span className="speaking-builder-step">03</span></div>
            <p>{draft.scenario}</p><dl className="speaking-review-facts"><div><dt>{t("Mode")}</dt><dd><span className={`speaking-mode-badge speaking-mode-${selectedMode}`}>{t(speakingModeLabel(selectedMode))}</span></dd></div><div className="speaking-review-support-fact"><dt>{t("Student support")}</dt><dd>{t(speakingSupportSummary({ mode: selectedMode, supportSettings: selectedSupportSettings }, t))}</dd></div><div><dt>{t("Speaking time")}</dt><dd>{formatDuration(draft.durationSeconds)}</dd></div><div><dt>{t("Student identification")}</dt><dd>{t(SPEAKING_IDENTIFIER_MODE_LABELS[draft.identifierMode])}</dd></div><div><dt>{t("Evaluation")}</dt><dd>{draft.rubric.filter((criterion) => criterion.enabled).length}{" "}{draft.rubric.some((criterion) => criterion.enabled && speakingCriterionMax(criterion.id) === 5)
              ? t("criteria · {value0} points total", { value0: draft.rubric.filter((criterion) => criterion.enabled).reduce((total, criterion) => total + speakingCriterionMax(criterion.id), 0) })
              : t("criteria · 4 points each")}</dd></div></dl>
            <p>{t("Save this reusable task. On the next screen, launch a session to get your class code.")}</p>
          </section>
          {formError && (
            <p className="speaking-error speaking-builder-error" role="alert">
              {formError}
            </p>
          )}
          <div className="speaking-builder-footer">
            <p>
              <ShieldIcon />
              <span>{t("Activities are saved to your teacher workspace. Classroom join codes are created only when you launch a session.")}</span>
            </p>
            <button
              type="submit"
              className="speaking-primary-button"
              disabled={saving}
            >
              <Check size={17} aria-hidden="true" />
              {editing ? t("Save changes") : t("Create task")}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}

function SpeakingActivityPage({
  navigate,
  activityId,
  results,
  edit,
}: {
  navigate: Navigate;
  activityId: string;
  results: boolean;
  edit: boolean;
}) {
  if (results)
    return <SpeakingResultsPage navigate={navigate} activityId={activityId} />;
  if (edit)
    return <SpeakingCreatePage navigate={navigate} activityId={activityId} />;
  return (
    <SpeakingActivityDetailPage navigate={navigate} activityId={activityId} />
  );
}

function SpeakingActivityDetailPage({
  navigate,
  activityId,
}: {
  navigate: Navigate;
  activityId: string;
}) {
  const { t, locale, language } = useSiteTranslation();
  const [activity, setActivity] = useState<SpeakingActivity>();
  const [sessions, setSessions] = useState<SpeakingSession[]>([]);
  const [error, setError] = useState("");
  const [roster, setRoster] = useState<SpeakingRosterResponse>();
  const [rosterSearch, setRosterSearch] = useState("");
  const [rosterFilter, setRosterFilter] = useState<SpeakingRosterStatus | "all">("all");
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState("");
  const [localSpeechEnabled, setLocalSpeechEnabled] = useState(false);
  const [localTranscription, setLocalTranscription] = useState(false);
  const [structuredEnabled, setStructuredEnabled] = useState(false);
  const [adaptiveEnabled, setAdaptiveEnabled] = useState(false);
  const [readingEnabled, setReadingEnabled] = useState(false);
  const [launchMode, setLaunchMode] = useState<"standard" | "structured" | "reading">();
  const [keepReadingDraft, setKeepReadingDraft] = useState(false);
  const [readingSelection, setReadingSelection] = useState<{ passageId: string; rubric: SpeakingReadingRubric }>();
  const [adaptivePlan, setAdaptivePlan] = useState(emptyAdaptivePlan);
  const [independentOnly, setIndependentOnly] = useState(false);
  const [structuredSelected, setStructuredSelected] = useState(false);
  const [structuredScript, setStructuredScript] = useState("");
  const hasLaunchModes = readingEnabled || adaptiveEnabled;
  const fromReadAloud = new URLSearchParams(window.location.search).get("mode") === "read-aloud";
  const defaultsToReading = readingEnabled && (fromReadAloud || sessions[0]?.reading);
  const selectedMode = launchMode ?? (defaultsToReading ? "reading" : independentOnly ? structuredEnabled ? "structured" : "reading" : "standard");
  const readingMode = readingEnabled && selectedMode === "reading";
  const useStructured = structuredEnabled && (hasLaunchModes ? selectedMode === "structured" : independentOnly || structuredSelected);
  const adaptiveValid = !useStructured || !adaptiveEnabled || SpeakingStructuredPlanSchema.safeParse(adaptivePlan).success;
  const canLaunch = readingMode ? Boolean(readingSelection) : (!independentOnly || useStructured) && adaptiveValid;
  const changeLaunchMode = (mode: NonNullable<typeof launchMode>) => {
    if (readingMode) setKeepReadingDraft(true);
    setLaunchMode(mode);
  };
  const load = useCallback(async () => {
    try {
      const [activityPayload, sessionPayload] = await Promise.all([
        speakingApi.activity(activityId),
        speakingApi.sessions(activityId),
      ]);
      setActivity((activityPayload as { activity: SpeakingActivity }).activity);
      setLocalSpeechEnabled((activityPayload as { localSpeechEnabled?: boolean }).localSpeechEnabled === true);
      setStructuredEnabled((activityPayload as { structuredEnabled?: boolean }).structuredEnabled === true);
      setAdaptiveEnabled((activityPayload as { adaptiveEnabled?: boolean }).adaptiveEnabled === true);
      setReadingEnabled((activityPayload as { readingEnabled?: boolean }).readingEnabled === true);
      setIndependentOnly((activityPayload as { independentOnly?: boolean }).independentOnly === true);
      const nextSessions = (sessionPayload as { sessions: SpeakingSession[] }).sessions;
      const selectedId = new URLSearchParams(window.location.search).get("sessionId");
      setSessions(selectedId ? [...nextSessions].sort((a, b) => Number(b.id === selectedId) - Number(a.id === selectedId)) : nextSessions);
    } catch (loadError) {
      setError(
        getErrorMessage(loadError, "This activity could not be loaded."),
      );
    }
  }, [activityId]);
  useEffect(() => {
    void load();
  }, [load]);
  const [copied, setCopied] = useState(false);
  const [projecting, setProjecting] = useState(false);
  const [copyError, setCopyError] = useState("");
  const [working, setWorking] = useState(false);
  const latestSessionId = sessions[0]?.id;
  const loadRoster = useCallback(async (sessionId: string, signal?: AbortSignal) => {
    try {
      const next = await speakingApi.roster(sessionId, signal) as SpeakingRosterResponse;
      if (signal?.aborted) return;
      setRoster(next);
      setRosterError("");
    } catch (loadError) {
      if (signal?.aborted) return;
      setRosterError(getErrorMessage(loadError, "The live roster could not be loaded."));
    } finally {
      if (!signal?.aborted) setRosterLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!latestSessionId) {
      setRoster(undefined);
      setRosterLoading(false);
      setRosterError("");
      return;
    }
    const controller = new AbortController();
    let inFlight = false;
    setRosterLoading(true);
    const poll = async () => {
      if (inFlight || controller.signal.aborted) return;
      inFlight = true;
      try {
        await loadRoster(latestSessionId, controller.signal);
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const timerId = window.setInterval(() => void poll(), 5_000);
    return () => {
      controller.abort();
      window.clearInterval(timerId);
    };
  }, [latestSessionId, loadRoster]);
  if (!activity)
    return error ? (
      <MissingSpeakingSession navigate={navigate} message={t(error)} />
  ) : (
      <TeacherLoading />
    );
  const resourceDetails = speakingScenarioResources(activity.scenarioResources);
  const latest = roster && roster.session.id === sessions[0]?.id && (roster.session.revision ?? 0) >= (sessions[0]?.revision ?? 0) ? roster.session : sessions[0];
  const shareable = Boolean(
    latest && ["ready", "active", "paused"].includes(latest.status),
  );
  const shareUrl = shareable
    ? `${window.location.origin}/speak/join/${latest!.joinCode}`
    : "";
  const run = async (action: () => Promise<unknown>) => {
    setWorking(true);
    setError("");
    try {
      await action();
      await load();
      if (latest) await loadRoster(latest.id);
    } catch (actionError) {
      setError(
        getErrorMessage(
          actionError,
          "The classroom session could not be updated.",
        ),
      );
    } finally {
      setWorking(false);
    }
  };
  const endLatestSession = () => {
    if (
      !latest ||
      !window.confirm(
        `End speaking session ${latest.joinCode}? Students will not be able to continue this classroom run.`,
      )
    )
      return;
    void run(() => speakingApi.endSession(latest.id));
  };
  const copyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopyError("");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopyError("Copy did not work. Select and copy the join link below.");
      setCopied(false);
    }
  };
  return (
    <div className="speaking-page-shell speaking-teacher-shell">
      <main className="speaking-teacher-layout">
        <section className="speaking-share-page">
          <button
            type="button"
            className="speaking-text-button"
            onClick={() => navigate(fromReadAloud ? "/speak/teacher/read-aloud" : "/speak/teacher")}
          >
            <ArrowLeft size={16} aria-hidden="true" />{fromReadAloud ? (language === "ja" ? "音読チェックに戻る" : "Back to Read Aloud") : t("All activities")}</button>
          <div className="speaking-share-header">
            <div>
              <span className="speaking-eyebrow">
                <Check size={15} aria-hidden="true" />{" "}
                {latest ? t("Classroom session") : t("Reusable activity")}
              </span>
              <h1>{activity.title}</h1>
              <p>{activity.scenario}</p>
              <div className="speaking-activity-mode-summary"><span className={`speaking-mode-badge speaking-mode-${activity.mode}`}>{t(speakingModeLabel(activity.mode))}</span><span>{t(speakingSupportSummary(activity, t))}</span></div>
            </div>
            {(latest || !hasLaunchModes || canLaunch) && <span
              className={`speaking-status-pill speaking-status-${latest?.status ?? "ready"}`}
            >
              {latest ? t(latest.status) : t("Ready to launch")}
            </span>}
          </div>
          {error && (
            <p className="speaking-error" role="alert">
              {t(error)}
            </p>
          )}
          {projecting && shareable && latest && <SpeakingProjector activity={activity} session={latest} shareUrl={shareUrl} roster={roster} stale={Boolean(rosterError)} onClose={() => setProjecting(false)} />}
          {latest && <div className="speaking-share-actions">
            {shareable && <button type="button" className="speaking-outline-button" onClick={() => setProjecting(true)}><Monitor size={17} aria-hidden="true" />{t("Project join screen")}</button>}

            {latest.status === "ready" && (
              <button
                type="button"
                className="speaking-primary-button"
                disabled={working}
                onClick={() =>
                  void run(() => speakingApi.startSession(latest.id))
                }
              >{t("Start session")}</button>
            )}
            {latest.status === "active" && (
              <button
                type="button"
                className="speaking-outline-button"
                disabled={working}
                onClick={() =>
                  void run(() => speakingApi.pauseSession(latest.id))
                }
              >{t("Pause session")}</button>
            )}
            {latest.status === "paused" && (
              <button
                type="button"
                className="speaking-primary-button"
                disabled={working}
                onClick={() =>
                  void run(() => speakingApi.resumeSession(latest.id))
                }
              >{t("Resume session")}</button>
            )}
            {shareable && (
                <button
                  type="button"
                  className="speaking-outline-button"
                  disabled={working}
                  onClick={endLatestSession}
                >{t("End session")}</button>
              )}
            <button
              type="button"
              className="speaking-outline-button"
              onClick={() =>
                navigate(
                  `/speak/teacher/activity/${activity.id}/results?sessionId=${encodeURIComponent(latest.id)}`,
                )
              }
            >
              <Trophy size={17} aria-hidden="true" />{t("View results")}</button>
          </div>}
          <details className="speaking-session-instructions" open={!shareable || latest?.status === "ready"}>
          <summary>{shareable ? t("Join instructions · {value0}", { value0: latest!.joinCode }) : t("Launch a classroom session")}</summary>
          <div className="speaking-share-grid">
            <section className={`speaking-share-card speaking-share-code-card${!shareable && hasLaunchModes ? " speaking-launch-config" : ""}`}>
              {shareable ? (
                <>
                  <div>
                    <span className="speaking-card-kicker">{t("参加コード / QRコード")}</span>
                    <h2>
                      {latest!.status === "ready"
                        ? t("Students are joining")
                        : latest!.status === "paused" ? t("Speaking Task paused") : t("Speaking Task running")}
                    </h2>
                    <p>{t("Scan the QR code or enter this short code at")}{" "}
                      <strong>{t("/speak/join")}</strong>.
                    </p>
                  </div>
                  <div className="speaking-share-visual">
                    <QRCodeSVG
                      value={shareUrl}
                      size={172}
                      bgColor="#ffffff"
                      fgColor="#12214b"
                      level="M"
                    />
                    <div className="speaking-join-code-block">
                      <small>{t("Session code")}</small>
                      <strong>{latest!.joinCode}</strong>
                      <button
                        type="button"
                        onClick={copyShareUrl}
                        aria-label={t("Copy join URL")}
                      >
                        {copied ? (
                          <Check size={18} aria-hidden="true" />
                        ) : (
                          <Copy size={18} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                  {copyError && <p className="speaking-error" role="alert">{t(copyError)}</p>}
                  <div className="speaking-share-link">
                    <input aria-label={t("Student join link")} value={shareUrl} readOnly onFocus={(event) => event.currentTarget.select()} />
                    <button
                      className="speaking-outline-button"
                      type="button"
                      onClick={copyShareUrl}
                    >
                      {copied ? t("Copied") : t("Copy link")}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className={hasLaunchModes ? "speaking-launch-fields" : undefined}>
                    {!hasLaunchModes && <span className="speaking-card-kicker">
                      {latest
                        ? t("Launch a new classroom run")
                        : t("Launch a classroom run")}
                    </span>}
                    <h2>
                      {hasLaunchModes ? (language === "ja" ? "クラスの課題を設定" : "Set up your session") : latest
                        ? t("Ready for another class?")
                        : t("Ready when you are")}
                    </h2>
                    {!hasLaunchModes && <p>{t("Launching creates a new secure session code. This activity itself stays reusable.")}</p>}
                    {hasLaunchModes && <fieldset disabled={working} className="speaking-launch-modes">
                      <legend>{language === "ja" ? "課題の種類" : "Session type"}</legend>
                      <div>
                        {!independentOnly && <label><input type="radio" name="speaking-launch-mode" checked={selectedMode === "standard"} onChange={() => changeLaunchMode("standard")} /><span>{language === "ja" ? "会話" : "Conversation"}</span></label>}
                        {structuredEnabled && <label><input type="radio" name="speaking-launch-mode" checked={useStructured} onChange={() => changeLaunchMode("structured")} /><span>{language === "ja" ? "分岐する会話" : "Adaptive conversation"}</span></label>}
                        {readingEnabled && <label><input type="radio" name="speaking-launch-mode" checked={readingMode} onChange={() => changeLaunchMode("reading")} /><span>{language === "ja" ? "音読チェック" : "Read Aloud"}</span></label>}
                      </div>
                    </fieldset>}
                    {readingEnabled && (readingMode || keepReadingDraft) && <div hidden={!readingMode}>
                      <SpeakingReadingSetup onChange={setReadingSelection} disabled={working || !readingMode} />
                    </div>}
                    {!hasLaunchModes && structuredEnabled && <label>
                      <input type="checkbox" checked={useStructured} disabled={working || independentOnly} onChange={(event) => setStructuredSelected(event.target.checked)} />
                      {" "}{t("Structured conversation (experimental)")}
                    </label>}
                    {useStructured && adaptiveEnabled && <SpeakingAdaptiveEditor activityId={activity.id} disabled={working} plan={adaptivePlan} setPlan={setAdaptivePlan} />}
                    {useStructured && !adaptiveEnabled && <label>{t("Questions and objectives")}
                      <textarea rows={4} maxLength={4000} value={structuredScript} onChange={(event) => setStructuredScript(event.target.value)} aria-describedby="structured-script-help" />
                      <small id="structured-script-help">{t("Leave blank to reuse the activity opening and default follow-ups. For each custom step, enter question | objective | concept cues separated by commas | optional follow-up. Use @question in the cues field to invite a student question.")}</small>
                    </label>}
                    {!readingMode && localSpeechEnabled && !useStructured && <label className={hasLaunchModes ? "speaking-reading-check" : undefined}>
                      <input type="checkbox" checked={localTranscription} disabled={working} onChange={(event) => setLocalTranscription(event.target.checked)} />
                      {" "}{t("Use on-device speech recognition (pilot)")}
                    </label>}
                    {!readingMode && localSpeechEnabled && !useStructured && localTranscription && <p>{t("Share the join code before class so students can prepare. Confirm that the configured conversation and evaluation service is permitted for this class. Results are provisional.")}</p>}
                  </div>
                  <div className={hasLaunchModes ? "speaking-launch-footer" : "speaking-launch-legacy-action"}>
                  {hasLaunchModes && <p role="status">{readingMode && !readingSelection
                    ? (language === "ja" ? "英文を選び、配点の合計を100%にしてください。" : "Choose a passage and make sure the rubric totals 100%.")
                    : !adaptiveValid
                      ? (language === "ja" ? "各質問の質問文・目標と、終了条件を確認してください。" : "Check each question, its objective and the session limits.")
                      : (language === "ja" ? "開始すると、生徒用の参加コードが発行されます。" : "Launching creates the student join code.")}</p>}
                  <button
                    type="button"
                    className="speaking-primary-button"
                    disabled={working || !canLaunch}
                    onClick={() =>
                      void run(async () => {
                        const steps = structuredScript.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean).map((line): SpeakingStructuredPlan["steps"][number] => {
                          const [question, objective, cues = "", followUp] = line.split("|").map((field) => field.trim());
                          return { question, objective, concepts: cues === "@question" ? [] : cues.split(",").map((cue) => cue.trim()).filter(Boolean), kind: cues === "@question" ? "question" : "answer", ...(followUp ? { followUp } : {}) };
                        });
                        await speakingApi.launchSession(activity.id, undefined, !readingMode && !useStructured && localSpeechEnabled && localTranscription,
                          useStructured ? (adaptiveEnabled ? adaptivePlan : steps.length ? { steps } : {}) : undefined,
                          readingMode ? readingSelection : undefined);
                        setLocalTranscription(false);
                        if (readingMode) {
                          setKeepReadingDraft(false);
                          setReadingSelection(undefined);
                        }
                        // A new classroom run must replace any historical session selection.
                        const url = new URL(window.location.href);
                        url.searchParams.delete("sessionId");
                        window.history.replaceState({}, "", url);
                      })
                    }
                  >
                    <Play size={17} aria-hidden="true" />{t("Launch session")}</button>
                  </div>
                </>
              )}
            </section>
          </div>
          </details>
          {latest && (
            <SpeakingRosterCard
              roster={roster}
              loading={rosterLoading}
              error={rosterError}
              search={rosterSearch}
              filter={rosterFilter}
              onSearch={setRosterSearch}
              onFilter={setRosterFilter}
            />
          )}
            {!latest && <section className="speaking-share-card"><span className="speaking-card-kicker">{t("Your next steps")}</span><h2>{t("Bring your class together")}</h2><ol className="speaking-launch-steps"><li>{t("Launch a session to get a join code.")}</li><li>{t("Share the code and wait for students to join.")}</li><li>{t("Start the session when everyone is ready.")}</li></ol></section>}

          <details className="speaking-setup-details">
            <summary>{t("Activity setup")}{" "}<span>{t("Roles, target English and settings")}</span></summary>
            <section className="speaking-share-card">
              <div className="speaking-share-card-heading">
                <span className="speaking-card-kicker">{t("Activity setup")}</span>
                <button
                  type="button"
                  className="speaking-icon-button"
                  onClick={() =>
                    navigate(`/speak/teacher/activity/${activity.id}/edit`)
                  }
                  aria-label={t("Edit activity")}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                <span className="speaking-edit-label">{t("Edit Activity")}</span>
              </div>
              <dl className="speaking-activity-facts">
                <div>
                  <dt>{t("Speaking partner role")}</dt>
                  <dd>{activity.aiRole}</dd>
                </div>
                <div>
                  <dt>{t("Student role")}</dt>
                  <dd>{activity.studentRole}</dd>
                </div>
                <div>
                  <dt>{t("Category")}</dt>
                  <dd>{resourceDetails.category ?? t("Everyday Communication")}</dd>
                </div>
                <div>
                  <dt>{t("Communication skills")}</dt>
                  <dd>{resourceDetails.communicationSkills.length ? resourceDetails.communicationSkills.join(", ") : t("Conversation skills")}</dd>
                </div>
                <div>
                  <dt>{t("Speaking time")}</dt>
                  <dd>{formatDuration(activity.durationSeconds)}</dd>
                </div>
                <div>
                  <dt>{t("Feedback")}</dt>
                  <dd>
                    {t(SPEAKING_NATIVE_LANGUAGE_LABELS[activity.nativeLanguage])}
                  </dd>
                </div>
              </dl>
              <div className="speaking-share-targets">
                <span>{t("Target English")}</span>
                <div>
                  {activity.targetExpressions.map((expression) => (
                    <span key={expression}>{expression}</span>
                  ))}
                </div>
              </div>
            </section>
          </details>
          {sessions.length > 1 && (
            <section className="speaking-share-card speaking-previous-sessions">
              <div className="speaking-share-card-heading">
                <span className="speaking-card-kicker">{t("Other sessions")}</span>
              </div>
              {sessions.slice(1).map((session) => (
                <button
                  className="speaking-results-table-row"
                  type="button"
                  key={session.id}
                  onClick={() =>
                    navigate(
                      `/speak/teacher/activity/${activity.id}/results?sessionId=${encodeURIComponent(session.id)}`,
                    )
                  }
                >
                  <span>{new Date(session.createdAt).toLocaleString(locale)}</span>
                  <code>{session.joinCode}</code>
                  <span
                    className={`speaking-status-pill speaking-status-${session.status}`}
                  >
                    {t(session.status)}
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              ))}
            </section>
          )}
        </section>
      </main>
    </div>
  );
}

function RosterIcon({ status }: { status: SpeakingRosterStatus }) {
  const Icon = status === "error" ? AlertCircle : status === "finished" ? ClipboardCheck : status === "ready" ? CircleCheck : status === "practicing" ? Mic : status === "joined" ? UserRound : Clock3;
  return <Icon className={`speaking-roster-icon status-${status}`} size={17} aria-hidden="true" />;
}

function SpeakingProjector({ activity, session, shareUrl, roster, stale, onClose }: { activity: SpeakingActivity; session: SpeakingSession; shareUrl: string; roster?: SpeakingRosterResponse; stale: boolean; onClose: () => void }) {
  const { t } = useSiteTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const returnFocus = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => { dialog?.close(); returnFocus?.focus(); };
  }, []);
  return createPortal(<dialog ref={dialogRef} className="speaking-projector speaking-app" aria-labelledby="speaking-projector-title" onCancel={onClose}>
    <header><div className="speaking-projector-brand-lockup"><GyakutenEigoBrand className="speaking-projector-brand" /><span>{t("Speaking Task")}</span></div><button type="button" onClick={onClose}>{t("Close projection")}</button></header>
    <main><span className={`speaking-status-pill speaking-status-${session.status}`}>{session.status === "ready" ? t("Students are joining") : session.status === "paused" ? t("Speaking Task paused") : t("Speaking Task running")}</span><span className={`speaking-mode-badge speaking-mode-${activity.mode}`}>{t(speakingModeLabel(activity.mode))}</span><h1 id="speaking-projector-title">{activity.title}</h1><p>{t("Scan the QR code or enter the code below.")}</p>
    <div className="speaking-projector-join"><QRCodeSVG value={shareUrl} size={240} marginSize={3} level="M" /><div><span>{t("Session code")}</span><strong>{session.joinCode}</strong><p>{window.location.origin}{t("/speak/join")}</p></div></div>
    <div className="speaking-projector-counts" role="status"><span><strong>{roster?.items.length ?? "—"}</strong>{" "}{t("joined")}</span><span><strong>{roster?.counts.ready ?? "—"}</strong>{" "}{t("ready")}</span><span><strong>{roster?.counts.error ?? "—"}</strong>{" "}{t("need attention")}</span></div>
    {stale && <p role="alert">{t("Class counts may be out of date. Updates are retrying.")}</p>}
    <p>{session.status === "ready" ? t("Check your microphone, then wait for your teacher.") : session.status === "paused" ? t("Please wait for your teacher to resume.") : t("Work on your own device. Use Help if you need a hint.")}</p></main>
  </dialog>, document.body);
}

function SpeakingRosterCard({
  roster,
  loading,
  error,
  search,
  filter,
  onSearch,
  onFilter,
}: {
  roster?: SpeakingRosterResponse;
  loading: boolean;
  error: string;
  search: string;
  filter: SpeakingRosterStatus | "all";
  onSearch: (value: string) => void;
  onFilter: (value: SpeakingRosterStatus | "all") => void;
}) {
  const { t, locale } = useSiteTranslation();
  const query = search.trim().toLocaleLowerCase();
  const items = (roster?.items ?? []).filter((item) => {
    const display = item.participant.displayIdentifier ?? `Student ${item.participant.id.slice(0, 6)}`;
    return (filter === "all" || item.status === filter) &&
      (!query || display.toLocaleLowerCase().includes(query));
  }).sort((a, b) => Number(b.status === "error") - Number(a.status === "error") || (a.participant.displayIdentifier ?? a.participant.id).localeCompare(b.participant.displayIdentifier ?? b.participant.id, undefined, { numeric: true }));
  const readiness = roster?.session.localTranscription ? Object.entries(localReadinessLabels).map(([status, label]) => ({
    label, count: roster.items.filter((item) => item.participant.localSpeechReadiness === status).length
  })) : undefined;
  return (
    <section className="speaking-roster-card" aria-labelledby="speaking-roster-title">
      <div className="speaking-roster-heading">
        <div>
          <span className="speaking-card-kicker">{t("Live classroom")}</span>
          <h2 id="speaking-roster-title">{t("Class monitor")}</h2>
          <p>{roster ? t("{value0} students joined · Private teacher view", { value0: roster.items.length }) : t("The roster will update as students join.")}</p>
        </div>
        <span className={`speaking-status-pill speaking-status-${roster?.session.status ?? "ready"}`}>
          {t(roster?.session.status ?? "loading")}
        </span>
      </div>
      {readiness && <div className="speaking-roster-counts" aria-label={t("On-device preparation summary")}>
        {readiness.map(({ label, count }) => <span className="speaking-roster-count" key={label}><strong>{count}</strong> <span>{t(label)}</span></span>)}
      </div>}
      <div className="speaking-roster-counts" aria-label={t("Roster counts")}>
        {rosterStatusOrder.map((status) => (
          <button type="button" className={`speaking-roster-count status-${status}`} key={status} aria-pressed={filter === status} onClick={() => onFilter(filter === status ? "all" : status)}>
            <strong>{roster?.counts[status] ?? 0}</strong>
            <span>{t(ROSTER_STATUS_LABELS[status])}</span>
          </button>
        ))}
      </div>
      <div className="speaking-roster-toolbar">
        <label>
          <span className="sr-only">{t("Search classroom roster")}</span>
          <input
            aria-label={t("Search classroom roster")}
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder={t("Search students")}
          />
        </label>
        <label>
          <span className="sr-only">{t("Filter classroom roster")}</span>
          <select
            aria-label={t("Filter classroom roster")}
            value={filter}
            onChange={(event) => onFilter(event.target.value as SpeakingRosterStatus | "all")}
          >
            <option value="all">{t("All statuses")}</option>
            {rosterStatusOrder.map((status) => <option key={status} value={status}>{t(ROSTER_STATUS_LABELS[status])}</option>)}
          </select>
        </label>
        <span className="speaking-roster-refreshing" role="status">{loading ? t("Updating…") : error ? t("Updates interrupted") : t("Refreshes every 5 seconds")}</span>
      </div>
      {error && <p className="speaking-error" role="alert">{t(error)} {roster ? t("Showing the last received roster; updates will retry automatically.") : t("Retrying automatically.")}</p>}
      {!roster && error ? null : !roster && loading ? (
        <p className="speaking-roster-empty">{t("Loading live roster…")}</p>
      ) : items.length ? (
        <div className="speaking-roster-list" role="list">
          {items.map((item) => {
            const display = item.participant.displayIdentifier ?? `Student ${item.participant.id.slice(0, 6)}`;
            return (
              <div className="speaking-roster-row" role="listitem" key={item.participant.id}>
                <RosterIcon status={item.status} />
                <div>
                  <strong>{display}</strong>
                  {roster?.session.localTranscription && item.participant.localSpeechReadiness && <small className="speaking-device-readiness-row">{t(localReadinessLabels[item.participant.localSpeechReadiness])}</small>}
                </div>
                <span className={`speaking-roster-status status-${item.status}`}>{t(ROSTER_STATUS_LABELS[item.status])}</span>
                <time dateTime={item.latestActivityAt}>{t(formatRosterActivity(item.latestActivityAt, locale))}</time>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="speaking-roster-empty">{roster?.items.length ? t("No students match this view. Clear the search or select All statuses.") : t("Waiting for your class. Share the QR or code to invite students.")}</p>
      )}
    </section>
  );
}

function SpeakingResultsPage({
  navigate,
  activityId,
}: {
  navigate: Navigate;
  activityId: string;
}) {
  const { t, locale, language } = useSiteTranslation();
  const [activity, setActivity] = useState<SpeakingActivity>();
  const [sessions, setSessions] = useState<SpeakingSession[]>([]);
  const [sessionId, setSessionId] = useState(
    () => new URLSearchParams(window.location.search).get("sessionId") ?? "",
  );
  const [payload, setPayload] = useState<SessionResultsResponse>();
  const [error, setError] = useState("");
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultsSearch, setResultsSearch] = useState("");
  const [resultsFilter, setResultsFilter] = useState<SpeakingParticipant["status"] | "retrying" | "all" | "review" | "confirmed" | "missing">("all");
  const [sort, setSort] = useState("name");
  const [refreshNonce, setRefreshNonce] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setError("");
    setPayload(undefined);
    void Promise.all([
      speakingApi.activity(activityId),
      speakingApi.sessions(activityId),
    ])
      .then(([activityPayload, sessionsPayload]) => {
        if (cancelled) return;
        const nextActivity = (activityPayload as { activity: SpeakingActivity })
          .activity;
        const nextSessions = (
          sessionsPayload as { sessions: SpeakingSession[] }
        ).sessions;
        setActivity(nextActivity);
        setSessions(nextSessions);
        setSessionId((current) =>
          nextSessions.some((session) => session.id === current)
            ? current
            : nextSessions[0]?.id || "",
        );
      })
      .catch((loadError) => {
        if (!cancelled)
          setError(getErrorMessage(loadError, "Results could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
  }, [activityId]);
  const loadResults = useCallback(async (id: string, signal: AbortSignal) => {
    try {
      const next = await speakingApi.sessionResults(id, signal);
      if (signal.aborted) return;
      setPayload(next as SessionResultsResponse);
      setError("");
    } catch (loadError) {
      if (!signal.aborted)
        setError(getErrorMessage(loadError, "Results could not be loaded."));
    } finally {
      if (!signal.aborted) setLoadingResults(false);
    }
  }, []);
  useEffect(() => {
    if (!sessionId) {
      setPayload(undefined);
      setLoadingResults(false);
      return;
    }
    const controller = new AbortController();
    let inFlight = false;
    setError("");
    setPayload(undefined);
    setLoadingResults(true);
    const poll = async () => {
      if (inFlight || controller.signal.aborted) return;
      inFlight = true;
      try {
        await loadResults(sessionId, controller.signal);
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const timerId = window.setInterval(() => void poll(), 5_000);
    return () => {
      controller.abort();
      window.clearInterval(timerId);
    };
  }, [loadResults, refreshNonce, sessionId]);
  const resultQuery = resultsSearch.trim().toLocaleLowerCase();
  const reading = payload?.session.reading === true;
  const resultFilter = !reading && (resultsFilter === "confirmed" || resultsFilter === "missing") ? "all" : resultsFilter;
  const resultSort = reading && sort === "help" ? "name" : sort;
  const reviewNeeded = (item: SessionResultsResponse["items"][number]) => reading
    ? !!item.evaluation && item.readingReviewStatus !== "confirmed"
    : item.status === "error" || item.evaluationStatus === "failed" || item.evaluation?.assessmentStatus === "insufficient_evidence";
  const filteredResults = (payload?.items ?? []).filter((item) => {
    const display = item.participant.displayIdentifier ?? "Anonymous student";
    const included = resultFilter === "all" || (resultFilter === "review" ? reviewNeeded(item)
      : resultFilter === "confirmed" ? item.readingReviewStatus === "confirmed"
      : resultFilter === "missing" ? !item.readingSubmitted
      : resultFilter === "retrying" ? item.evaluationStatus === "retrying" : item.status === resultFilter);
    return included &&
      (!resultQuery || display.toLocaleLowerCase().includes(resultQuery));
  });
  const completed = payload?.items.filter((item) => item.status === "completed").length ?? 0;
  const needsReview = payload?.items.filter(reviewNeeded).length ?? 0;
  const submitted = payload?.items.filter((item) => item.readingSubmitted).length ?? 0;
  const processingReadings = payload?.items.filter((item) => item.readingSubmitted && (item.status === "in_progress" || item.status === "evaluating")).length ?? 0;
  const confirmed = payload?.items.filter((item) => item.readingReviewStatus === "confirmed").length ?? 0;
  const firstReview = payload?.items.find(reviewNeeded);
  if (error && !activity)
    return <MissingSpeakingSession navigate={navigate} message={t(error)} />;
  if (!activity || (sessionId && loadingResults)) return <TeacherLoading />;
  const displayActivity = payload?.activity ?? activity;
  const criteria = displayActivity.rubric.filter((criterion) => criterion.enabled);
  const usesDoctorGrades = hasHwgDoctorRubric(criteria);
  const resultPoints = (item: typeof filteredResults[number]) =>
    reading ? item.evaluation?.scores.reading_accuracy : usesDoctorGrades ? hwgDoctorGrade(criteria, item.evaluation?.scores)?.points : item.overallScore;
  filteredResults.sort((a, b) => resultSort === "score" ? (resultPoints(a) ?? -1) - (resultPoints(b) ?? -1) : resultSort === "help" ? b.helpCount - a.helpCount : (a.participant.displayIdentifier ?? a.participant.id).localeCompare(b.participant.displayIdentifier ?? b.participant.id, undefined, { numeric: true }));
  return (
    <div className="speaking-page-shell speaking-teacher-shell">
      <main className="speaking-teacher-layout">
        <section className="speaking-teacher-content">
          <button
            type="button"
            className="speaking-text-button"
            onClick={() => navigate(`/speak/teacher/activity/${activity.id}`)}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {activity.title}
          </button>
          <div className={`speaking-teacher-heading speaking-results-heading${reading ? " speaking-reading-results-heading" : ""}`}>
            <div>
              <span className="speaking-eyebrow">
                <Trophy size={15} aria-hidden="true" />{" "}{t("Results & evidence")}</span>
              <h1>{t("Class results")}</h1>
              <p>{displayActivity.title}{payload?.readingPassage
                ? ` · ${payload.readingPassage.textbook} · ${language === "ja" ? `${payload.readingPassage.grade}年` : `Grade ${payload.readingPassage.grade}`} · Unit ${payload.readingPassage.unit} · Part ${payload.readingPassage.part}`
                : " " + t("· Review completion, rubric scores and conversation evidence.")}</p>
              {reading
                ? <div className="speaking-activity-mode-summary"><span className="speaking-mode-badge speaking-mode-assessment">{language === "ja" ? "音読チェック" : "Read Aloud"}</span></div>
                : <div className="speaking-activity-mode-summary"><span className={`speaking-mode-badge speaking-mode-${displayActivity.mode}`}>{t(speakingModeLabel(displayActivity.mode))}</span><span>{t(speakingSupportSummary(displayActivity, t))}</span></div>}
            </div>
            {sessions.length > 0 && (
              <select
                aria-label={t("Select classroom session")}
                value={sessionId}
                onChange={(event) => {
                  setPayload(undefined);
                  setError("");
                  setSessionId(event.target.value);
                  window.history.replaceState(
                    null,
                    "",
                    `${buildTeacherSpeakingPath(`/speak/teacher/activity/${activity.id}/results`)}?sessionId=${encodeURIComponent(event.target.value)}`,
                  );
                }}
              >
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {new Date(session.createdAt).toLocaleString(locale)} ·{" "}
                    {session.joinCode}
                  </option>
                ))}
              </select>
            )}
          </div>
          {error && (
            <p className="speaking-error" role="alert">
              {t(error)}
            </p>
          )}
          {payload && <div className="speaking-class-summary" aria-label={t("Class result summary")}>{reading ? <>
            <span><strong>{payload.items.length}</strong> {language === "ja" ? "参加" : "joined"}</span>
            <span><strong>{submitted}</strong> {language === "ja" ? "提出済み" : "submitted"}</span>
            <span><strong>{payload.items.length - submitted}</strong> {language === "ja" ? "未提出" : "not submitted"}</span>
            <span><strong>{processingReadings}</strong> {language === "ja" ? "処理中" : "processing"}</span>
            <span><strong>{confirmed}</strong> {language === "ja" ? "確定" : "confirmed"}</span>
          </> : <><span><strong>{completed} / {payload.items.length}</strong>{" "}{t("completed")}</span><span><strong>{payload.items.length - completed}</strong>{" "}{t("not completed")}</span></>}
            <span><strong>{needsReview}</strong>{" "}{t("need review")}</span>
            {reading && firstReview && <button type="button" className="speaking-outline-button" onClick={() => navigate(`/speak/teacher/result/${firstReview.participant.id}`)}>{language === "ja" ? "確認待ちの評価を開く" : "Open first unreviewed reading"}</button>}
          </div>}
          {payload && sessions.length > 0 && (
            <div className={`speaking-results-toolbar${reading ? " speaking-reading-toolbar" : ""}`}>
              <label>
                <span className="sr-only">{t("Search learning results")}</span>
                <input
                  aria-label={t("Search learning results")}
                  value={resultsSearch}
                  onChange={(event) => setResultsSearch(event.target.value)}
                  placeholder={t("Search students")}
                />
              </label>
              <label>
                <span className="sr-only">{t("Filter learning results")}</span>
                <select
                  aria-label={t("Filter learning results")}
                  value={resultFilter}
                  onChange={(event) => setResultsFilter(event.target.value as typeof resultsFilter)}
                >
                  <option value="all">{t("All statuses")}</option>
                  <option value="review">{reading ? (language === "ja" ? "確認待ち" : "Awaiting review") : t("Needs review / unscored")}</option>
                  {reading ? <>
                    <option value="confirmed">{language === "ja" ? "評価確定" : "Confirmed"}</option>
                    <option value="missing">{language === "ja" ? "未提出" : "Not submitted"}</option>
                  </> : <>
                    <option value="joined">{t("Joined")}</option>
                    <option value="in_progress">{t("Practicing")}</option>
                    <option value="evaluating">{t("Evaluating")}</option>
                    <option value="retrying">{t("Evaluation retrying")}</option>
                    <option value="completed">{t("Completed")}</option>
                  </>}
                  <option value="error">{t("Needs attention")}</option>
                </select>
              </label>
              <label><span className="sr-only">{t("Sort class results")}</span><select aria-label={t("Sort class results")} value={resultSort} onChange={(event) => setSort(event.target.value)}><option value="name">{t("Student order")}</option><option value="score">{reading ? (language === "ja" ? "正確さの仮評価順" : "Provisional accuracy") : t("Score: low to high")}</option>{!reading && <option value="help">{t("Help: most used")}</option>}</select></label>
              <button type="button" className="speaking-outline-button" onClick={() => setRefreshNonce((current) => current + 1)}>{t("Refresh")}</button>
            </div>
          )}
          {sessions.length === 0 ? (
            <div className="speaking-empty-card">
              <Trophy size={32} aria-hidden="true" />
              <h2>{t("No classroom sessions yet")}</h2>
              <p>{t("Launch this activity before opening its learning results.")}</p>
              <button
                type="button"
                className="speaking-primary-button"
                onClick={() =>
                  navigate(`/speak/teacher/activity/${activity.id}`)
                }
              >{t("Open activity")}</button>
            </div>
          ) : error && !payload ? (
            <div className="speaking-empty-card">
              <Trophy size={32} aria-hidden="true" />
              <h2>{t("Results unavailable")}</h2>
              <p>{t("Please return to the activity and try opening the results again.")}</p>
              <button
                type="button"
                className="speaking-primary-button"
                onClick={() =>
                  navigate(`/speak/teacher/activity/${activity.id}`)
                }
              >{t("Open activity")}</button>
            </div>
          ) : payload?.items.length ? filteredResults.length ? reading ? (
            <ul className="speaking-reading-roster" aria-label={language === "ja" ? "音読の提出一覧" : "Reading submissions"}>
              {filteredResults.map((item) => {
                const failed = item.status === "error" || item.evaluationStatus === "failed";
                const moderated = item.readingReviewStatus === "confirmed";
                const status = failed ? t("Needs attention") : moderated ? (language === "ja" ? "評価確定" : "Confirmed")
                  : item.evaluation ? (language === "ja" ? "確認待ち" : "Awaiting review")
                    : item.readingSubmitted ? (language === "ja" ? "処理中" : "Processing") : (language === "ja" ? "未提出" : "Not submitted");
                const accuracy = item.evaluation?.scores.reading_accuracy;
                return <li key={item.participant.id}>
                  <strong>{item.participant.displayIdentifier ?? t("Student {value0}", { value0: item.participant.id.slice(0, 6) })}</strong>
                  <span className={`speaking-status-pill speaking-status-${failed ? "error" : moderated ? "completed" : item.evaluation ? "evaluating" : "joined"}`}>{status}</span>
                  {item.evaluation && <span className="speaking-reading-meta">{language === "ja" ? "正確さの仮評価" : "Provisional accuracy"} <strong>{typeof accuracy === "number" ? `${accuracy}/4` : "N/A"}</strong></span>}
                  {item.readingSubmitted && <button type="button" className="speaking-outline-button" aria-label={`${language === "ja" ? "結果を開く" : "Open result"} · ${item.participant.displayIdentifier ?? item.participant.id.slice(0, 6)}`} onClick={() => navigate(`/speak/teacher/result/${item.participant.id}`)}>
                    {language === "ja" ? "結果を開く" : "Open result"}<ChevronRight size={16} aria-hidden="true" />
                  </button>}
                </li>;
              })}
            </ul>
          ) : (
            <div className="speaking-results-table" role="region" aria-label={t("Class results table")} tabIndex={0}>
              <table><caption>{criteria.some((criterion) => speakingCriterionMax(criterion.id) === 5) ? t("Rubric scores and conversation evidence for teacher review") : t("Rubric scores from 0 to 4 · Speaking evaluation and conversation evidence for teacher review")}</caption><thead><tr>
                <th scope="col">{t("Student")}</th><th scope="col">{t("Status")}</th><th scope="col">{t("Overall")}</th>
                {criteria.map((criterion) => <th scope="col" key={criterion.id} title={criterion.description}>{criterion.name}</th>)}
                <th scope="col">{t("Elapsed")}</th><th scope="col">{t("Help")}</th>
              </tr></thead><tbody>
              {filteredResults.map((item) => {
                const grade = hwgDoctorGrade(criteria, item.evaluation?.scores);
                const points = usesDoctorGrades ? grade?.points : item.overallScore;
                return <tr className="speaking-results-table-row" key={item.participant.id}>
                <th scope="row"><button type="button" className="speaking-result-student-link" onClick={() => navigate(`/speak/teacher/result/${item.participant.id}`)}>{item.participant.displayIdentifier ?? t("Student {value0}", { value0: item.participant.id.slice(0, 6) })}<ChevronRight size={16} aria-hidden="true" /></button></th>
                <td><span className={`speaking-status-pill speaking-status-${item.evaluationStatus === "retrying" ? "retrying" : item.status}`}>{item.evaluation?.assessmentStatus === "insufficient_evidence" ? t("Not scored") : item.evaluationStatus === "retrying" ? t("Evaluation retrying") : item.evaluationStatus === "failed" ? t("Needs attention") : item.status === "completed" ? t("Completed") : item.status === "error" ? t("Needs attention") : item.status === "joined" ? t("Not started") : item.status === "evaluating" ? t("Evaluating") : t("Practicing")}</span></td>
                <td className="speaking-table-score">{points === undefined ? "—" : <>{points}<small>{grade ? `/20 · ${grade.grade}` : "/100"}</small></>}</td>
                {criteria.map((criterion) => <td key={criterion.id}>{item.evaluation?.scores[criterion.id] ?? "—"}</td>)}
                <td>{formatDuration(item.durationSeconds)}</td><td>{item.helpCount}</td>
              </tr>;
              })}
              </tbody></table>
            </div>
          ) : (
            <div className="speaking-empty-card">
              <Users size={32} aria-hidden="true" />
              <h2>{t("No students match this view")}</h2>
              <p>{t("Try clearing the search or choosing another status.")}</p>
            </div>
          ) : (
            <div className="speaking-empty-card">
              <Users size={32} aria-hidden="true" />
              <h2>{t("No students yet")}</h2>
              <p>{t("Share")}{" "}{payload?.session.joinCode}{" "}{t("to invite the first practice session.")}</p>
              <button
                type="button"
                className="speaking-primary-button"
                onClick={() =>
                  navigate(`/speak/teacher/activity/${activity.id}`)
                }
              >{t("Show session code")}</button>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function SpeakingTeacherResultPage({
  navigate,
  participantId,
}: {
  navigate: Navigate;
  participantId: string;
}) {
  const { t } = useSiteTranslation();
  const [result, setResult] = useState<ResultResponse["result"]>();
  const [evaluationStatus, setEvaluationStatus] = useState<ResultResponse["evaluationStatus"]>();
  const [evaluationRetryable, setEvaluationRetryable] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    setResult(undefined);
    setEvaluationStatus(undefined);
    setEvaluationRetryable(false);
    setError("");
    const poll = async () => {
      try {
        const payload = await speakingApi.result(participantId, undefined, controller.signal);
        if (cancelled) return;
        const next = payload as ResultResponse;
        setResult(next.result);
        setEvaluationStatus(next.evaluationStatus);
        setEvaluationRetryable(next.evaluationRetryable === true);
        setError("");
        if (!next.result.evaluation && next.evaluationStatus !== "failed" && next.result.participant.status !== "error") timer = setTimeout(() => { void poll(); }, 3_000);
      } catch (loadError) {
        if (cancelled) return;
        setError(getErrorMessage(loadError, "This student result could not be loaded."));
        if (!(loadError instanceof ApiError && [401, 403, 404].includes(loadError.status))) timer = setTimeout(() => { void poll(); }, 3_000);
      }
    };
    void poll();
    return () => {
      cancelled = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [participantId]);
  if (!result && !error) return <TeacherLoading />;
  if (!result)
    return <MissingSpeakingSession navigate={navigate} message={t(error)} />;
  const evaluation = result.evaluation;
  const usesDoctorGrades = hasHwgDoctorRubric(result.activity.rubric);
  const grade = hwgDoctorGrade(result.activity.rubric, evaluation?.scores);
  const points = result.session.reading ? undefined : usesDoctorGrades ? grade?.points : scoreFor(evaluation);
  const openNextReading = async () => {
    const payload = await speakingApi.sessionResults(result.session.id) as SessionResultsResponse;
    const next = payload.items.find((item) => item.participant.id !== participantId && item.evaluation && item.readingReviewStatus !== "confirmed");
    navigate(next ? `/speak/teacher/result/${next.participant.id}` : `/speak/teacher/activity/${result.activity.id}/results?sessionId=${encodeURIComponent(result.session.id)}`);
  };
  return (
    <div className="speaking-page-shell speaking-teacher-shell">
      <main className="speaking-teacher-layout">
        <section className="speaking-teacher-content">
          <button
            type="button"
            className={result.session.reading ? "speaking-text-button speaking-reading-back" : "speaking-text-button"}
            onClick={() =>
              navigate(
                `/speak/teacher/activity/${result.activity.id}/results?sessionId=${encodeURIComponent(result.session.id)}`,
              )
            }
          >
            <ArrowLeft size={16} aria-hidden="true" />{t("Back to results")}</button>
          <div className="speaking-teacher-heading speaking-detail-heading">
            <div>
              <span className="speaking-eyebrow">
                <UserRound size={15} aria-hidden="true" />{" "}{t("Student evidence")}</span>
              <h1>
                {result.participant.displayIdentifier ?? t("Anonymous student")}
              </h1>
              {result.session.reading ? <p>{result.activity.title}</p> : <><p>
                {result.activity.title} ·{" "}
                {
                  result.turns.filter((turn) => turn.speaker === "student")
                    .length
                }{" "}{t("speaking turns ·")}{" "}{result.participant.helpCount}{" "}{t("Help uses")}</p>
              <div className="speaking-activity-mode-summary"><span className={`speaking-mode-badge speaking-mode-${result.activity.mode}`}>{t(speakingModeLabel(result.activity.mode))}</span><span>{t(speakingSupportSummary(result.activity, t))}</span></div></>}
            </div>
            {!result.session.reading && <span className="speaking-detail-score">
              <strong>
                {points ?? "—"}
              </strong>
              {points !== undefined && (
                <small>{grade ? `/20 · ${grade.grade}` : "/100"}</small>
              )}
            </span>}
          </div>
          {evaluation && result.session.reading ? <SpeakingReadingResults key={participantId} result={result} teacher onNext={openNextReading} /> : evaluation ? (
            <ResultPanel
              activity={result.activity}
              turns={result.turns}
              evaluation={evaluation}
              teacherView
            />
          ) : (
            <div className="speaking-empty-card">
              <h2>{evaluationStatus === "retrying" || evaluationStatus === "queued" || evaluationStatus === "running" ? t("Evaluation in progress") : t("Evaluation needs attention")}</h2>
              <p>
                {evaluationStatus === "retrying" || evaluationStatus === "queued" || evaluationStatus === "running"
                  ? t("The transcript is safely saved. The evaluation service is still preparing feedback.")
                  : evaluationRetryable
                    ? t("The transcript remains available. A retry can use the saved turns without asking the student to repeat the task.")
                    : t("The participant’s transcript remains available. Evaluation needs technical attention; the student does not need to repeat the task.")}
              </p>
              <div className="speaking-transcript-detail">
                {result.turns.map((turn) => (
                  <p key={turn.id}>
                    <strong>{turn.speaker === "ai" ? t("Speaking partner") : t("Student")}</strong>
                    <span>{turn.text}</span>
                  </p>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
