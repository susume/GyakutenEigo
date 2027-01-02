import ArcadePanel from "./ArcadePanel";
import { useSiteTranslation } from "../../../ui/siteTranslation";
import "../../speaking/speaking-auth.css";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Eye, EyeOff, GraduationCap, RefreshCw, Trash2 } from "lucide-react";
import {
  calculateClassAccuracy,
  ZEUS_SUMMIT_CHECKPOINT_COUNT,
  type GameSession,
  type PlayerSession,
  type QuizFolder,
  type QuizSet,
  type RecognitionSummary,
  type ReportMetadata,
  type SessionReport,
  type TeacherUser
} from "@quizstrike/shared";
import { ApiError, authApi, teacherApi } from "../../../api/client";
import GyakutenEigoBrand from "../../../ui/GyakutenEigoBrand";
import { StatusMessages } from "../../../ui/StatusMessages";
import ArenaLoading from "../shared/ArenaLoading";
import StudySetLibrary from "./StudySetLibrary";
import StudySetDetail from "./StudySetDetail";
import StudySetEditor from "./StudySetEditor";
import TeacherShell from "./TeacherShell";
import SpeakingReportsPanel from "../../speaking/teacher/SpeakingReportsPanel";
import { teacherRouteState, teacherSpeakingPath, teacherTabPath, type TeacherPrimaryTab, type TeacherTab } from "./teacherRoutes";
const SpeakingTeacherWorkspace = lazy(() => import("../../speaking/teacher/SpeakingTeacherWorkspace").then((module) => ({ default: module.SpeakingTeacherWorkspace })));


