import { useSiteTranslation } from "../../ui/siteTranslation";
import type { SpeakingParticipantResult } from "@quizstrike/shared";
import { SpeakingReadingResults } from "./SpeakingReadingResults";
import "./speaking-reading.css";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { appRoute, getPublicPage, publicPagePath } from "../../seo/publicPages";
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Check,
  Clock3,
  HelpCircle,
  Lightbulb,
  LoaderCircle,
  MapPinned,
  Menu,
  MessageCircle,
  Mic,
  Square,
  RotateCcw,
  ScanLine,
  Sparkles,
  Trophy,
  Target,
  UserRound,
  UsersRound,
  Volume2,
  X
} from "lucide-react";
import {
  SPEAKING_LIMITS,
  hasHwgDoctorRubric,
  hwgDoctorGrade,
  resolveSpeakingSupportSettings,
  speakingFeedbackCopy,
  speakingScenarioResources,
  speakingRemainingSeconds,
  type SpeakingActivity,
  type SpeakingParticipant,
  type SpeakingSession,
  type SpeakingTurn
} from "@quizstrike/shared";
import { ApiError, speakingApi } from "../../api/client";
import GyakutenEigoBrand from "../../ui/GyakutenEigoBrand";
import SiteLanguagePicker from "../../ui/SiteLanguagePicker";
import ProductHubHeader from "../../ui/ProductHubHeader";
import { useHydrated } from "../../ui/useHydrated";
import { formatDuration } from "./speakingData";
import { browserTtsProvider } from "./speakingProviders";
import { testSpeakingMicrophone } from "./speakingPreflight";
import { cancelSpeakingAudioCapture, createSpeakingAudioActivityMonitor, createSpeakingAudioRecorder, disposeSpeakingAudioCapture, stopSpeakingAudioCapture, type SpeakingAudioCapture } from "./speakingRecorder";
import SpeakingVoiceSelector from "./SpeakingVoiceSelector";
import { getBrowserSpeechSynthesis, getCuratedSpeakingVoices, getDefaultCuratedSpeakingVoice, persistSpeakingVoiceSelection, readBrowserSpeechVoices, readSpeakingVoiceForSession, readSpeakingVoicePreference, speakingVoiceIdForSession } from "./speakingVoices";
import { hasStudentSpeech, ResultPanel, scoreFor } from "./SpeakingResultPanel";
import { mergeSpeakingTurns, nextSpeakingPollDelay, shouldAcceptSpeakingRevision, speakingTimerReference, speakingUiState, type SpeakingUiState, type SpeakingVoiceState } from "./speakingLifecycle";
import SpeakingAvatar from "./avatar/SpeakingAvatar";
import { speakingAvatarState } from "./avatar/avatarBehavior";
import { SPEAKING_AVATARS } from "./avatar/speakingAvatars";
import { isKeyboardEditingTarget, isSpaceShortcutEvent } from "./speakingKeyboard";
import { SpeakingSupportPanel, SpeakingKeywords, SpeakingReferenceSheet, type SpeakingSupportTab } from "./SpeakingSupportPanel";
import { getSpeakingSupportTabs } from "./SpeakingSupportPanel";
import { speakingModeAction, speakingModeIntro, speakingModeLabel } from "./speakingCopy";
import { localSpeechMessage } from "./localSpeech/diagnostics";
import { LocalSpeechError } from "./localSpeech/audio";
import { speakCheckRecognizer } from "./localSpeech/browserSpeech";
import "./speaking.css";
import "./speaking-layout.css";
import "./speaking-scene.css";
import "./speaking-workspace.css";

const SpeakingLocalReadiness = lazy(() => import("./localSpeech/SpeakingLocalReadiness"));
const SpeakingReadAloud = lazy(() => import("./SpeakingReadAloud"));

type SpeakingRoute =
  | { kind: "home" }
  | { kind: "read-aloud" }
  | { kind: "join"; code?: string }
  | { kind: "session"; id: string }
  | { kind: "prepare"; id?: string }
  | { kind: "result"; id: string };

type Navigate = (nextPath: string) => void;

type JoinResponse = { activity: SpeakingActivity; participant: SpeakingParticipant; session: SpeakingSession; token: string };
type SessionResponse = { activity: SpeakingActivity; participant: SpeakingParticipant; session: SpeakingSession; turns: SpeakingTurn[] };
type SpeakingEvaluationStatus = "queued" | "running" | "retrying" | "completed" | "failed";
type ResultResponse = { result: SpeakingParticipantResult; evaluationStatus?: SpeakingEvaluationStatus; evaluationRetryable?: boolean; evaluationManualRetryAt?: string; nextRetryAt?: string };

const normalizePath = (path: string) => (path === "/" ? path : path.replace(/\/+$/u, ""));
const decodeRouteSegment = (segment: string) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

const parseRoute = (path: string): SpeakingRoute => {
  const segments = normalizePath(path).split("/").filter(Boolean).map(decodeRouteSegment);
  if (segments.length <= 1) return { kind: "home" };
  if (segments[1] === "read-aloud") return { kind: "read-aloud" };
  if (segments[1] === "join") return { kind: "join", ...(segments[2] ? { code: segments[2].toUpperCase() } : {}) };
  if (segments[1] === "session" && segments[2]) return { kind: "session", id: segments[2] };
  if (segments[1] === "prepare" && (segments[2] || import.meta.env.VITE_SPEAKING_LOCAL_DIAGNOSTICS === "true")) return { kind: "prepare", id: segments[2] };
  if (segments[1] === "result" && segments[2]) return { kind: "result", id: segments[2] };
  return { kind: "home" };
};

const getErrorMessage = (error: unknown, fallback: string) => {
  if (!(error instanceof ApiError)) return fallback;
  if (error.status === 0 && error.kind === "timeout") return "The speaking task took too long to respond. It may be waking up; wait a few seconds and try again.";
  if (error.status === 0 && error.kind === "network") return "We can open the speaking task, but this network cannot reach the server. Try again, or ask your teacher for help.";
  return error.message;
};
const isFatalParticipantAuthorizationError = (error: unknown) => error instanceof ApiError && [401, 403, 404].includes(error.status);

const saveJoinCredentials = (payload: JoinResponse) => {
  sessionStorage.setItem(`speaking-token:${payload.session.id}`, payload.token);
  sessionStorage.setItem(`speaking-participant-token:${payload.participant.id}`, payload.token);
  sessionStorage.setItem("speaking-current-session", JSON.stringify({ sessionId: payload.session.id, participantId: payload.participant.id }));
};

const tokenForSession = (sessionId: string) => sessionStorage.getItem(`speaking-token:${sessionId}`) ?? "";

export default function SpeakingPracticeApp({ initialPath }: { initialPath?: string }) {
  const { language } = useSiteTranslation();
  const [path, setPath] = useState(() => initialPath ?? appRoute(window.location.pathname));
  const route = parseRoute(path);

  const navigate = useCallback<Navigate>((nextPath) => {
    const target = new URL(nextPath, window.location.origin);
    const page = getPublicPage(target.pathname);
    const pathname = page ? publicPagePath(page.route, language) : normalizePath(target.pathname);
    const targetPath = `${pathname}${target.search}${target.hash}`;
    window.history.pushState(null, "", targetPath);
    // Notify the outer product router too, including teacher links.
    window.dispatchEvent(new PopStateEvent("popstate"));
    setPath(appRoute(pathname));
    window.scrollTo(0, 0);
  }, [language]);

  useEffect(() => {
    const previousSite = document.body.dataset.site;
    document.body.dataset.speaking = "true";
    document.body.dataset.site = "performance";
    const onPopState = () => setPath(appRoute(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => {
      speakCheckRecognizer.dispose();
      delete document.body.dataset.speaking;
      if (previousSite === undefined || previousSite === "performance") delete document.body.dataset.site;
      else document.body.dataset.site = previousSite;
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  useEffect(() => {
    if (route.kind !== "prepare" && route.kind !== "session") speakCheckRecognizer.dispose();
  }, [route.kind]);

  return (
    <div className="speaking-app" id="main-content" tabIndex={-1}>
      {route.kind === "home" && <SpeakingHome navigate={navigate} />}
      {route.kind === "read-aloud" && <ReadingPracticeEntry navigate={navigate} />}
      {route.kind === "join" && <SpeakingJoinPage key={route.code ?? "manual"} navigate={navigate} initialCode={route.code} />}
      {route.kind === "session" && <SpeakingSessionPage key={route.id} navigate={navigate} sessionId={route.id} />}
      {route.kind === "prepare" && (route.id
        ? <SpeakingSessionPage key={"prepare-" + route.id} navigate={navigate} sessionId={route.id} showPreparation />
        : <div className="speaking-page-shell"><SpeakingTopbar navigate={navigate} student /><main className="speaking-form-card speaking-local-prep speaking-local-diagnostics"><Suspense fallback={null}><SpeakingLocalReadiness diagnostic /></Suspense></main></div>)}
      {route.kind === "result" && <SpeakingResultPageV2 key={route.id} navigate={navigate} participantId={route.id} />}
    </div>
  );
}

function SpeakingBrand({ navigate, compact = false, markOnly = false }: { navigate: Navigate; compact?: boolean; markOnly?: boolean }) {
  const { t } = useSiteTranslation();
  return <button className={`speaking-brand${compact ? " speaking-brand-compact" : ""}`} type="button" onClick={() => navigate("/speak")} aria-label={t("GyakutenEigo Speaking Tasks home")}>{markOnly ? <span className="speaking-brand-mark"><MessageCircle size={compact ? 22 : 28} strokeWidth={2.2} aria-hidden="true" /></span> : <GyakutenEigoBrand compact={compact} className="speaking-brand-logo" />}</button>;
}

function SpeakingTopbar({ navigate, active = "home", teacher = false, student = false, reading = false, studentSetup = false, studentLabel = "Student" }: { navigate: Navigate; student?: boolean; reading?: boolean; studentSetup?: boolean; studentLabel?: string; active?: "home" | "join" | "teacher"; teacher?: boolean }) {
  const { t } = useSiteTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  if (student && studentSetup) {
    const initial = studentLabel.trim().charAt(0).toUpperCase() || "S";
    return <header className="speaking-topbar speaking-student-topbar speaking-setup-topbar"><SpeakingBrand navigate={navigate} /><SiteLanguagePicker /><div className="speaking-setup-account"><span>{t("Speak today. A wider tomorrow.")}</span><span className="speaking-setup-account-avatar" aria-label={t("Signed in as {value0}", { value0: studentLabel })}>{initial}</span></div></header>;
  }
  if (student) return <header className={`speaking-topbar speaking-student-topbar${reading ? " speaking-reading-topbar" : ""}`}><SpeakingBrand navigate={navigate} compact />{!reading && <span>{t("Speaking Task")}</span>}<SiteLanguagePicker /></header>;
  return <header className={`speaking-topbar${teacher ? " speaking-topbar-teacher" : ""}`}><SpeakingBrand navigate={navigate} compact /><nav id="speaking-navigation" className={`speaking-topbar-actions${menuOpen ? " is-open" : ""}`} aria-label={t("Speaking Tasks navigation")}><button type="button" className={active === "home" ? "is-active" : ""} onClick={() => navigate("/speak")}><Sparkles size={16} aria-hidden="true" />{t("Speaking tasks")}</button><button type="button" className={active === "join" ? "is-active" : ""} onClick={() => navigate("/speak/join")}><ScanLine size={16} aria-hidden="true" />{t("Join a task")}</button><button type="button" className={active === "teacher" ? "is-active" : ""} onClick={() => navigate("/speak/teacher")}><UserRound size={16} aria-hidden="true" />{t("Teacher tools")}</button></nav><SiteLanguagePicker /><button className="speaking-menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="speaking-navigation" onClick={() => setMenuOpen((open) => !open)}><Menu size={20} aria-hidden="true" /><span>{t("Menu")}</span></button></header>;
}

function SpeakingHome({ navigate }: { navigate: Navigate }) {
  const { language } = useSiteTranslation();
  const enabled = useReadingAvailability();
  const ready=useHydrated();
  const ja=language==="ja";
  return <div className="ge-speak-home">
    <ProductHubHeader active="speaking" onLogin={()=>navigate("/speak/teacher")} onGetStarted={()=>navigate("/speak/teacher?auth=signup")}/>
    <main className="arc-shell">
      <section className="arc-wrap arc-hero" lang={language}>
        <div>
          <strong>SpeakCheck</strong>
          <h1>{ja?"英語で":"Your turn"}<br/><em>{ja?"話してみよう！":"to speak."}</em></h1>
          <p>{ja?"先生のコードを入力して、マイクの準備をしよう。":"Enter the code from your teacher. You’ll see the task and check your microphone before you start."}</p>
          <form className="arc-code" onSubmit={event=>{
            event.preventDefault();
            const field=event.currentTarget.querySelector("input")!;
            navigate("/speak/join/"+field.value.normalize("NFKC").toUpperCase());
          }}>
            <label htmlFor="task-code">{ja?"6文字の課題コード":"6-character task code"}</label>
            <div><input id="task-code" required autoComplete="off" autoCapitalize="characters" pattern="[a-zA-Z0-9Ａ-Ｚａ-ｚ０-９]{6}" maxLength={6} placeholder="ABC123"/>
            <button disabled={!ready}>{ja?"参加":"Join"} →</button></div>
          </form>
          {enabled && <a className="arc-try" href="/speak/read-aloud">{ja?"音読チェック":"Read Aloud"}</a>}
        </div>
        <img src="/arcade/speak.webp" alt="" fetchPriority="high"/>
      </section>
      <div className="arc-wrap arc-tools">
       <section><h2>{ja?"話す前に":"Before you speak"}</h2><p>{ja?"静かな場所でヘッドセットをつけ、マイクの使用を許可してください。":"Find a quiet spot, put on your headphones and allow microphone access when prompted."}</p></section>
       <section><h2>{ja?"先生の方へ":"For teachers"}</h2><p>{ja?"場面と評価基準を選び、コードを配って、生徒の解答を確認できます。":"Choose a scenario and rubric, share a code and review each student’s responses."}</p><a href="/teacher/speaking">{ja?"課題を管理":"Manage tasks"} →</a></section>
      </div>
    </main>
  </div>;
}

function useReadingAvailability() {
  const [enabled, setEnabled] = useState<boolean>();
  useEffect(() => {
    let current = true;
    void speakingApi.readingAvailability().then((result) => { if (current) setEnabled(result.enabled); })
      .catch(() => { if (current) setEnabled(false); });
    return () => { current = false; };
  }, []);
  return enabled;
}

function ReadingPracticeEntry({ navigate }: { navigate: Navigate }) {
  const { language } = useSiteTranslation();
  const enabled = useReadingAvailability();
  return <div className="speaking-page-shell"><SpeakingTopbar navigate={navigate} student reading />
    {enabled
      ? <Suspense fallback={null}><SpeakingReadAloud onJoin={() => navigate("/speak/join")} /></Suspense>
      : enabled === false && <main className="speaking-empty-card"><p role="status">{language === "ja" ? "音読チェックは現在利用できません。" : "Read Aloud is currently unavailable."}</p></main>}
  </div>;
}


interface SpeakingScreenProps { statusText?: string; avatarPaused?: boolean; suspendAvatarRendering?: boolean; activity: SpeakingActivity; state: SpeakingUiState; remainingSeconds: number; turns: SpeakingTurn[]; onMic: () => void; onReplay?: (text?: string) => void; onHelp?: () => void; helpLoading?: boolean; helpResponse?: { hint: string; english?: string; helpCount?: number }; onBrandClick?: () => void; onFinish: () => void; disabled?: boolean; supportDisabled?: boolean; finishDisabled?: boolean; }
const stateDescriptions: Record<SpeakingUiState, string> = { ready: "Your turn · Tap the microphone to speak.", listening: "Listening · Tap again when you finish.", thinking: "Processing your answer…", "ai-speaking": "Your partner is speaking…" };
const SPEAKING_SUPPORT_DOCK_QUERY = "(min-width: 700px) and (min-height: 481px)";
const SPEAKING_SUPPORT_DRAWER_QUERY = "(max-width: 699px), (max-height: 480px)";

function SpeakingStudentScreenV2({ statusText, avatarPaused = false, suspendAvatarRendering, activity, state, remainingSeconds, turns, onMic, onReplay, onHelp, helpLoading = false, helpResponse, onBrandClick, onFinish, disabled = false, supportDisabled = false, finishDisabled = false }: SpeakingScreenProps) {
  const { t } = useSiteTranslation();
  const supportSettings = resolveSpeakingSupportSettings(activity.supportSettings);
  const supportTabs = getSpeakingSupportTabs(activity);
  const hasSupportPanel = supportTabs.length > 0;
  const showContextButton = supportTabs.some((tab) => tab.id === "context");
  const showEnglishButton = supportTabs.some((tab) => tab.id === "useful-english");
  const showHelpButton = supportSettings.allowHelp && Boolean(onHelp);
  const [supportOpen, setSupportOpen] = useState(() => hasSupportPanel && (showContextButton || typeof window === "undefined" || window.matchMedia(SPEAKING_SUPPORT_DOCK_QUERY).matches));
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const conversationButtonRef = useRef<HTMLButtonElement>(null);
  const supportButtonRef = useRef<HTMLButtonElement>(null);
  const supportInvokerRef = useRef<HTMLButtonElement | null>(null);
  const conversationCloseRef = useRef<HTMLButtonElement>(null);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const replyContentRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const [dismissedHelp, setDismissedHelp] = useState<typeof helpResponse>();
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const transcriptListRef = useRef<HTMLDivElement>(null);
  const transcriptAwayFromBottomRef = useRef(false);
  const transcriptUserIntentRef = useRef(false);
  const resources = speakingScenarioResources(activity.scenarioResources);
  const currentAiTurn = [...turns].reverse().find((turn) => turn.speaker === "ai");
  const partnerText = currentAiTurn?.text ?? resources.openingLine;
  const visibleHelp = helpResponse !== dismissedHelp ? helpResponse : undefined;
  const durationProgress = Math.max(0, Math.min(100, (remainingSeconds / Math.max(1, activity.durationSeconds)) * 100));
  const micLabel = statusText ?? (state === "ai-speaking" ? "Stop playback" : state === "listening" ? "Stop speaking" : state === "thinking" ? "Processing your answer" : "Tap to speak");
  const micCaption = statusText ?? (state === "ai-speaking" ? "Stop playback" : state === "listening" ? "Listening…" : state === "thinking" ? "Processing…" : "Tap to speak");
  const pendingReply = state === "thinking" && !statusText;
  const [slowReply, setSlowReply] = useState(false);
  useEffect(() => {
    if (!pendingReply) {
      setSlowReply(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowReply(true), 4_000);
    return () => window.clearTimeout(timer);
  }, [pendingReply]);
  const partnerImage = SPEAKING_AVATARS.default.fallbackImageSrc;
  const [supportTab, setSupportTab] = useState<SpeakingSupportTab>(() => showContextButton ? "context" : supportTabs[0]?.id ?? "useful-english");
  const turnLabel = statusText ?? (state === "ready" ? "Your turn" : state === "listening" ? "Listening…" : state === "thinking" ? "Processing…" : "Your partner is speaking…");
  const helperText = statusText ?? (helpLoading ? "Getting a hint…" : pendingReply && slowReply ? "Still working on your reply. No need to record again." : stateDescriptions[state]);

  useEffect(() => {
    // New utterances start at the top, including when an older hint is open.
    if (replyContentRef.current) replyContentRef.current.scrollTop = 0;
  }, [partnerText]);

  useEffect(() => {
    // Reveal a requested hint in the same scroller without moving the card,
    // Replay button or page. Closing it returns to the dialogue.
    const content = replyContentRef.current;
    if (content) content.scrollTop = hintRef.current?.offsetTop ?? 0;
  }, [visibleHelp]);

  useEffect(() => {
    if (!transcriptOpen) return;
    const frame = window.requestAnimationFrame(() => conversationCloseRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [transcriptOpen]);

  useEffect(() => {
    if (!transcriptOpen) return;
    const media = window.matchMedia(SPEAKING_SUPPORT_DRAWER_QUERY);
    const fitDrawers = () => {
      if (!media.matches) return;
      const focusWasInSupport = Boolean(document.activeElement?.closest("#speaking-scene-support"));
      setSupportOpen(false);
      if (focusWasInSupport) conversationCloseRef.current?.focus();
    };
    // Opening Conversation already collapses support in its click handler.
    // Only react to a later rotation here, so a delayed effect cannot close
    // support that the learner has just reopened.
    media.addEventListener("change", fitDrawers);
    return () => media.removeEventListener("change", fitDrawers);
  }, [transcriptOpen]);

  const closeSupport = useCallback(() => {
    setSupportOpen(false);
    window.requestAnimationFrame(() => (supportInvokerRef.current ?? supportButtonRef.current)?.focus());
  }, []);

  const closeConversation = useCallback(() => {
    setTranscriptOpen(false);
    window.requestAnimationFrame(() => conversationButtonRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!hasSupportPanel) {
      setSupportOpen(false);
      return;
    }
    if (!supportTabs.some((tab) => tab.id === supportTab)) setSupportTab(supportTabs[0]!.id);
  }, [hasSupportPanel, supportTab, supportTabs]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const transcript = transcriptListRef.current;
      if (!transcript || transcriptAwayFromBottomRef.current) {
        if (transcript) setShowJumpToLatest(true);
        return;
      }
      transcript.scrollTop = transcript.scrollHeight;
      setShowJumpToLatest(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [turns.length, pendingReply, transcriptOpen]);

  const handleTranscriptScroll = useCallback(() => {
    const transcript = transcriptListRef.current;
    if (!transcript) return;
    const atBottom = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight <= 56;
    if (!transcriptUserIntentRef.current && !transcriptAwayFromBottomRef.current && !atBottom) {
      transcript.scrollTop = transcript.scrollHeight;
      return;
    }
    transcriptAwayFromBottomRef.current = !atBottom;
    setShowJumpToLatest(!atBottom);
  }, []);

  const scrollToLatest = useCallback((behavior: ScrollBehavior = "smooth") => {
    const transcript = transcriptListRef.current;
    if (!transcript) return;
    transcriptUserIntentRef.current = false;
    transcriptAwayFromBottomRef.current = false;
    setShowJumpToLatest(false);
    transcript.scrollTo({ top: transcript.scrollHeight, behavior });
  }, []);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (supportOpen && document.activeElement?.closest("#speaking-scene-support")) {
        closeSupport();
      } else if (transcriptOpen) {
        closeConversation();
      } else if (supportOpen) {
        closeSupport();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [transcriptOpen, supportOpen, closeSupport, closeConversation]);

  useEffect(() => {
    const handleSpacebar = (event: KeyboardEvent) => {
      if (!isSpaceShortcutEvent(event) || disabled) return;
      if (isKeyboardEditingTarget(event)) return;
      event.preventDefault();
      onMic();
    };
    window.addEventListener("keydown", handleSpacebar);
    return () => window.removeEventListener("keydown", handleSpacebar);
  }, [disabled, onMic]);

  const openSupport = (invoker: HTMLButtonElement, tab = supportTab) => {
    supportInvokerRef.current = invoker;
    setSupportTab(tab);
    setSupportOpen(true);
    // When the requested tab is already open, there is no state change to focus it.
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>('#speaking-scene-support [role="tabpanel"]')?.focus());
    if (window.matchMedia(SPEAKING_SUPPORT_DRAWER_QUERY).matches) setTranscriptOpen(false);
  };

  return <div className={"speaking-student-screen speaking-scene-screen speaking-student-screen-" + state}>
    <header className="speaking-student-header">
      <div className="speaking-student-brand"><SpeakingBrand navigate={onBrandClick ?? (() => undefined)} compact markOnly /><span className="speaking-student-wordmark">SpeakCheck</span></div>
      <div className="speaking-student-context"><span className={`speaking-student-product speaking-student-mode speaking-mode-${activity.mode}`}>{t(speakingModeLabel(activity.mode))}</span><ChevronRight size={24} aria-hidden="true" /><strong title={activity.title}>{activity.title}</strong></div>
      <div className="speaking-student-timer"><span className="speaking-student-time"><Clock3 size={21} aria-hidden="true" />{formatDuration(remainingSeconds)}{" "}{t("left")}</span><span className="speaking-student-progress" aria-label={Math.round(durationProgress) + "% time remaining"}><span style={{ width: durationProgress + "%" }} /></span><button type="button" onClick={onFinish} disabled={finishDisabled}>{t(speakingModeAction(activity.mode, "finish"))}</button></div>
    </header>
    <div className={`speaking-student-grid speaking-scene${supportOpen ? "" : " is-support-collapsed"}${!hasSupportPanel ? " no-support-panel" : ""}`}>
      <div className="speaking-student-center speaking-scene-stage">
        <div className="speaking-scene-partner"><SpeakingAvatar className="speaking-scene-avatar" state={speakingAvatarState(state, avatarPaused)} suspendRendering={suspendAvatarRendering} /><span className="speaking-partner-role">{activity.aiRole}</span></div>
        <section className={`speaking-live-reply speaking-scene-reply${partnerText.length > 90 ? " is-long-reply" : ""}`} aria-live="polite">
          <div className="speaking-partner-message"><div ref={replyContentRef} className="speaking-reply-content" role="region" aria-label={t("Current speaking partner")} tabIndex={0} data-keyboard-input><span className="speaking-card-kicker">{activity.aiRole}</span><p>{partnerText}</p>
            {visibleHelp && <div ref={hintRef} className="speaking-help-response speaking-scene-hint" role="status"><Lightbulb size={24} aria-hidden="true" /><div><strong>{t("Hint")}</strong><p>{visibleHelp.hint}</p>{visibleHelp.english && <span>{visibleHelp.english}</span>}</div><button type="button" className="speaking-icon-button" aria-label={t("Close hint")} onClick={() => { setDismissedHelp(helpResponse); window.requestAnimationFrame(() => helpButtonRef.current?.focus()); }}><X size={20} aria-hidden="true" /></button></div>}
          </div>
          </div>
        </section>
        <footer className="speaking-student-controls speaking-scene-controls" aria-label={t("Speaking controls")}>
          <div className="speaking-scene-control-group">
          {showEnglishButton && <button ref={supportButtonRef} className="speaking-scene-utility speaking-english-button" type="button" onClick={(event) => openSupport(event.currentTarget, "useful-english")} disabled={supportDisabled} aria-label={t("Useful English")} aria-controls="speaking-scene-support" aria-expanded={supportOpen && supportTab === "useful-english"}><span className="speaking-scene-control-icon"><BookOpenText size={28} aria-hidden="true" /></span><span>{t("Useful English")}</span></button>}
          </div>
          <div className="speaking-student-mic-wrap"><strong className="speaking-turn-state">{t(turnLabel)}</strong><button className={"speaking-student-mic speaking-student-mic-" + state} type="button" onClick={onMic} disabled={disabled} aria-label={t(micLabel)}>{state === "thinking" ? <LoaderCircle size={62} className="speaking-spin" aria-hidden="true" /> : state === "ai-speaking" || state === "listening" ? <Square size={48} aria-hidden="true" /> : <Mic size={62} strokeWidth={1.65} aria-hidden="true" />}</button><span>{t(micCaption)}</span></div>
          <div className="speaking-scene-control-group speaking-scene-control-group-end">
          {supportSettings.allowReplay && <button type="button" className="speaking-scene-utility speaking-replay-button" onClick={() => onReplay?.(currentAiTurn?.text)} disabled={disabled || !onReplay || !currentAiTurn || state !== "ready"} aria-label={t("Replay current partner message")}><span className="speaking-scene-control-icon"><RotateCcw size={28} aria-hidden="true" /></span><span>{t("Replay")}</span></button>}
          </div>
          <div className="speaking-scene-extra-controls">
          {supportSettings.showTranscript && <button ref={conversationButtonRef} className="speaking-scene-utility speaking-scene-conversation-toggle" type="button" aria-label={t("Conversation") + " " + t("Your conversation so far")} title={t("Your conversation so far")} aria-expanded={transcriptOpen} aria-controls="speaking-conversation-drawer" onClick={() => { setTranscriptOpen((open) => !open); if (window.matchMedia(SPEAKING_SUPPORT_DRAWER_QUERY).matches) setSupportOpen(false); }}><span className="speaking-scene-control-icon"><MessageCircle size={24} strokeWidth={1.8} aria-hidden="true" /></span><span>{t("Conversation")}</span></button>}
          {showContextButton && <button ref={showEnglishButton ? undefined : supportButtonRef} className="speaking-scene-utility speaking-student-context-button" type="button" onClick={(event) => supportOpen && supportTab === "context" ? closeSupport() : openSupport(event.currentTarget, "context")} disabled={supportDisabled} aria-label={t("Open Context support")} aria-controls="speaking-scene-support" aria-expanded={supportOpen && supportTab === "context"}><span className="speaking-scene-control-icon"><MapPinned size={35} strokeWidth={1.8} aria-hidden="true" /></span><span>{t("Context")}</span></button>}
          {showHelpButton && <button ref={helpButtonRef} className="speaking-scene-utility speaking-student-help-button" type="button" onClick={onHelp} disabled={supportDisabled || state !== "ready" || helpLoading} aria-busy={helpLoading} aria-label={t("Ask for a hint")}><span className="speaking-scene-control-icon">{helpLoading ? <LoaderCircle size={35} className="speaking-spin" aria-hidden="true" /> : <Lightbulb size={35} strokeWidth={1.8} aria-hidden="true" />}</span><span>{t("Help")}</span></button>}
          </div>
          <p className="speaking-student-status" aria-live="polite">{t(helperText)}</p>
        </footer>
        {supportSettings.showTranscript && <>
          <section id="speaking-conversation-drawer" className="speaking-transcript-card speaking-scene-conversation" hidden={!transcriptOpen} aria-labelledby="speaking-conversation-title">
           <div className="speaking-transcript-heading"><MessageCircle size={26} strokeWidth={1.8} aria-hidden="true" /><div><h2 id="speaking-conversation-title">{t("Conversation")}</h2><span>{turns.length}{" "}{t("turns")}</span></div><button ref={conversationCloseRef} type="button" className="speaking-icon-button" onClick={closeConversation} aria-label={t("Close conversation")}><X size={20} aria-hidden="true" /></button></div>
           {showJumpToLatest && <button type="button" className="speaking-jump-latest" onClick={() => scrollToLatest()}><span>{t("Jump to latest")}</span><ChevronDown size={17} aria-hidden="true" /></button>}
           <div ref={transcriptListRef} className="speaking-transcript-list" tabIndex={0} data-keyboard-input onKeyDown={() => { transcriptUserIntentRef.current = true; }} role="list" aria-label={t("Conversation turns")} aria-live="polite" aria-busy={pendingReply} onPointerDown={() => { transcriptUserIntentRef.current = true; }} onTouchStart={() => { transcriptUserIntentRef.current = true; }} onWheel={() => { transcriptUserIntentRef.current = true; }} onScroll={handleTranscriptScroll}>
             {turns.map((turn) => <StudentTranscriptTurnV2 key={turn.id} activity={activity} turn={turn} onReplay={supportSettings.allowReplay && state === "ready" && !disabled ? onReplay : undefined} />)}
             {pendingReply && <div className="speaking-transcript-turn speaking-transcript-turn-ai is-pending" role="listitem"><div className="speaking-turn-avatar speaking-turn-avatar-ai">{partnerImage ? <img src={partnerImage} alt="" aria-hidden="true" /> : <MessageCircle size={22} aria-hidden="true" />}</div><div className="speaking-turn-body"><p className="speaking-turn-label">{t("Speaking partner ·")}{" "}{activity.aiRole}</p><div className="speaking-turn-bubble" role="status"><div><span className="speaking-pending-dots" aria-hidden="true">•••</span><strong>{t("Processing your answer…")}</strong></div></div></div></div>}
           </div>
          </section>
        </>}

       {hasSupportPanel && <>
         <aside id="speaking-scene-support" className={`speaking-student-sidebar${supportOpen ? " is-open" : " is-collapsed"}`} hidden={!supportOpen}>
           <SpeakingSupportPanel workspace activity={activity} activeTab={supportTab} onTabChange={setSupportTab} onClose={closeSupport} />
         </aside>
       </>}
       </div>
     </div>
   </div>;
}
function StudentTranscriptTurnV2({ activity, turn, onReplay }: { activity: SpeakingActivity; turn: SpeakingTurn; onReplay?: (text?: string) => void }) {
  const { t, locale } = useSiteTranslation();
  const isAi = turn.speaker === "ai";
  const createdAt = new Date(turn.createdAt);
  const time = Number.isNaN(createdAt.getTime()) ? "" : createdAt.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  return <article className={"speaking-transcript-turn " + (isAi ? "speaking-transcript-turn-ai" : "speaking-transcript-turn-student")} role="listitem">
    <div className={"speaking-turn-avatar " + (isAi ? "speaking-turn-avatar-ai" : "speaking-turn-avatar-student")} aria-hidden="true"><img src={isAi ? SPEAKING_AVATARS.default.fallbackImageSrc : "/assets/speaking/student-avatar.png"} alt="" /></div>
    <div className="speaking-turn-body"><p className="speaking-turn-label">{isAi ? "Speaking partner · " + activity.aiRole : t("You")}</p><div className="speaking-turn-bubble"><div><strong>{turn.text}</strong></div><div className="speaking-turn-meta">{time && <time dateTime={turn.createdAt}>{time}</time>}{isAi && onReplay && <button type="button" onClick={() => onReplay(turn.text)} aria-label={t("Replay partner message")}><Volume2 size={22} strokeWidth={1.8} aria-hidden="true" /></button>}</div></div></div>
  </article>;
}


function StudentJourney({ step }: { step: number }) {
  const { t } = useSiteTranslation();
  return <ol className="speaking-journey" aria-label={t("Speaking task progress")}>{["Join", "Get ready", "Speak", "Finish"].map((label, index) => <li key={label} aria-current={step === index ? "step" : undefined}><span>{index < step ? <Check size={14} aria-hidden="true" /> : index + 1}</span>{t(label)}</li>)}</ol>;
}

function SpeakingJoinPage({ navigate, initialCode }: { navigate: Navigate; initialCode?: string }) {
  const { t } = useSiteTranslation();
  const [code, setCode] = useState(initialCode ?? "");
  const [identifier, setIdentifier] = useState("");
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState<JoinResponse>();
  const joinRequestIdRef = useRef<string | undefined>(undefined);
  const joinSecretRef = useRef<string | undefined>(undefined);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setJoining(true);
    try {
      if (!joinRequestIdRef.current) joinRequestIdRef.current = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : String(Date.now()) + "-" + String(Math.random());
      const key = `speaking-pending-join:${code}`;
      const saved = sessionStorage.getItem(key);
      let pending: { requestId: string; token: string } | undefined;
      try {
        const candidate = saved ? JSON.parse(saved) : undefined;
        if (typeof candidate?.requestId === "string" && /^[a-f0-9]{64}$/.test(candidate?.token)) pending = candidate;
      } catch { /* Replace a malformed pending record, without losing other sessions. */ }
      if (pending) {
        joinRequestIdRef.current = pending.requestId;
        joinSecretRef.current = pending.token;
      } else {
        joinSecretRef.current = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
        sessionStorage.setItem(key, JSON.stringify({ requestId: joinRequestIdRef.current, token: joinSecretRef.current }));
      }
      const payload = await speakingApi.join(code, identifier.trim() || undefined, joinRequestIdRef.current, joinSecretRef.current) as JoinResponse;
      saveJoinCredentials(payload);
      sessionStorage.removeItem(`speaking-pending-join:${code}`);
      if (["completed", "evaluating", "error"].includes(payload.participant.status)) { navigate("/speak/result/" + payload.participant.id); return; }
      if (payload.session.localTranscription) { navigate("/speak/prepare/" + payload.session.id); return; }
      joinRequestIdRef.current = undefined;
      setJoined(payload);
    } catch (joinError) {
      setError(getErrorMessage(joinError, "このクラスルームに参加できませんでした。コードを確認してください。"));
    } finally { setJoining(false); }
  };
  if (joined) return <SpeakingPreActivityPageV2 navigate={navigate} joined={joined} />;
  return <div className="speaking-page-shell speaking-join-page"><ProductHubHeader active="speaking" onLogin={()=>navigate("/speak/teacher")} onGetStarted={()=>navigate("/speak/teacher?auth=signup")}/><main className="speaking-join-layout"><section className="speaking-join-copy"><span className="speaking-eyebrow"><ScanLine size={15} aria-hidden="true" />{" "}{t("Student entry")}</span><h1>{t("Join your speaking task")}</h1><p>{t("Enter the code from your teacher.")}</p><p lang="ja">先生からのコードと、指定された名前・出席番号を入力してください。</p><img className="ge-join-art" src="/arcade/speak.webp" alt=""/></section><form className="speaking-form-card" onSubmit={submit}><div className="speaking-form-heading"><span>{t("Join a classroom")}</span><h2>{initialCode ? t("Your teacher’s session") : t("Enter session code")}</h2><p>{initialCode ? t("Your code is already filled in. Add your name or student number below.") : t("Ask your teacher for the six-character code.")}</p></div><label htmlFor="speaking-activity-code">{t("Session code")}<input id="speaking-activity-code" required autoCapitalize="characters" spellCheck={false} enterKeyHint="next" pattern="[A-Z0-9]{6}" className="speaking-code-input" value={code} onChange={(event) => { setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6)); setError(""); }} placeholder="ABC123" autoComplete="off" maxLength={6} /></label><label htmlFor="speaking-identifier">{t("Nickname or student number")}{" "}<small>{t("(if requested by your teacher)")}</small><input autoComplete="off" id="speaking-identifier" value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder={t("e.g. Hana")} maxLength={80} /></label>{error && <p className="speaking-error" role="alert">{t(error)}</p>}<button className="speaking-primary-button speaking-wide-button" type="submit" disabled={joining || code.length !== 6}>{joining ? <><LoaderCircle size={18} className="speaking-spin" aria-hidden="true" />{t("Joining…")}</> : <><ArrowRight size={18} aria-hidden="true" />{t("Join speaking task")}</>}</button><p className="speaking-privacy-note"><ShieldIcon /><span>{t("Your teacher can review your conversation and feedback. The app does not retain conversation recordings.")}</span></p></form></main><div className="speaking-join-footer"><button type="button" className="speaking-text-button" onClick={() => navigate("/speak")}><ArrowLeft size={16} aria-hidden="true" />{t("Back to Speaking Tasks")}</button></div></div>;
}

function ShieldIcon() { return <span className="speaking-privacy-dot" aria-hidden="true"><CircleCheck size={14} /></span>; }

function SpeakingPreActivityPageV2({ navigate, joined }: { navigate: Navigate; joined: JoinResponse }) {
  const { t } = useSiteTranslation();
  const resources = speakingScenarioResources(joined.activity.scenarioResources);
  const support = resolveSpeakingSupportSettings(joined.activity.supportSettings);
  const isPractice = joined.activity.mode === "practice";
  const [micState, setMicState] = useState<"idle" | "requesting" | "testing" | "ready" | "unverified" | "no-signal" | "denied" | "unsupported" | "waiting">("idle");
  const [micLevels, setMicLevels] = useState<number[]>(() => Array.from({ length: 12 }, () => 0));
  const [voices, setVoices] = useState<ReturnType<typeof getCuratedSpeakingVoices>>([]);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>();
  const [scenarioImageVisible, setScenarioImageVisible] = useState(Boolean(resources.imageSrc));
  const [error, setError] = useState("");
  const preflightRef = useRef<AbortController | undefined>(undefined);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      preflightRef.current?.abort();
      browserTtsProvider.cancel();
    };
  }, []);

  const refreshVoices = useCallback(() => {
    setVoices(getCuratedSpeakingVoices(readBrowserSpeechVoices()));
  }, []);

  useEffect(() => {
    refreshVoices();
    const synthesis = getBrowserSpeechSynthesis();
    if (!synthesis) return;
    const onVoicesChanged = () => refreshVoices();
    synthesis.addEventListener?.("voiceschanged", onVoicesChanged);
    return () => synthesis.removeEventListener?.("voiceschanged", onVoicesChanged);
  }, [refreshVoices]);

  useEffect(() => {
    if (voices.length === 0) return;
    const savedVoiceId = readSpeakingVoiceForSession(joined.session.id) ?? readSpeakingVoicePreference();
    const chosen = voices.find((voice) => voice.providerVoiceId === savedVoiceId) ?? getDefaultCuratedSpeakingVoice(readBrowserSpeechVoices());
    if (!chosen) return;
    setSelectedVoiceId(chosen.providerVoiceId);
    persistSpeakingVoiceSelection(joined.session.id, chosen);
  }, [joined.session.id, voices]);

  const startSession = useCallback(async () => {
    browserTtsProvider.cancel();
    setError("");
    try {
      await speakingApi.startParticipant(joined.session.id, joined.token);
      if (!mountedRef.current) return;
      navigate("/speak/session/" + joined.session.id);
    } catch (startError) {
      if (!mountedRef.current) return;
      const message = getErrorMessage(startError, "The activity is not ready yet.");
      if (startError instanceof ApiError && startError.status === 409 && /waiting/i.test(message)) {
        setMicState("waiting");
        navigate("/speak/session/" + joined.session.id);
      } else {
        setMicState("unverified");
        setError(message);
      }
    }
  }, [joined.session.id, joined.token, navigate]);

  const requestMicrophone = useCallback(async () => {
    if (micState === "requesting" || micState === "testing") return;
    browserTtsProvider.cancel();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMicState("unsupported");
      return;
    }
    setMicState("requesting");
    setMicLevels(Array.from({ length: 12 }, () => 0));
    setError("");
    preflightRef.current?.abort();
    const controller = new AbortController();
    preflightRef.current = controller;
    try {
      setMicState("testing");
      const detected = await testSpeakingMicrophone(
        controller.signal,
        undefined,
        (levels) => { if (mountedRef.current && levels.length > 0) setMicLevels(levels); }
      );
      if (controller.signal.aborted) return;
      if (detected === undefined) {
        setMicState("unverified");
        setError("Microphone access is allowed, but this browser could not measure input. Check your microphone before continuing.");
        return;
      }
      if (detected === false) {
        setMicState("no-signal");
        return;
      }
      setMicState("ready");
      sessionStorage.setItem("speaking-microphone-ready", "true");
      void startSession();
    } catch (micError) {
      if (controller.signal.aborted) return;
      setMicState("denied");
      setError(micError instanceof DOMException && micError.name === "NotAllowedError" ? "Microphone permission was denied. Allow microphone access, then try again." : "The microphone could not be tested. Check the device and try again.");
    }
  }, [micState, startSession]);

  const microphoneStatus = micState === "testing" ? "Listening…" : micState === "ready" ? "Microphone detected" : micState === "denied" ? "Microphone blocked" : micState === "no-signal" ? "No microphone detected" : micState === "waiting" ? "Waiting for your teacher" : "Waiting for microphone";
  const microphoneHelp = micState === "testing" ? "Say a few words so we can check your microphone." : micState === "ready" ? "You can retry the check if your microphone changes." : micState === "denied" ? "Allow access in your browser, then try again." : micState === "no-signal" ? "Check the mute switch or microphone, then test again." : "You can retry the check if your microphone changes.";
  const studentLabel = joined.participant.displayIdentifier?.trim() || "Student";
  const introClassName = "speaking-preactivity-intro" + (scenarioImageVisible ? " has-image" : "");

  return <div className="speaking-page-shell speaking-preactivity-page">
    <SpeakingTopbar navigate={navigate} student studentSetup studentLabel={studentLabel} />
    <StudentJourney step={1} />
    <main className={`speaking-preactivity-layout${joined.session.localTranscription ? " speaking-preactivity-local" : ""}`}>
      <section className="speaking-preactivity-hero">
        <div className={introClassName}>
          <div className="speaking-preactivity-copy">
            <span className={`speaking-eyebrow speaking-mode-badge speaking-mode-${joined.activity.mode}`}><ArrowRight size={13} strokeWidth={3} aria-hidden="true" /> {t(speakingModeLabel(joined.activity.mode))} · {isPractice ? t("Build your confidence") : t("Show what you can do")}</span>
            <h1>{joined.activity.title}</h1>
            <p>{t(speakingModeIntro(joined.activity.mode))}</p>
            <p className="speaking-preactivity-scenario">{joined.activity.scenario}</p>
            <div className="speaking-role-pills">
              <span><UserRound size={16} aria-hidden="true" />{t("You are:")}{" "}<strong>{joined.activity.studentRole}</strong></span>
              <span><UsersRound size={16} aria-hidden="true" />{t("Speaking partner:")}{" "}<strong>{joined.activity.aiRole}</strong></span>
              <span><Clock3 size={16} aria-hidden="true" />{formatDuration(joined.activity.durationSeconds)}</span>
            </div>
          </div>
          {scenarioImageVisible && resources.imageSrc && <img className="speaking-scenario-art" src={resources.imageSrc} alt={resources.imageAlt ?? ""} width={320} height={250} onError={() => setScenarioImageVisible(false)} />}
        </div>

        <article className="speaking-student-info-card speaking-task-card">
          <span className="speaking-info-card-icon speaking-info-card-icon-blue" aria-hidden="true"><BookOpenText size={27} strokeWidth={2.1} /></span>
          <div><h2>{t("Your task")}</h2><p>{resources.studentGoal}</p></div>
        </article>

        {support.showTargetExpressions && (joined.activity.targetExpressions.length > 0 || resources.usefulVocabulary.length > 0) && <article className="speaking-student-info-card speaking-expressions-card">
          <span className="speaking-info-card-icon speaking-info-card-icon-green" aria-hidden="true"><Target size={28} strokeWidth={2.1} /></span>
          <div><h2>{t("Target expressions")}</h2><p>{t("Examples to help you communicate; your own words are welcome.")}</p><ul>{joined.activity.targetExpressions.map((expression) => <li key={expression}>{expression}</li>)}</ul><SpeakingKeywords words={resources.usefulVocabulary} /></div>
        </article>}

        {support.showContext && <SpeakingReferenceSheet items={resources.referenceItems} />}

        <details className="speaking-evaluation-card">
          <summary><span className="speaking-evaluation-chevron" aria-hidden="true"><ChevronRight size={18} /></span><strong>{isPractice ? t("What to focus on") : t("What to show")}</strong></summary>
          <ul>{joined.activity.rubric.filter((criterion) => criterion.enabled).map((criterion) => <li key={criterion.id}><strong>{criterion.name}</strong><span>{criterion.description}</span></li>)}</ul>
        </details>
      </section>

      <section className="speaking-prep-card speaking-ready-card">
        {joined.session.localTranscription
          ? <Suspense fallback={<p role="status">{t("Checking your device…")}</p>}><SpeakingLocalReadiness structured={joined.session.structured}
            report={(status, signal) => speakingApi.localReadiness(joined.session.id, joined.token, status, signal)}
            onReady={() => void startSession()}
          />{error && <p className="speaking-error" role="alert">{t(error)}</p>}</Suspense>
          : <>
        <div className="speaking-ready-card-heading">
          <div>
            <span className="speaking-card-kicker">{t("Check your setup")}</span>
            <h2>{t("Get ready to speak")}</h2>
            <p>{t("Allow the microphone, then say a few words.")}<br />{t("Headphones are recommended in class.")}</p>
            <p lang="ja" className="speaking-operational-help">マイクを許可して、短く声を出してください。<br />ヘッドフォンの使用をおすすめします。</p>
          </div>
          <img className="speaking-prep-art" src="/arcade/speak.webp" alt="" width={118} height={118} />
        </div>

        <div className={"speaking-microphone-meter speaking-microphone-meter-" + micState} aria-live="polite" aria-label={t(microphoneStatus)}>
          <span className="speaking-microphone-badge" aria-hidden="true"><Mic size={25} strokeWidth={2.2} /></span>
          <div className="speaking-microphone-wave" aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <span key={index} className={(micLevels[index] ?? 0) > 0.04 ? "is-active" : ""} style={{ height: Math.max(4, Math.round((micLevels[index] ?? 0) * 54)) + "px" }} />)}</div>
          <strong>{t(microphoneStatus)}</strong>
        </div>
        <p className="speaking-preflight-status">{microphoneHelp}</p>

        <div className="speaking-prep-divider" />
        <SpeakingVoiceSelector voices={voices} selectedVoiceId={selectedVoiceId} previewDisabled={micState === "requesting" || micState === "testing" || micState === "ready"} onSelect={(voice) => { setSelectedVoiceId(voice.providerVoiceId); persistSpeakingVoiceSelection(joined.session.id, voice); }} />

        <details className="speaking-preflight-guidance">
          <summary><ChevronRight size={17} aria-hidden="true" /><Lightbulb size={18} aria-hidden="true" /><strong>{t("Microphone tips")}</strong></summary>
          <ul><li>{t("Allow microphone access for this site.")}</li><li>{t("Use headphones if the room is noisy.")}</li><li>{t("Speak close enough to the device for the input meter to move.")}</li></ul>
        </details>

        {error && <div className="speaking-error speaking-prep-error" role="alert"><strong>{t(error)}</strong></div>}
        {micState === "denied" && <div className="speaking-preflight-actions"><button type="button" className="speaking-outline-button" onClick={() => void requestMicrophone()}>{t("Retry microphone")}</button></div>}
        {micState === "unsupported" && <div className="speaking-error speaking-prep-error" role="alert"><strong>{t("This browser cannot record a microphone.")}</strong><span>{t("Use a current Chrome, Edge, or Safari browser on a secure connection.")}</span></div>}
        {micState === "no-signal" && <div className="speaking-preflight-actions"><button type="button" className="speaking-outline-button" onClick={() => void requestMicrophone()}>{t("Test again")}</button></div>}
        {micState === "requesting" ? <button type="button" className="speaking-primary-button speaking-wide-button" disabled><LoaderCircle size={18} className="speaking-spin" aria-hidden="true" />{t("Allowing microphone…")}</button> : micState === "testing" ? <button type="button" className="speaking-primary-button speaking-wide-button" disabled><LoaderCircle size={18} className="speaking-spin" aria-hidden="true" />{t("Listening for your voice…")}</button> : micState === "idle" || micState === "ready" ? <button type="button" className="speaking-primary-button speaking-wide-button" onClick={() => micState === "ready" ? void startSession() : void requestMicrophone()}><Mic size={18} aria-hidden="true" />{t(speakingModeAction(joined.activity.mode, "start"))}</button> : micState === "unverified" ? <button type="button" className="speaking-primary-button speaking-wide-button" onClick={() => void startSession()}>{t("Continue without input test")}</button> : null}
          </>}
      </section>
    </main>
  </div>;
}