type DashboardPayload = {
  classes: Array<{ id: string; name: string; description?: string; createdAt: string }>;
  quizSets: QuizSet[];
  sessions: GameSession[];
  folders: QuizFolder[];
  reports: ReportMetadata[];
  recognition?: RecognitionSummary;
};
type AuthPayload = { user: TeacherUser; token: string };
export type ApiWakeState = "waking" | "ready" | "slow";
function useAsyncMessage() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const clear = useCallback(() => { setMessage(""); setError(""); }, []);
  const report = useCallback((err: unknown) => { setMessage(""); setError(err instanceof ApiError || err instanceof Error ? err.message : "We couldn't complete that. Try again."); }, []);
  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), 4500);
    return () => window.clearTimeout(timeout);
  }, [message]);
  return useMemo(() => ({ message, error, setMessage, setError, clear, clearError: () => setError(""), report }), [message, error, clear, report]);
}
const formatRewards = (value: number) => `${Math.round(value)} rewards`;
const teamLabel = (team: PlayerSession["team"]) => (team === "blue" ? "Blue Team" : "Red Team");
const formatDuration = (seconds: number) => `${Math.floor(Math.max(0, Math.round(seconds)) / 60)}:${String(Math.max(0, Math.round(seconds)) % 60).padStart(2, "0")}`;
function TeacherAuth({
  onAuthed,
  initialMode,
  apiWakeState,
  speaking = false
}: {
  onAuthed: (user: TeacherUser) => void;
  initialMode: "login" | "signup";
  apiWakeState: ApiWakeState;
  speaking?: boolean;
}) {
  const { t } = useSiteTranslation();
  const [isSignup, setIsSignup] = useState(initialMode === "signup");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authProgress, setAuthProgress] = useState<"idle" | "connecting" | "retrying">("idle");
  const status = useAsyncMessage();

  useEffect(() => setIsSignup(initialMode === "signup"), [initialMode]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    status.clear();
    setIsSubmitting(true);
    setAuthProgress("connecting");
    try {
      const payload = (
        isSignup
          ? await authApi.signup(form)
          : await authApi.login(form, { onRetry: () => setAuthProgress("retrying") })
      ) as AuthPayload;
      localStorage.setItem("quizstrike_token", payload.token);
      onAuthed(payload.user);
    } catch (err) {
      status.report(err);
    } finally {
      setIsSubmitting(false);
      setAuthProgress("idle");
    }
  };

  const wakeDisplay = authProgress === "retrying"
    ? {
        tone: "waking",
        title: "Getting the classroom ready",
        detail: "That took a moment. We’ll try again automatically."
      }
    : apiWakeState === "ready"
      ? {
          tone: "ready",
          title: "Ready to sign in",
            detail: "Your teacher workspace is ready."
        }
      : apiWakeState === "slow"
        ? {
            tone: "slow",
            title: "Taking a little longer",
            detail: "You can keep going. We’ll retry once if needed."
          }
        : {
            tone: "waking",
            title: "Getting your workspace ready",
            detail: "Enter your details while the teacher tools start."
          };

  const submitLabel = isSubmitting
    ? authProgress === "retrying"
      ? "Trying again..."
      : isSignup
        ? "Creating your account..."
        : apiWakeState === "ready"
          ? "Signing in..."
          : "Getting things ready..."
    : isSignup
      ? "Create account"
      : "Sign in";

  return (
    <section className={`auth-layout quizstrike-auth-layout auth-game-first${speaking ? " speaking-auth" : ""}`}>
      <aside className="auth-visual" aria-label={t("GyakutenEigo teacher workspace")}>
        <img className="auth-visual-art" src="/arcade/island.webp" alt="" width={1672} height={941} fetchPriority="high" />
        <div className="auth-visual-shade" aria-hidden="true" />
        <div className="auth-visual-content">
          <GyakutenEigoBrand className="auth-game-wordmark" />
          <span className="auth-kicker">{t("Teacher dashboard")}</span>
          <p className="auth-visual-title">{speaking ? <>{t("More speaking.")}<br />{t("For every student.")}</> : <>{t("One workspace.")}<br />{t("Every class.")}</>}</p>
          <p>{speaking ? t("Choose a conversation, invite your students with a code, and see how they are doing in one classroom workspace.") : t("Assign Arcade units and speaking tasks from one dashboard.")}</p>
          <span className="auth-tagline">{t("Games ready. Voices heard.")}</span>
        </div>
      </aside>
      <form className="panel form-panel auth-form-panel" onSubmit={submit}>
        <div className="auth-form-heading">
          <span className="auth-kicker">{t("Teacher account")}</span>
          <h1>{isSignup ? t("Welcome to GyakutenEigo") : t("Sign in to GyakutenEigo")}</h1>
          <p>{isSignup ? t("Create one teacher workspace for games and speaking tasks.") : t("Open Arcade, SpeakCheck and your class results.")}</p>
        </div>
        {isSignup && (
          <label htmlFor="teacher-name">{t("Your name")}<input id="teacher-name" autoComplete="name" required minLength={2} maxLength={80} value={form.name} onChange={(event) => { setForm({ ...form, name: event.target.value }); status.clearError(); }} />
          </label>
        )}
        <label htmlFor="teacher-email">{t("Email")}<input
            id="teacher-email"
            required
            type="email"
            autoComplete="email"
            inputMode="email"
            enterKeyHint="next"
            value={form.email}
            onChange={(event) => { setForm({ ...form, email: event.target.value }); status.clearError(); }}
          />
        </label>
        <label htmlFor="teacher-password">{t("Password")}<span className="password-field">
            <input
              id="teacher-password"
              aria-label={t("Password")}
              required
              minLength={isSignup ? 8 : undefined}
              aria-describedby={isSignup ? "teacher-password-help" : undefined}
              type={isPasswordVisible ? "text" : "password"}
              autoComplete={isSignup ? "new-password" : "current-password"}
              enterKeyHint="go"
              value={form.password}
              onChange={(event) => { setForm({ ...form, password: event.target.value }); status.clearError(); }}
            />
            <button type="button" className="password-toggle" aria-label={isPasswordVisible ? t("Hide password") : t("Show password")} onClick={() => setIsPasswordVisible((visible) => !visible)}>
              {isPasswordVisible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </span>
        </label>
        {isSignup && <small id="teacher-password-help">{t("Use at least 8 characters for your password.")}</small>}
        <div className={`server-wake-status server-wake-${wakeDisplay.tone}`} role="status" aria-live="polite">
          <RefreshCw size={18} aria-hidden="true" />
          <span><strong>{t(wakeDisplay.title)}</strong><small>{t(wakeDisplay.detail)}</small></span>
        </div>
        <StatusMessages error={status.error} />
        <button className="primary" type="submit" disabled={isSubmitting}>
          <GraduationCap size={18} aria-hidden="true" />
          {t(submitLabel)}
        </button>
        <button className="text-button" type="button" onClick={() => { setIsSignup(!isSignup); status.clear(); }} disabled={isSubmitting}>
          {isSignup ? t("I already have an account") : t("Create a teacher account")}
        </button>
      </form>
    </section>
  );
}