function SpeakingSessionPage({ navigate, sessionId, showPreparation = false }: { navigate: Navigate; sessionId: string; showPreparation?: boolean }) {
  const { t } = useSiteTranslation();
  const token = tokenForSession(sessionId);
  const [data, setData] = useState<SessionResponse>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!token) { setLoading(false); setError("This student session is not available on this browser. Please join again with your teacher’s code."); return; }
    let cancelled = false;
    const controller = new AbortController();
    const load = async () => {
      try {
        const next = await speakingApi.session(sessionId, token, controller.signal) as SessionResponse;
        if (cancelled) return;
        if (["evaluating", "completed", "error"].includes(next.participant.status)) {
          navigate("/speak/result/" + next.participant.id);
          return;
        }
        setData(next);
        setError("");
      } catch (loadError) { if (!cancelled && !(loadError instanceof DOMException && loadError.name === "AbortError")) setError(getErrorMessage(loadError, "This speaking session is no longer available.")); }
      finally { if (!cancelled) setLoading(false); }
    };
    void load();
    return () => { cancelled = true; controller.abort(); };
  }, [navigate, sessionId, token]);
  if (loading) return <div className="speaking-empty-page"><LoaderCircle size={34} className="speaking-spin" aria-hidden="true" /><h1>{t("Opening your session")}</h1><p>{t("Getting the classroom conversation ready…")}</p></div>;
  if (!data) return <div className="speaking-empty-page"><CircleCheck size={38} aria-hidden="true" /><h1>{t("Session unavailable")}</h1><p>{t(error)}</p><button className="speaking-primary-button" type="button" onClick={() => navigate("/speak/join")}>{t("Join another activity")}</button></div>;
  if (data.session.reading) return <div className="speaking-page-shell">
    <SpeakingTopbar navigate={navigate} student reading />
    <Suspense fallback={null}><SpeakingReadAloud onJoin={() => navigate("/speak/join")} classroom={{
      session: data.session, token, submitted: data.turns.some((turn) => turn.speaker === "student"),
      onFinish: () => navigate("/speak/result/" + data.participant.id)
    }} /></Suspense>
  </div>;
  if (data.session.localTranscription && (showPreparation || data.participant.localSpeechReadiness !== "ready")) {
    return <SpeakingPreActivityPageV2 navigate={navigate} joined={{ ...data, token }} />;
  }
  return <SpeakingSessionExperienceV2 navigate={navigate} token={token} initialData={data} />;
}