function TeacherDashboard({ teacher, onLogout, initialPath, onNavigate }: { teacher: TeacherUser; onLogout: () => void; initialPath: string; onNavigate: (path: string, mode?: "quizStrike" | "teacher") => void }) {
  const { t } = useSiteTranslation();
  const initialRoute = useMemo(() => teacherRouteState(initialPath), [initialPath]);
  const [tab, setTab] = useState<TeacherTab>(initialRoute.tab);
  const [quizManagerRequest, setQuizManagerRequest] = useState<{ quizSetId?: string; mode: "create" | "edit" }>({ mode: "create" });
  const [data, setData] = useState<DashboardPayload>({ classes: [], quizSets: [], sessions: [], folders: [], reports: [] });
  const [launchQuizId, setLaunchQuizId] = useState("");
  const [detailStudySetId, setDetailStudySetId] = useState<string | undefined>(initialRoute.studySetId);
  const [report, setReport] = useState<SessionReport | null>(null);
  const [isDashboardLoading, setIsDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState("");
  const dashboardRequest = useRef(0);
  const status = useAsyncMessage();

  useEffect(() => {
    const previousTitle = document.title;
    document.title = t("Teacher Dashboard · GyakutenEigo");
    return () => {
      document.title = previousTitle;
    };
  }, [t]);

  const refresh = useCallback(async () => {
    const requestId = ++dashboardRequest.current;
    setIsDashboardLoading(true);
    setDashboardError("");
    // Recognition is optional; it must not delay the classroom workspace.
    void teacherApi.recognition().then((payload) => {
      const recognition = (payload as { recognition?: RecognitionSummary }).recognition;
      if (recognition && requestId === dashboardRequest.current) setData((current) => ({ ...current, recognition }));
    }).catch(() => { /* Older API deployments may not provide recognition. */ });
    try {
      const dashboardPayload = await teacherApi.dashboard();
      if (requestId !== dashboardRequest.current) return;
      const payload = dashboardPayload as DashboardPayload;
      const nextData = { ...payload };
      setData((current) => ({ ...nextData, recognition: nextData.recognition ?? current.recognition }));
    } catch (err) {
      if (requestId !== dashboardRequest.current) return;
      if (import.meta.env.DEV) console.error("Teacher dashboard could not be loaded.", err);
      setDashboardError("We couldn't load your Study Sets. Try again.");
    } finally {
      if (requestId === dashboardRequest.current) setIsDashboardLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => { dashboardRequest.current += 1; };
  }, [refresh]);

  useEffect(() => {
    setTab(initialRoute.tab);
    if(initialRoute.tab==="quizzes") setQuizManagerRequest(initialRoute.studySetId ? {mode:"edit",quizSetId:initialRoute.studySetId} : {mode:"create"});
    setDetailStudySetId(initialRoute.studySetId);
  }, [initialRoute]);
  const navigateTeacherTab = (nextTab: TeacherPrimaryTab) => {
    setTab(nextTab);
    onNavigate(teacherTabPath(nextTab), "teacher");
  };
  const openStudySet = (quizSetId: string) => {
    setDetailStudySetId(quizSetId);
    onNavigate(`/quiz-strike/teacher/sets/${encodeURIComponent(quizSetId)}`, "teacher");
  };
  const openQuizManager = (quizSetId?: string) => {
    setQuizManagerRequest(quizSetId ? { quizSetId, mode: "edit" } : { mode: "create" });
    setTab("quizzes");
    onNavigate(quizSetId ? `/quiz-strike/teacher/sets/${encodeURIComponent(quizSetId)}/edit` : "/quiz-strike/teacher/create", "teacher");
  };


  const openStudySetForGame = (id: string) => {
    setLaunchQuizId(id);
    navigateTeacherTab("home");
  };
  return (
    <TeacherShell
      teacher={teacher}
      tab={tab}
      onNavigateTab={navigateTeacherTab}
      onCreateStudySet={() => openQuizManager()}
      onCreateSpeakingActivity={() => onNavigate(teacherSpeakingPath("create"), "teacher")}
      onLogout={onLogout}
    >
      <StatusMessages error={status.error} message={t(status.message)} />
      {tab === "home" && <>
        <section className="panel">
          <h2>Gyakuten Arcade</h2>
          <p>{t("Choose a study set, create a unit and share its code with your class.")}</p>
          <button className="primary" onClick={()=>openQuizManager()}>{t("Create Study Set")}</button>{" "}
          <button onClick={()=>navigateTeacherTab("library")}>{t("Library")}</button>{" "}
          <button onClick={()=>navigateTeacherTab("speaking")}>SpeakCheck</button>
        </section>
        {dashboardError ? <p role="alert">{dashboardError} <button onClick={()=>void refresh()}>{t("Retry")}</button></p> :
          isDashboardLoading ? <p role="status">{t("Loading study sets…")}</p> :
          <ArcadePanel key={launchQuizId} sets={data.quizSets} defaultSetId={launchQuizId}/>}
      </>}
      {tab === "quizzes" && (
        <StudySetEditor
          key={`${quizManagerRequest.mode}:${quizManagerRequest.quizSetId ?? "new"}`}
          data={data}
          onRefresh={refresh}
          initialQuizSetId={quizManagerRequest.quizSetId}
          startInCreateMode={quizManagerRequest.mode === "create"}
        />
      )}
      {tab === "discover" && <StudySetLibrary data={data} scope="public" dashboardLoading={isDashboardLoading} dashboardError={dashboardError} onRefresh={refresh} onEditQuiz={openQuizManager} onPlayLive={openStudySetForGame} onOpenStudySet={openStudySet} />}
      {tab === "library" && <StudySetLibrary data={data} scope="mine" dashboardLoading={isDashboardLoading} dashboardError={dashboardError} onRefresh={refresh} onEditQuiz={openQuizManager} onPlayLive={openStudySetForGame} onOpenStudySet={openStudySet} />}
      {tab === "detail" && detailStudySetId && <StudySetDetail studySetId={detailStudySetId} isOwner={data.quizSets.some((quiz) => quiz.id === detailStudySetId)} onBack={() => navigateTeacherTab(data.quizSets.some((quiz) => quiz.id === detailStudySetId) ? "library" : "discover")} onHost={(quizSetId) => void openStudySetForGame(quizSetId)} onEdit={openQuizManager} onCopy={async (quizSetId) => { try { await teacherApi.duplicateStudySet(quizSetId); await refresh(); navigateTeacherTab("library"); } catch (error) { status.report(error); } }} />}
      {tab === "reports" && (
        <ReportsPanel
          sessions={data.sessions}
          quizSets={data.quizSets}
          reports={data.reports}
          report={report}
          setReport={setReport}
          onRefresh={refresh}
          onOpenSpeaking={(path) => onNavigate(path, "teacher")}
        />
      )}
      {tab === "speaking" && (
        <Suspense fallback={<ArenaLoading label={t("Loading Speaking Tasks")} />}>
          <SpeakingTeacherWorkspace initialPath={initialPath} onNavigate={(path) => onNavigate(path, "teacher")} />
        </Suspense>
      )}
    </TeacherShell>
  );
}

function ReportsPanel({
  sessions,
  quizSets,
  reports,
  report,
  setReport,
  onRefresh,
  onOpenSpeaking
}: {
  sessions: GameSession[];
  quizSets: QuizSet[];
  reports: ReportMetadata[];
  report: SessionReport | null;
  setReport: (report: SessionReport | null) => void;
  onRefresh: () => Promise<void>;
  onOpenSpeaking: (path: string) => void;
}) {
  const { t, locale } = useSiteTranslation();
  const [reportArea, setReportArea] = useState<"quizstrike" | "speaking">("quizstrike");
  const [code, setCode] = useState(reports[0]?.sessionCode ?? "");
  const [selectedReportId, setSelectedReportId] = useState(reports[0]?.id ?? "");
  const [isLoadingReport, setIsLoadingReport] = useState(false);
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [isDeletingReport, setIsDeletingReport] = useState(false);
  const [isClearingHistory, setIsClearingHistory] = useState(false);
  const status = useAsyncMessage();

  const endedSessions = useMemo(
    () => sessions
      .filter((session) => session.status === "ended")
      .sort((left, right) => Date.parse(right.endedAt ?? right.createdAt) - Date.parse(left.endedAt ?? left.createdAt)),
    [sessions]
  );
  const quizSetById = useMemo(() => new Map(quizSets.map((quiz) => [quiz.id, quiz])), [quizSets]);
  const reportBySessionId = useMemo(() => new Map(reports.map((metadata) => [metadata.sessionId, metadata])), [reports]);
  const endedSessionIds = useMemo(() => new Set(endedSessions.map((session) => session.id)), [endedSessions]);

  useEffect(() => {
    const hasCurrentCode = sessions.some((session) => session.sessionCode === code) || reports.some((metadata) => metadata.sessionCode === code);
    if (!hasCurrentCode) setCode(reports[0]?.sessionCode ?? endedSessions[0]?.sessionCode ?? "");
    if (!selectedReportId && reports[0]?.id) setSelectedReportId(reports[0].id);
  }, [code, endedSessions, reports, selectedReportId, sessions]);

  const selectedSession = sessions.find((session) => session.sessionCode === code) ?? report?.session;
  const selectedMetadata = selectedSession
    ? reportBySessionId.get(selectedSession.id)
    : reports.find((metadata) => metadata.sessionCode === code);
  const selectedQuizTitle = selectedMetadata?.quizSetName
    ?? (selectedSession ? quizSetById.get(selectedSession.quizSetId)?.title : undefined)
    ?? "Game report";
  const reportAthleticsMode = report?.session.settings.gameMode === "athletics"
    ? report.session.settings.athleticsMode ?? report.session.athletics?.mode ?? "classic"
    : undefined;
  const reportHasAthleticsModeStats = reportAthleticsMode !== undefined && reportAthleticsMode !== "classic";

  const load = async (requestedCode = code) => {
    if (!requestedCode || isLoadingReport) return;
    status.clear();
    setCode(requestedCode);
    const matchingMetadata = reports.find((metadata) => metadata.sessionCode === requestedCode);
    setSelectedReportId(matchingMetadata?.id ?? "");
    setIsLoadingReport(true);
    try {
      const payload = (await teacherApi.report(requestedCode)) as { report: SessionReport };
      setReport(payload.report);
      status.setMessage("Learning report loaded.");
    } catch (err) {
      status.report(err);
    } finally {
      setIsLoadingReport(false);
    }
  };

  const loadSavedReport = async (metadata: ReportMetadata) => {
    if (isLoadingReport) return;
    status.clear();
    setSelectedReportId(metadata.id);
    setCode(metadata.sessionCode);
    setIsLoadingReport(true);
    try {
      const payload = (await teacherApi.reportById(metadata.id)) as { report: SessionReport };
      setReport(payload.report);
      status.setMessage(`${metadata.displayName} is ready to review.`);
    } catch (err) {
      status.report(err);
    } finally {
      setIsLoadingReport(false);
    }
  };

  const deleteSavedReport = async (metadata: ReportMetadata) => {
    if (isDeletingReport || !window.confirm(`Delete report "${metadata.displayName}"?`)) return;
    setIsDeletingReport(true);
    status.clear();
    try {
      await teacherApi.deleteReport(metadata.id);
      if (selectedReportId === metadata.id) {
        setSelectedReportId("");
        setReport(null);
      }
      await onRefresh();
      status.setMessage("Saved report deleted.");
    } catch (err) {
      status.report(err);
    } finally {
      setIsDeletingReport(false);
    }
  };

  const clearHistory = async () => {
    if (isClearingHistory || endedSessions.length === 0) return;
    const gameLabel = endedSessions.length === 1 ? "completed game" : "completed games";
    if (!window.confirm(`Clear ${endedSessions.length} ${gameLabel} and their saved reports? You can’t undo this.`)) return;
    setIsClearingHistory(true);
    status.clear();
    try {
      const payload = (await teacherApi.deleteSessionHistory()) as { deletedSessions?: number };
      setCode("");
      setSelectedReportId("");
      setReport(null);
      await onRefresh();
      const deletedCount = payload.deletedSessions ?? endedSessions.length;
      status.setMessage(`${deletedCount} completed ${deletedCount === 1 ? "game" : "games"} cleared from history.`);
    } catch (err) {
      status.report(err);
    } finally {
      setIsClearingHistory(false);
    }
  };

  const exportCsv = async () => {
    if (!code || isExportingCsv) return;
    status.clear();
    setIsExportingCsv(true);
    try {
      const blob = await teacherApi.reportCsv(code);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `quizstrike-${code}-report.csv`;
      link.click();
      URL.revokeObjectURL(url);
      status.setMessage("CSV export started.");
    } catch (err) {
      status.report(err);
    } finally {
      setIsExportingCsv(false);
    }
  };

  if (reportArea === "speaking") {
    return <div className="report-panel reports-page"><div className="reports-area-tabs" role="tablist" aria-label={t("Report type")}><button type="button" role="tab" aria-selected="false" onClick={() => setReportArea("quizstrike")}>{t("Past games")}</button><button type="button" className="is-active" role="tab" aria-selected="true">{t("Speaking Tasks")}</button></div><SpeakingReportsPanel navigate={onOpenSpeaking} /></div>;
  }
  return (
    <div className="report-panel reports-page">
      <header className="reports-page-heading">
        <div>
          <span className="eyebrow">{t("Learning reports")}</span>
          <h2>{t("See what to teach next")}</h2>
          <p>{t("Review completed games, spot difficult questions, and plan the next lesson with less guesswork.")}</p>
        </div>
        <div className="reports-page-actions">
          <span className="reports-count">{endedSessions.length}{" "}{t("completed")}{" "}{endedSessions.length === 1 ? t("game") : t("games")}</span>
        </div>
      </header>
      <div className="reports-area-tabs" role="tablist" aria-label={t("Report type")}><button type="button" className="is-active" role="tab" aria-selected="true">{t("Past games")}</button><button type="button" role="tab" aria-selected="false" onClick={() => setReportArea("speaking")}>{t("Speaking Tasks")}</button></div>
      <StatusMessages error={status.error} message={t(status.message)} />

      <div className="reports-layout">
        <section className="report-history-card" aria-label={t("Completed game history")}>
          <div className="report-card-heading">
            <div>
              <span className="report-card-kicker">{t("Game history")}</span>
              <h3>{t("Finished games")}</h3>
            </div>
            <button className="report-danger-button" onClick={() => void clearHistory()} disabled={isClearingHistory || endedSessions.length === 0}>
              <Trash2 size={16} aria-hidden="true" />
              {isClearingHistory ? t("Clearing...") : t("Clear history")}
            </button>
          </div>
          <p className="report-card-note">{t("Select a game to open its learning report.")}</p>
          <div className="report-history-list" role="listbox" aria-label={t("Completed games")}>
            {endedSessions.map((session) => {
              const metadata = reportBySessionId.get(session.id);
              const quizTitle = metadata?.quizSetName ?? quizSetById.get(session.quizSetId)?.title ?? "Quiz set";
              const date = new Date(session.endedAt ?? session.createdAt).toLocaleDateString(locale);
              const isSelected = code === session.sessionCode;
              return (
                <div className={`report-history-row${isSelected ? " selected" : ""}`} key={session.id}>
                  <button
                    className="report-history-item"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => void load(session.sessionCode)}
                    disabled={isLoadingReport}
                  >
                    <span className="report-history-status" aria-hidden="true" />
                    <span className="report-history-copy">
                      <strong>{quizTitle}</strong>
                      <small>{session.sessionCode} · {date}</small>
                    </span>
                    <span className="report-history-meta">{metadata ? t("Saved") : t("Open")}</span>
                  </button>
                  {metadata && <button className="report-history-delete" aria-label={t("Delete saved report {value0}", { value0: metadata.displayName })} onClick={() => void deleteSavedReport(metadata)} disabled={isDeletingReport}><Trash2 size={15} aria-hidden="true" /></button>}
                </div>
              );
            })}
            {reports.filter((metadata) => !endedSessionIds.has(metadata.sessionId)).map((metadata) => (
              <div className={`report-history-row${selectedReportId === metadata.id ? " selected" : ""}`} key={metadata.id}>
                <button className="report-history-item" role="option" aria-selected={selectedReportId === metadata.id} onClick={() => void loadSavedReport(metadata)} disabled={isLoadingReport}>
                  <span className="report-history-status" aria-hidden="true" />
                  <span className="report-history-copy"><strong>{metadata.quizSetName}</strong><small>{metadata.sessionCode}{" "}{t("· Saved report")}</small></span>
                  <span className="report-history-meta">{t("Saved")}</span>
                </button>
                <button className="report-history-delete" aria-label={t("Delete saved report {value0}", { value0: metadata.displayName })} onClick={() => void deleteSavedReport(metadata)} disabled={isDeletingReport}><Trash2 size={15} aria-hidden="true" /></button>
              </div>
            ))}
          </div>
          {endedSessions.length === 0 && reports.length === 0 && <div className="report-empty-state"><strong>{t("No finished games yet")}</strong><span>{t("Arcade results are available on the teacher home page.")}</span></div>}
          <div className="report-history-footer"><span>{reports.length}{t("/15 saved reports retained")}</span><span>{t("Completed game data can be cleared at any time.")}</span></div>
        </section>

        <section className="report-detail-card" aria-label={t("Selected game report")}>
          <div className="report-detail-heading">
            <div>
              <span className="report-card-kicker">{t("Selected game")}</span>
              <h3>{selectedQuizTitle}</h3>
              <p>{code ? t("{value0} · {value1}", { value0: code, value1: selectedSession ? new Date(selectedSession.endedAt ?? selectedSession.createdAt).toLocaleString(locale) : "Saved report" }) : t("Choose a finished game from the history panel.")}</p>
            </div>
            <div className="report-detail-actions">
              <button onClick={() => void load()} disabled={!code || isLoadingReport}>
                <Download size={17} aria-hidden="true" />
                {isLoadingReport ? t("Loading...") : t("Open report")}
              </button>
              <button onClick={exportCsv} disabled={!code || isExportingCsv}>
                <Download size={17} aria-hidden="true" />
                {isExportingCsv ? t("Exporting...") : t("Export CSV")}
              </button>
            </div>
          </div>
          {!report && <div className="report-empty-state report-detail-empty"><strong>{t("Your report will appear here")}</strong><span>{t("Select a finished game, then open the report to see class accuracy, rewards, and questions to revisit.")}</span></div>}
          {report && (
            <>
              {(() => {
                const classAccuracy = calculateClassAccuracy(report.rows);
                const attemptedStudents = report.rows.filter((row) => row.correctAnswers + row.wrongAnswers > 0).length;
                return (
                  <div className="report-summary-grid">
                    <div className="metric"><span>{t("Class accuracy")}</span><strong>{classAccuracy === null ? "-" : t("{value0}%", { value0: classAccuracy })}</strong><small>{attemptedStudents}{" "}{t("of")}{" "}{report.rows.length}{" "}{t("students answered")}</small></div>
                    {report.session.settings.gameMode === "athletics" ? (
                      <div className="metric"><span>{t("Finishers")}</span><strong>{report.rows.filter((row) => row.raceStatus === "finished").length}</strong><small>{t("Students who crossed the tape")}</small></div>
                    ) : (
                      <div className="metric"><span>{t("Rewards earned")}</span><strong>{formatRewards(report.rows.reduce((total, row) => total + row.quizMoney, 0))}</strong><small>{t("Rewards from correct answers")}</small></div>
                    )}
                    <div className="metric"><span>{t("Questions to revisit")}</span><strong>{report.missedQuestions.length}</strong><small>{t("Questions missed by students")}</small></div>
                  </div>
                );
              })()}
              <div className="report-table-wrap">
                <table className="report-table">
                  <thead><tr><th>{t("Student")}</th>{report.session.settings.gameMode === "athletics" ? <><th>{t("Place")}</th><th>{t("Race time")}</th><th>{t("Status")}</th><th>{t(report.session.settings.athleticsMode === "zeus" ? "Summit" : "Laps")}</th><th>{t("Falls")}</th><th>{t("Checkpoint")}</th>{reportHasAthleticsModeStats && <><th>{t("Role")}</th><th>{t("Hits")}</th><th>{t("Score")}</th></>}</> : <th>{t("Team")}</th>}<th>{t("Correct")}</th><th>{t("Wrong")}</th><th>{t("Accuracy")}</th>{report.session.settings.gameMode !== "athletics" && <><th>{t("Rewards")}</th><th>{t("Score")}</th></>}</tr></thead>
                  <tbody>
                    {report.rows.map((row) => (
                      <tr key={row.nickname}>
                        <td data-label="Student">{row.nickname}</td>
                        {report.session.settings.gameMode === "athletics" ? <>
                          <td data-label="Place">{row.racePlace ? t("#{value0}", { value0: row.racePlace }) : "—"}</td>
                          <td data-label="Race time">{row.raceTimeMs === undefined ? "—" : formatDuration(row.raceTimeMs / 1000)}</td>
                          <td data-label="Status">{row.raceStatus === "finished" ? t("Finished") : row.raceStatus === "hunter" ? t("Hunter") : t("DNF")}</td>
                          <td data-label={report.session.settings.athleticsMode === "zeus" ? "Summit" : "Laps"}>{report.session.settings.athleticsMode === "zeus" ? t(row.raceStatus === "finished" ? "Summit reached" : "Not finished") : `${row.raceLapsCompleted ?? 0}/${row.raceLapsRequired ?? 1}`}</td>
                          <td data-label="Falls">{row.raceFalls ?? 0}</td>
                          <td data-label="Checkpoint">{row.raceCheckpoint ?? 0}{report.session.settings.athleticsMode === "zeus" ? `/${ZEUS_SUMMIT_CHECKPOINT_COUNT}` : ""}</td>
                          {reportHasAthleticsModeStats && <>
                            <td data-label="Role">{row.athleticsRole === "hunter" ? t("Hunter") : t("Runner")}</td>
                            <td data-label="Hits">{row.athleticsHunterHits ?? "—"}</td>
                            <td data-label="Score">{row.score}</td>
                          </>}
                        </> : <td data-label="Team">{t(teamLabel(row.team))}</td>}
                        <td data-label="Correct">{row.correctAnswers}</td>
                        <td data-label="Wrong">{row.wrongAnswers}</td>
                        <td data-label="Accuracy">{row.correctAnswers + row.wrongAnswers > 0 ? t("{value0}%", { value0: row.accuracy }) : "-"}</td>
                        {report.session.settings.gameMode !== "athletics" && <>
                          <td data-label="Rewards">{formatRewards(row.quizMoney)}</td>
                          <td data-label="Score">{row.score}</td>
                        </>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <section className="report-reteach-section" aria-labelledby="reteach-title">
                <div className="report-section-heading"><div><span className="report-card-kicker">{t("Next lesson")}</span><h3 id="reteach-title">{t("Questions to revisit")}</h3></div><span>{report.missedQuestions.length}{" "}{t("item")}{report.missedQuestions.length === 1 ? "" : "s"}</span></div>
                <ul className="plain-list">
                  {report.missedQuestions.map((item) => <li key={item.questionId}><span>{item.prompt}</span><small>{item.misses}{" "}{t("misses")}</small></li>)}
                  {report.missedQuestions.length === 0 && <li>{t("No questions to revisit yet. This group is ready for the next challenge.")}</li>}
                </ul>
              </section>
            </>
          )}
        </section>
      </div>
    </div>
  );
}


export default function TeacherWorkspace({
  teacher,
  apiWakeState,
  initialMode,
  initialPath,
  onNavigate,
  onLogout,
  onAuthed
}: {
  teacher: TeacherUser | null;
  apiWakeState: ApiWakeState;
  initialMode: "login" | "signup";
  initialPath: string;
  onNavigate: (path: string, mode?: "quizStrike" | "teacher") => void;
  onLogout: () => void;
  onAuthed: (user: TeacherUser) => void;
}) {
  return teacher ? <TeacherDashboard teacher={teacher} initialPath={initialPath} onNavigate={onNavigate} onLogout={onLogout} /> : <TeacherAuth speaking={initialPath.includes("/speaking") || initialPath.startsWith("/speak/")} apiWakeState={apiWakeState} initialMode={initialMode} onAuthed={onAuthed} />;
}