type SpeakingOperationError = "microphone" | "turn" | "connection" | "evaluation";

type SpeakingStatusResponse = {
  participant: SpeakingParticipant;
  session: SpeakingSession;
  revision: number;
  evaluationStatus?: SpeakingEvaluationStatus;
  evaluationRetryable?: boolean;
  nextRetryAt?: string;
};

function SpeakingSessionExperienceV2({ navigate, token, initialData }: { navigate: Navigate; token: string; initialData: SessionResponse }) {
  const { locale, t } = useSiteTranslation();
  const waitingForPilotGreeting = initialData.session.localTranscription
    && ["active", "ready"].includes(initialData.session.status)
    && initialData.turns.some((turn) => turn.speaker === "ai")
    && !sessionStorage.getItem("speaking-greeting:" + initialData.session.id);
  const initialVoiceState: SpeakingVoiceState = initialData.participant.status === "evaluating"
    ? "evaluating"
    : initialData.participant.status === "completed"
      ? "completed"
      : initialData.participant.status === "error" ? "error"
        : waitingForPilotGreeting ? "ai_speaking" : "ready";
  const [data, setData] = useState(initialData);
  const [voiceState, setVoiceState] = useState<SpeakingVoiceState>(initialVoiceState);
  const [remaining, setRemaining] = useState(() => speakingRemainingSeconds(initialData.participant, initialData.session, initialData.activity.durationSeconds, speakingTimerReference(initialData.participant, initialData.session, Date.now())));
  const [error, setError] = useState("");
  const [errorOperation, setErrorOperation] = useState<SpeakingOperationError>();
  const [turnRetryAt, setTurnRetryAt] = useState(0);
  const errorOperationRef = useRef(errorOperation);
  errorOperationRef.current = errorOperation;
  const [micNotice, setMicNotice] = useState("");
  const [helpLoading, setHelpLoading] = useState(false);
  const [helpResponse, setHelpResponse] = useState<{ hint: string; english?: string; helpCount?: number }>();
  const [, setEvaluationStatus] = useState<SpeakingStatusResponse["evaluationStatus"]>(initialData.participant.status === "evaluating" ? "running" : undefined);
  const [authorizationFailed, setAuthorizationFailed] = useState(false);
  const authorizationFailedRef = useRef(false);
  const participantFinalizedRef = useRef(["evaluating", "completed", "error"].includes(initialData.participant.status));
  const navigatedToResultRef = useRef(false);
  const recorderRef = useRef<SpeakingAudioCapture | undefined>(undefined);
  const recordingStartRef = useRef(false);
  const recordingGenerationRef = useRef(0);
  const chunksRef = useRef<Blob[]>([]);
  const lastAudioRef = useRef<Blob | undefined>(undefined);
  const lastRequestIdRef = useRef<string | undefined>(undefined);
  const lastSpeechDetectedRef = useRef<boolean | undefined>(undefined);
  const lastAudioDurationRef = useRef<number | undefined>(undefined);
  const lastLocalTranscriptRef = useRef<{ text: string; uncertain: boolean } | undefined>(undefined);
  const localTurnAbortRef = useRef<AbortController | undefined>(undefined);
  const submittingTurnRef = useRef(false);
  const greetingSpokenRef = useRef(false);
  const finishRef = useRef<() => void>(() => undefined);
  const voiceStateRef = useRef(voiceState);
  const dataRef = useRef(data);
  const revisionRef = useRef(initialData.session.revision ?? 0);
  const pollNowRef = useRef<() => void>(() => undefined);
  dataRef.current = data;
  voiceStateRef.current = voiceState;
  const supportSettings = resolveSpeakingSupportSettings(data.activity.supportSettings);

  const cancelRecording = useCallback(() => {
    localTurnAbortRef.current?.abort();
    recordingGenerationRef.current += 1;
    const current = recorderRef.current;
    if (current) {
      cancelSpeakingAudioCapture(current);
      recorderRef.current = undefined;
    }
    recordingStartRef.current = false;
    chunksRef.current = [];
  }, []);

  const releaseRetryAudio = useCallback(() => {
    lastAudioRef.current = undefined;
    lastRequestIdRef.current = undefined;
    lastSpeechDetectedRef.current = undefined;
    lastAudioDurationRef.current = undefined;
    lastLocalTranscriptRef.current = undefined;
  }, []);

  const handleFatalAuthorization = useCallback((authorizationError: unknown) => {
    cancelRecording();
    releaseRetryAudio();
    browserTtsProvider.cancel();
    authorizationFailedRef.current = true;
    setAuthorizationFailed(true);
    setVoiceState("error");
    setErrorOperation("connection");
    setError(getErrorMessage(authorizationError, "This speaking session is no longer available."));
  }, [cancelRecording, releaseRetryAudio]);

  const requestHelp = useCallback(async () => {
    if (!supportSettings.allowHelp || authorizationFailedRef.current || participantFinalizedRef.current || dataRef.current.session.status !== "active" || voiceStateRef.current !== "ready") return;
    setHelpLoading(true);
    try {
      const response = await speakingApi.help(dataRef.current.session.id, token) as { hint: string; english?: string; helpCount?: number };
      setHelpResponse(response);
      setError("");
      setErrorOperation(undefined);
    } catch (helpError) {
      if (isFatalParticipantAuthorizationError(helpError)) handleFatalAuthorization(helpError);
      else setError(getErrorMessage(helpError, "A hint is not available right now. You can keep speaking or try again."));
    } finally {
      setHelpLoading(false);
    }
  }, [handleFatalAuthorization, supportSettings.allowHelp, token]);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let timerId: number | undefined;
    let stablePolls = 0;
    const controller = new AbortController();
    const schedule = (urgent = false) => {
      if (cancelled) return;
      if (timerId !== undefined) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => { void poll(false); }, nextSpeakingPollDelay({ stablePolls, urgent }));
    };
    const poll = async (urgent: boolean) => {
      if (cancelled || inFlight || authorizationFailedRef.current) return;
      inFlight = true;
      try {
        const next = await speakingApi.status(initialData.session.id, token, controller.signal) as SpeakingStatusResponse;
        if (cancelled) return;
        const nextRevision = next.revision ?? next.session.revision ?? 0;
        if (!shouldAcceptSpeakingRevision(revisionRef.current, nextRevision)) {
          schedule(false);
          return;
        }
        revisionRef.current = nextRevision;
        if (errorOperationRef.current === "connection") {
          setError("");
          setErrorOperation(undefined);
        }
        setEvaluationStatus(next.evaluationStatus);
        setData((current) => ({ ...current, participant: next.participant, session: next.session }));
        if (next.session.status === "active" && next.participant.status === "joined" && next.participant.readyAt) {
          await speakingApi.startParticipant(initialData.session.id, token);
          if (cancelled) return;
        }
        participantFinalizedRef.current = ["evaluating", "completed", "error"].includes(next.participant.status);
        if (["paused", "ended", "expired"].includes(next.session.status) || participantFinalizedRef.current) {
          if (next.session.status === "paused" && localTurnAbortRef.current && lastAudioRef.current) {
            setErrorOperation("turn");
            setError("Your recording is kept in this tab. You can retry the same recording.");
          }
          cancelRecording();
          browserTtsProvider.cancel();
          if (next.session.status !== "paused" || participantFinalizedRef.current) releaseRetryAudio();
        }
        if (participantFinalizedRef.current && !navigatedToResultRef.current) {
          navigatedToResultRef.current = true;
          navigate("/speak/result/" + next.participant.id);
          return;
        }
        if (next.participant.status === "evaluating") {
          setVoiceState("evaluating");
          setErrorOperation(undefined);
          setError("");
        } else if (next.participant.status === "error") {
          setVoiceState("error");
          setErrorOperation(next.evaluationStatus === "failed" && next.evaluationRetryable ? "evaluation" : undefined);
          setError(speakingFeedbackCopy("en").evaluationNeedsAttentionMessage);
        } else if (next.session.status === "paused") {
          setVoiceState("paused");
        } else if (["ended", "expired"].includes(next.session.status)) {
          setVoiceState((current) => current === "student_recording" || (next.session.localTranscription && current === "processing") ? "ready" : current);
        } else if (next.session.status === "active") {
          const resumedState = lastAudioRef.current ? "error" : "ready";
          setVoiceState((current) => current === "paused" ? resumedState : current);
        }
        stablePolls = Math.min(6, stablePolls + 1);
      } catch (loadError) {
        if (cancelled || (loadError instanceof DOMException && loadError.name === "AbortError")) return;
        if (isFatalParticipantAuthorizationError(loadError)) handleFatalAuthorization(loadError);
        else {
          if (!errorOperationRef.current || errorOperationRef.current === "connection") {
            setErrorOperation("connection");
            setError("Connection paused. Your saved conversation is safe; checking again soon.");
          }
        }
        stablePolls = 0;
      } finally {
        inFlight = false;
        if (!cancelled) schedule(urgent);
      }
    };
    pollNowRef.current = () => {
      stablePolls = 0;
      if (timerId !== undefined) window.clearTimeout(timerId);
      void poll(true);
    };
    schedule(true);
    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
      controller.abort();
      releaseRetryAudio();
      pollNowRef.current = () => undefined;
    };
  }, [cancelRecording, handleFatalAuthorization, initialData.activity.nativeLanguage, initialData.session.id, navigate, releaseRetryAudio, token]);

  useEffect(() => {
    if (!["evaluating", "completed", "error"].includes(data.participant.status)) return;
    participantFinalizedRef.current = true;
    cancelRecording();
    browserTtsProvider.cancel();
    releaseRetryAudio();
    setVoiceState(data.participant.status === "evaluating" ? "evaluating" : data.participant.status === "completed" ? "completed" : "error");
  }, [cancelRecording, data.participant.status, releaseRetryAudio]);

  useEffect(() => {
    const greeting = data.turns.find((turn) => turn.speaker === "ai");
    const key = "speaking-greeting:" + data.session.id;
    if (greeting && !["paused", "ended", "expired"].includes(data.session.status) && !sessionStorage.getItem(key) && !greetingSpokenRef.current) {
      greetingSpokenRef.current = true;
      voiceStateRef.current = "ai_speaking";
      setVoiceState("ai_speaking");
      void browserTtsProvider.speak(greeting.text, { lang: "en-US", rate: data.activity.level === "beginner" ? 0.82 : 0.92, voiceId: speakingVoiceIdForSession(data.session.id), localOnly: data.session.localTranscription }).finally(() => {
        sessionStorage.setItem(key, "spoken");
        if (voiceStateRef.current === "ai_speaking" && ["active", "ready"].includes(dataRef.current.session.status)) setVoiceState("ready");
      });
    }
  }, [data.activity.level, data.session.id, data.session.localTranscription, data.session.status, data.turns]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const now = Date.now();
      const current = dataRef.current;
      const referenceTime = speakingTimerReference(current.participant, current.session, now);
      const nextRemaining = speakingRemainingSeconds(current.participant, current.session, current.activity.durationSeconds, referenceTime);
      setRemaining(nextRemaining);
      setTurnRetryAt((retryAt) => retryAt <= now ? 0 : retryAt);
      if (nextRemaining <= 0 && current.participant.startedAt && current.session.status === "active" && voiceStateRef.current === "ready") finishRef.current();
    }, 1_000);
    return () => window.clearInterval(interval);
  }, []);

  const submitRecording = useCallback(async (audio: Blob, requestId: string, speechDetected?: boolean, audioDurationMs?: number) => {
    if (submittingTurnRef.current) return;
    submittingTurnRef.current = true;
    lastAudioRef.current = audio;
    lastRequestIdRef.current = requestId;
    lastSpeechDetectedRef.current = speechDetected;
    lastAudioDurationRef.current = audioDurationMs;
    setVoiceState("processing");
    setHelpResponse(undefined);
    setError("");
    setErrorOperation(undefined);
    setTurnRetryAt(0);
    const session = dataRef.current.session;
    const controller = session.localTranscription ? new AbortController() : undefined;
    localTurnAbortRef.current = controller;
    try {
      let response: { studentTurn: SpeakingTurn; aiTurn: SpeakingTurn; session: SpeakingSession };
      if (controller) {
        const signal = controller.signal;
        if (!lastLocalTranscriptRef.current) {
          await speakCheckRecognizer.prepare({ backend: "wasm", cachedOnly: true, signal });
          const transcript = await speakCheckRecognizer.transcribe(audio, SPEAKING_LIMITS.maxTurnSeconds + 2, { signal });
          if (transcript.status === "no-speech") {
            releaseRetryAudio();
            setMicNotice("No speech was detected. Try saying your answer again.");
            setVoiceState("ready");
            return;
          }
          lastLocalTranscriptRef.current = { text: transcript.text.slice(0, SPEAKING_LIMITS.turnText), uncertain: transcript.status === "uncertain" };
        }
        response = await speakingApi.localTurn(session.id, token, requestId, lastLocalTranscriptRef.current, signal) as typeof response;
      } else {
        const send = () => speakingApi.turn(session.id, token, { audio, requestId, speechDetected, audioDurationMs }) as Promise<typeof response>;
        try {
          response = await send();
        } catch (error) {
          // Only retry an explicit pre-upload rejection. Provider quotas and
          // uncertain network failures retain the manual retry path.
          if (!(error instanceof ApiError) || error.status !== 429 || error.code !== "SPEAKING_UPLOAD_BUSY") throw error;
          const delay = error.retryAfterSeconds ?? 2;
          if (!Number.isFinite(delay) || delay < 0 || delay > 5) throw error;
          const generation = recordingGenerationRef.current;
          await new Promise(resolve => window.setTimeout(resolve, delay * 1_000 + Math.random() * 1_000));
          if (lastRequestIdRef.current !== requestId || authorizationFailedRef.current || participantFinalizedRef.current) return;
          if (recordingGenerationRef.current !== generation || dataRef.current.session.status !== "active") {
            setErrorOperation("turn");
            setError("Your recording is kept in this tab. You can retry the same recording.");
            return;
          }
          response = await send();
        }
      }
      if (authorizationFailedRef.current || participantFinalizedRef.current) {
        releaseRetryAudio();
        return;
      }
      releaseRetryAudio();
      const acceptSession = shouldAcceptSpeakingRevision(revisionRef.current, response.session.revision ?? 0);
      setData((current) => ({ ...current, participant: { ...current.participant, status: "in_progress" }, session: acceptSession ? response.session : current.session, turns: mergeSpeakingTurns(current.turns, [response.studentTurn, response.aiTurn]) }));
      revisionRef.current = Math.max(revisionRef.current, response.session.revision ?? revisionRef.current);
      // The turn already includes fresh session state. Keep the jittered
      // background poll instead of starting a second request for every reply.
      const effectiveSession = acceptSession ? response.session : dataRef.current.session;
      if (["paused", "ended", "expired"].includes(effectiveSession.status)) {
        browserTtsProvider.cancel();
        cancelRecording();
        setVoiceState(effectiveSession.status === "paused" ? "paused" : "ready");
        return;
      }
      setVoiceState("ai_speaking");
      await browserTtsProvider.speak(response.aiTurn.text, { lang: "en-US", rate: dataRef.current.activity.level === "beginner" ? 0.82 : 0.92, voiceId: speakingVoiceIdForSession(dataRef.current.session.id), localOnly: session.localTranscription });
      if (authorizationFailedRef.current || participantFinalizedRef.current) return;
      if (["paused", "ended", "expired"].includes(dataRef.current.session.status)) {
        browserTtsProvider.cancel();
        cancelRecording();
        setVoiceState(dataRef.current.session.status === "paused" ? "paused" : "ready");
      } else setVoiceState("ready");
    } catch (turnError) {
      if (controller?.signal.aborted) return;
      if (isFatalParticipantAuthorizationError(turnError)) {
        handleFatalAuthorization(turnError);
      } else if (turnError instanceof ApiError && turnError.status === 422) {
        releaseRetryAudio();
        setMicNotice(turnError.message);
        setVoiceState("ready");
      } else if (turnError instanceof ApiError && turnError.status === 409 && /paused/i.test(turnError.message)) {
        setVoiceState("paused");
        setErrorOperation("turn");
        setError("Your recording is kept in this tab. You can retry the same recording.");
      } else if (turnError instanceof ApiError && (turnError.status === 429 || turnError.code === "SPEAKING_TRANSCRIPTION_BUSY")) {
        const hint = turnError.retryAfterSeconds;
        const seconds = typeof hint === "number" && Number.isFinite(hint) && hint > 0 ? hint : 2;
        // Spread out retries from students who receive the same wait time.
        const jitterMs = Math.floor(Math.random() * 1_000);
        const retryAt = Date.now() + seconds * 1_000 + jitterMs;
        setTurnRetryAt(Math.min(8_640_000_000_000_000, retryAt));
        setErrorOperation("turn");
        setError("Speaking is busy. Your recording is kept in this tab.");
        setVoiceState("error");
      } else {
        setErrorOperation("turn");
        setError(turnError instanceof LocalSpeechError ? localSpeechMessage(turnError) : getErrorMessage(turnError, "This turn could not be completed. You can retry the same recording."));
        setVoiceState("error");
      }
    } finally {
      if (localTurnAbortRef.current === controller) localTurnAbortRef.current = undefined;
      submittingTurnRef.current = false;
    }
  }, [cancelRecording, handleFatalAuthorization, releaseRetryAudio, token]);

  const stopRecording = useCallback(() => {
    const current = recorderRef.current;
    if (current?.recorder.state === "recording") {
      setVoiceState("processing");
      stopSpeakingAudioCapture(current);
    }
  }, []);

  const startRecording = useCallback(async () => {
    if (authorizationFailed || !["ready"].includes(voiceStateRef.current) || dataRef.current.session.status !== "active" || recordingStartRef.current || recorderRef.current) return;
    recordingStartRef.current = true;
    const generation = ++recordingGenerationRef.current;
    setMicNotice("");
    setError("");
    setErrorOperation(undefined);
    releaseRetryAudio();
    browserTtsProvider.cancel();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      recordingStartRef.current = false;
      setErrorOperation("microphone");
      setError("This browser cannot record audio. Try a current Chrome, Edge, or Safari browser.");
      setVoiceState("ready");
      return;
    }
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (generation !== recordingGenerationRef.current || dataRef.current.session.status !== "active") {
        stream.getTracks().forEach((track) => track.stop());
        recordingStartRef.current = false;
        return;
      }
      const { recorder, mimeType } = createSpeakingAudioRecorder(stream, !dataRef.current.session.localTranscription);
      const activityMonitor = createSpeakingAudioActivityMonitor(stream);
      const requestId = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : String(Date.now()) + "-" + String(Math.random()).slice(2);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size > 0) chunksRef.current.push(event.data); };
      const capture: SpeakingAudioCapture = { recorder, stream, timeoutId: 0, requestId, activityMonitor, startedAtMs: Date.now(), submitOnStop: true };
      recorder.onstop = () => {
        const shouldSubmit = capture.submitOnStop;
        const speechDetected = activityMonitor.getSpeechDetected();
        const durationMs = Math.max(0, Date.now() - capture.startedAtMs);
        const blob = new Blob(chunksRef.current, { type: mimeType || recorder.mimeType || "audio/webm" });
        recordingStartRef.current = false;
        disposeSpeakingAudioCapture(capture);
        if (recorderRef.current === capture) recorderRef.current = undefined;
        chunksRef.current = [];
        if (shouldSubmit) void submitRecording(blob, requestId, speechDetected, durationMs);
      };
      capture.timeoutId = window.setTimeout(() => { setMicNotice("The " + SPEAKING_LIMITS.maxTurnSeconds + "-second speaking limit was reached."); stopRecording(); }, SPEAKING_LIMITS.maxTurnSeconds * 1_000);
      recorderRef.current = capture;
      recorder.start();
      setVoiceState("student_recording");
    } catch (recordError) {
      recordingStartRef.current = false;
      if (recorderRef.current) cancelRecording();
      else stream?.getTracks().forEach((track) => track.stop());
      setErrorOperation("microphone");
      setError(recordError instanceof DOMException && recordError.name === "NotAllowedError" ? "Microphone permission was denied. Allow microphone access, then retry." : "The microphone could not start. Check the device and retry.");
      setVoiceState("ready");
    }
  }, [authorizationFailed, cancelRecording, releaseRetryAudio, stopRecording, submitRecording]);

  const onMic = useCallback(() => {
    if (voiceStateRef.current === "ai_speaking") { browserTtsProvider.cancel(); setVoiceState("ready"); }
    else if (voiceStateRef.current === "student_recording") stopRecording();
    else if (voiceStateRef.current === "ready") void startRecording();
  }, [startRecording, stopRecording]);

  const finish = useCallback(async () => {
    if (authorizationFailed || ["finishing", "evaluating", "completed", "ai_speaking", "student_recording", "processing"].includes(voiceStateRef.current)) return;
    cancelRecording();
    browserTtsProvider.cancel();
    releaseRetryAudio();
    setVoiceState("finishing");
    setError("");
    setErrorOperation(undefined);
    try {
      const response = await speakingApi.finish(dataRef.current.session.id, token) as { result?: ResultResponse["result"]; evaluationStatus?: SpeakingStatusResponse["evaluationStatus"] };
      if (response.evaluationStatus) setEvaluationStatus(response.evaluationStatus);
      navigate("/speak/result/" + dataRef.current.participant.id);
    } catch (finishError) {
      if (isFatalParticipantAuthorizationError(finishError)) handleFatalAuthorization(finishError);
      else {
        setErrorOperation("evaluation");
        setError(getErrorMessage(finishError, speakingFeedbackCopy("en").evaluationPendingMessage));
        setVoiceState("error");
      }
    }
  }, [authorizationFailed, cancelRecording, handleFatalAuthorization, navigate, releaseRetryAudio, token]);
  finishRef.current = () => { void finish(); };

  const retryTurn = () => {
    if (authorizationFailedRef.current || participantFinalizedRef.current || voiceStateRef.current !== "error" || dataRef.current.session.status !== "active" || Date.now() < turnRetryAt) return;
    if (lastAudioRef.current && lastRequestIdRef.current) void submitRecording(lastAudioRef.current, lastRequestIdRef.current, lastSpeechDetectedRef.current, lastAudioDurationRef.current);
  };
  const retryOperation = () => {
    if (errorOperation === "microphone") { setError(""); void startRecording(); }
    else if (errorOperation === "turn") retryTurn();
    else if (errorOperation === "evaluation") { setError(""); void finish(); }
    else { setError(""); pollNowRef.current(); }
  };
  const replay = useCallback((text?: string) => {
    if (voiceStateRef.current !== "ready" || authorizationFailedRef.current || participantFinalizedRef.current || dataRef.current.session.status !== "active") return;
    const aiTurn = text ?? [...dataRef.current.turns].reverse().find((turn) => turn.speaker === "ai")?.text;
    if (aiTurn) {
      voiceStateRef.current = "ai_speaking";
      setVoiceState("ai_speaking");
      void browserTtsProvider.speak(aiTurn, { lang: "en-US", rate: dataRef.current.activity.level === "beginner" ? 0.82 : 0.92, voiceId: speakingVoiceIdForSession(dataRef.current.session.id), localOnly: dataRef.current.session.localTranscription }).finally(() => {
        if (!authorizationFailedRef.current && !participantFinalizedRef.current && dataRef.current.session.status === "active") setVoiceState("ready");
      });
    }
  }, []);
  useEffect(() => () => { cancelRecording(); browserTtsProvider.cancel(); releaseRetryAudio(); }, [cancelRecording, releaseRetryAudio]);

  const waiting = data.session.status === "ready";
  const paused = data.session.status === "paused" || voiceState === "paused";
  const ended = data.session.status === "ended" || data.session.status === "expired";
  const controlsDisabled = authorizationFailed || waiting || paused || ended || !["ready", "student_recording", "ai_speaking"].includes(voiceState);
  const uiState = speakingUiState(voiceState);
  const operationMessage = errorOperation === "microphone" ? "Retry microphone" : errorOperation === "turn" ? "Retry this turn" : errorOperation === "evaluation" ? "Check evaluation" : "Refresh status";
  const retryingTurn = errorOperation === "turn";
  const turnRetryDisabled = retryingTurn && (turnRetryAt > 0 || paused || waiting);
  const turnRetryTime = retryingTurn && turnRetryAt > 0
    ? new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "medium" }).format(turnRetryAt)
    : undefined;
  const showError = error && !(retryingTurn && ended);
  return (
    <div className="speaking-session-page">
      <main className="speaking-session-main">
        {waiting && <div className="speaking-session-note speaking-session-waiting-note" role="status">
          <Clock3 size={16} aria-hidden="true" />
          <span>{t("You’re ready! Waiting for your teacher to start the")}{" "}{data.activity.mode === "practice" ? t("practice") : t("task")}.</span>
        </div>}
        {paused && <div className="speaking-session-alert" role="alert">
          <HelpCircle size={18} aria-hidden="true" />
          <span>{t("Your teacher paused the activity.")}</span>
        </div>}
        {ended && <div className="speaking-session-alert" role="alert">
          <HelpCircle size={18} aria-hidden="true" />
          <span>{t("This speaking task has ended. Your saved conversation can still be reviewed.")}</span>
        </div>}
        {showError && <div className="speaking-session-alert" role="alert">
          <HelpCircle size={18} aria-hidden="true" />
          <span>{t(error)}{turnRetryTime && <> {t("Try again after {time}.", { time: turnRetryTime })}</>}</span>
          {!authorizationFailed && <button type="button" disabled={turnRetryDisabled} onClick={retryOperation}>
            {t(operationMessage)}
          </button>}
          {retryingTurn && data.session.localTranscription && !authorizationFailed && <button type="button" onClick={() => navigate("/speak/prepare/" + data.session.id)}>{t("Open device preparation")}</button>}
        </div>}
        {micNotice && <div className="speaking-session-note" role="status">
          <Mic size={16} aria-hidden="true" />
          <span>{t(micNotice)}</span>
        </div>}
        {voiceState === "evaluating" && <div className="speaking-session-note" role="status">
          <LoaderCircle size={16} className="speaking-spin" aria-hidden="true" />
          <span>{t("Your speaking task is finished. Your feedback is being prepared.")}</span>
        </div>}
        <SpeakingStudentScreenV2
          avatarPaused={waiting || paused || ended || authorizationFailed || voiceState === "error" || voiceState === "completed"}
          suspendAvatarRendering={data.session.localTranscription && voiceState === "processing"}
          statusText={waiting ? "Waiting for your teacher" : paused ? "Paused" : ended ? "Task ended" : voiceState === "finishing" || voiceState === "evaluating" ? "Finishing" : showError ? "Check the message above" : undefined}
          activity={data.activity}
          state={uiState}
          remainingSeconds={remaining}
          turns={data.turns}
          onMic={onMic}
          onReplay={supportSettings.allowReplay ? replay : undefined}
          onHelp={supportSettings.allowHelp ? requestHelp : undefined}
          helpLoading={helpLoading}
          helpResponse={helpResponse}
          onBrandClick={() => navigate("/speak")}
          onFinish={() => void finish()}
          disabled={controlsDisabled}
          supportDisabled={authorizationFailed || waiting || paused || ended}
          finishDisabled={authorizationFailed || waiting || ["finishing", "evaluating", "completed", "ai_speaking", "student_recording", "processing"].includes(voiceState)}
        />
      </main>
    </div>
  );
}


function MissingSpeakingSession({ navigate, message = "This practice session may have ended or expired." }: { navigate: Navigate; message?: string }) {
  const { t } = useSiteTranslation(); return <div className="speaking-empty-page"><CircleCheck size={38} aria-hidden="true" /><h1>{t("Session not found")}</h1><p>{t(message)}</p><button className="speaking-primary-button" type="button" onClick={() => navigate("/speak/join")}>{t("Join another activity")}</button></div>; }

function SpeakingResultPageV2({ navigate, participantId }: { navigate: Navigate; participantId: string }) {
  const { t, language } = useSiteTranslation();
  const [result, setResult] = useState<ResultResponse["result"]>();
  const [evaluationStatus, setEvaluationStatus] = useState<ResultResponse["evaluationStatus"]>();
  const [evaluationRetryable, setEvaluationRetryable] = useState(false);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [resultUnavailable, setResultUnavailable] = useState(false);
  const [refreshingReading, setRefreshingReading] = useState(false);
  const resultRef = useRef<ResultResponse["result"] | undefined>(undefined);
  const pollNowRef = useRef<(readingRefresh?: boolean) => void>(() => undefined);
  resultRef.current = result;
  const retryEvaluation = async () => {
    if (!result || retrying || !evaluationRetryable) return;
    const token = sessionStorage.getItem("speaking-participant-token:" + participantId) ?? undefined;
    if (!token) return;
    setRetrying(true);
    setError("");
    try {
      const response = await speakingApi.finish(result.session.id, token) as { result?: ResultResponse["result"]; evaluationStatus?: ResultResponse["evaluationStatus"]; evaluationRetryable?: boolean };
      if (response.result) {
        resultRef.current = response.result;
        setResult(response.result);
      }
      setEvaluationStatus(response.evaluationStatus ?? "queued");
      setEvaluationRetryable(response.evaluationRetryable === true);
      pollNowRef.current();
    } catch (retryError) {
      setError(getErrorMessage(retryError, "Evaluation could not be restarted. Please try again."));
    } finally {
      setRetrying(false);
    }
  };
  useEffect(() => {
    const token = sessionStorage.getItem("speaking-participant-token:" + participantId) ?? undefined;
    resultRef.current = undefined;
    setResult(undefined);
    setEvaluationStatus(undefined);
    setEvaluationRetryable(false);
    setResultUnavailable(false);
    setError("");
    let cancelled = false;
    let inFlight = false;
    let timerId: number | undefined;
    let stablePolls = 0;
    const controller = new AbortController();
    const schedule = () => {
      if (cancelled || resultRef.current?.evaluation) return;
      if (timerId !== undefined) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => { void poll(); }, nextSpeakingPollDelay({ stablePolls }));
    };
    const poll = async (readingRefresh = false) => {
      if (cancelled || inFlight) return;
      inFlight = true;
      if (readingRefresh) setRefreshingReading(true);
      try {
        const payload = await speakingApi.result(participantId, token, controller.signal) as ResultResponse;
        if (cancelled) return;
        resultRef.current = payload.result;
        setResult(payload.result);
        setEvaluationStatus(payload.evaluationStatus);
        setEvaluationRetryable(payload.evaluationRetryable === true);
        setError("");
        stablePolls = Math.min(6, stablePolls + 1);
        if (!payload.result.evaluation && (payload.evaluationStatus !== "failed" && payload.result.participant.status !== "error" || payload.evaluationManualRetryAt)) schedule();
      } catch (loadError) {
        if (!cancelled && !(loadError instanceof DOMException && loadError.name === "AbortError")) {
          const terminal = isFatalParticipantAuthorizationError(loadError) || (loadError instanceof ApiError && loadError.status === 404);
          setResultUnavailable(terminal);
          setError(terminal ? getErrorMessage(loadError, "This result is not available.") : "Connection interrupted. We’re checking for your result again.");
          stablePolls = 0;
          if (!terminal) schedule();
        }
      } finally {
        inFlight = false;
        if (readingRefresh && !cancelled) setRefreshingReading(false);
      }
    };
    pollNowRef.current = (readingRefresh) => {
      stablePolls = 0;
      if (timerId !== undefined) window.clearTimeout(timerId);
      void poll(readingRefresh);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
      controller.abort();
      pollNowRef.current = () => undefined;
    };
  }, [participantId]);
  if (!result && !error) return <div className="speaking-empty-page"><LoaderCircle size={34} className="speaking-spin" aria-hidden="true" /><h1>{t("Preparing your result")}</h1><p>{t("Your real conversation is being evaluated…")}</p></div>;
  if (!result && resultUnavailable) return <MissingSpeakingSession navigate={navigate} message={t(error)} />;
  if (!result) return <div className="speaking-empty-page" role="status"><LoaderCircle size={34} className="speaking-spin" aria-hidden="true" /><h1>{t("Reconnecting to your result")}</h1><p>{t(error)}</p><button type="button" className="speaking-outline-button" onClick={() => pollNowRef.current()}>{t("Refresh status")}</button></div>;
  if (result.session.reading) return <div className="speaking-page-shell speaking-result-page">
    <SpeakingTopbar navigate={navigate} student reading /><main className="speaking-reading-page">
      {result.evaluation
        ? <SpeakingReadingResults result={result} onRefresh={() => pollNowRef.current(true)} refreshing={refreshingReading} refreshError={error ? t(error) : undefined} />
        : <section className="speaking-reading-flow speaking-reading-panel">
          <h1>{language === "ja" ? "音読チェック" : "Read Aloud"}</h1>
          <p role="status">{evaluationStatus === "failed" || result.participant.status === "error"
            ? (language === "ja" ? "録音の文字起こしは保存済みです。結果を表示できない場合は先生に確認してください。" : "Your transcript is saved. Ask your teacher if the result is still unavailable.")
            : (language === "ja" ? "音読の結果を準備しています。" : "Preparing your reading result…")}</p>
          {error && <p role="alert" className="speaking-error">{t(error)}</p>}
          <div className="speaking-reading-actions">{evaluationRetryable
            ? <button type="button" className="speaking-outline-button" disabled={retrying} onClick={() => void retryEvaluation()}>{t(retrying ? "Retrying feedback…" : "Retry feedback")}</button>
            : <button type="button" className="speaking-outline-button" disabled={refreshingReading} onClick={() => pollNowRef.current(true)}>{t("Refresh status")}</button>}</div>
        </section>}
    </main>
  </div>;
  const hasSpeech = hasStudentSpeech(result.turns);
  const copy = speakingFeedbackCopy(language);
  const insufficientEvidence = Boolean(result.evaluation && (result.evaluation.assessmentStatus === "insufficient_evidence" || !hasSpeech));
  const usesDoctorGrades = hasHwgDoctorRubric(result.activity.rubric);
  const grade = hwgDoctorGrade(result.activity.rubric, result.evaluation?.scores);
  const points = usesDoctorGrades ? grade?.points : scoreFor(result.evaluation);
  const evaluationPending = !result.evaluation && (result.participant.status === "evaluating" || evaluationStatus === "queued" || evaluationStatus === "running" || evaluationStatus === "retrying");
  const partlyCompleted = Boolean(result.evaluation?.goalCompletion && result.evaluation.goalCompletion.requirements.some((requirement) => requirement.status === "completed" || requirement.status === "partially_completed"));
  const resultHeadline = !result.evaluation
    ? copy.evaluationNeedsAttentionHeadline
    : insufficientEvidence
      ? copy.insufficientEvidenceHeadline
      : result.activity.mode === "practice"
        ? copy.practiceCompleteHeadline
        : result.evaluation.goalCompletion?.completed === true
          ? copy.assessmentCompletedHeadline
          : partlyCompleted
            ? copy.assessmentProgressHeadline
            : copy.assessmentFinishedHeadline;
  const resultMessage = !result.evaluation
    ? copy.evaluationNeedsAttentionMessage
    : insufficientEvidence
      ? result.evaluation.notScoredReason ?? copy.notScoredDetail
      : result.activity.mode === "practice"
        ? copy.practiceCompleteMessage
        : result.evaluation.goalCompletion?.completed === true
          ? copy.assessmentCompletedMessage
          : partlyCompleted
            ? copy.assessmentProgressMessage
            : copy.assessmentFinishedMessage;
  const resultKicker = insufficientEvidence
    ? copy.notScored
    : result.activity.mode === "practice"
      ? copy.practiceCompleteHeadline
      : result.evaluation?.goalCompletion?.completed === true
        ? "Task completed"
        : "Assessment result";
  return <div className="speaking-page-shell speaking-result-page"><SpeakingTopbar navigate={navigate} student /><StudentJourney step={3} /><main className="speaking-result-layout">{evaluationPending ? <section className="speaking-empty-card speaking-evaluation-status-card"><LoaderCircle size={34} className="speaking-spin" aria-hidden="true" /><span className="speaking-card-kicker">{evaluationStatus === "retrying" ? t("Feedback retrying") : t("Feedback in progress")}</span><h1>{copy.evaluationPendingHeadline}</h1><p>{evaluationStatus === "retrying" ? copy.evaluationRetryingMessage : copy.evaluationPendingMessage}</p><button type="button" className="speaking-outline-button" onClick={() => pollNowRef.current()}>{t("Refresh status")}</button></section> : <><section className="speaking-result-hero"><span className="speaking-eyebrow"><Trophy size={15} aria-hidden="true" />{t(resultKicker)}</span><span className={`speaking-mode-badge speaking-mode-${result.activity.mode}`}>{t(speakingModeLabel(result.activity.mode))}</span><h1>{t(resultHeadline)}</h1><p>{t(resultMessage)}</p>{result.evaluation && !insufficientEvidence ? <div className="speaking-result-score speaking-result-score-secondary"><strong>{points ?? "—"}</strong>{points !== undefined && <span>{grade ? `/20 · ${grade.grade}` : t("points")}</span>}<small>{points === undefined ? t("Total not scored") : t("Task evidence")}</small></div> : <div className="speaking-result-score speaking-result-score-secondary"><strong>—</strong><small>{insufficientEvidence ? copy.notScoredDetail : copy.evaluationNeedsAttentionHeadline}</small></div>}<div className="speaking-result-actions"><button className="speaking-primary-button" type="button" onClick={() => navigate("/speak/join")}><RotateCcw size={17} aria-hidden="true" />{t("Join another teacher’s task")}</button><button className="speaking-text-button" type="button" onClick={() => navigate("/speak")}><ArrowLeft size={16} aria-hidden="true" />{t("Speaking Tasks home")}</button></div></section>{result.evaluation ? <ResultPanel activity={result.activity} turns={result.turns} evaluation={result.evaluation} teacherView={false} /> : <div className="speaking-empty-card"><h2>{evaluationRetryable ? t("Feedback needs another try") : copy.evaluationNeedsAttentionHeadline}</h2><p>{evaluationRetryable ? t("Your conversation is saved. You won’t need to speak again; we’ll retry preparing your feedback.") : copy.evaluationNeedsAttentionMessage}</p>{evaluationRetryable && <button type="button" className="speaking-primary-button" onClick={() => void retryEvaluation()} disabled={retrying}>{retrying ? t("Retrying feedback…") : t("Retry feedback")}</button>}{error && <p className="speaking-error" role="alert">{t(error)}</p>}</div>}</>}</main></div>;
}
