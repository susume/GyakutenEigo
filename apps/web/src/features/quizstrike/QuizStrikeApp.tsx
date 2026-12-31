import { useSiteTranslation } from "../../ui/siteTranslation";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import {
  DoorOpen,
  GraduationCap,
  LogOut,
  Mic,
  Play,
  RefreshCw,
  Shield,
  Target,
  Users,
  Zap
} from "lucide-react";
import {
  ARENA_PLAYER_EYE_HEIGHT,
  ARENA_SCALE,
  ATHLETICS_ARENA_MAP_ID,
  ATHLETICS_CHECKPOINT_COUNT,
  ATHLETICS_CRITICAL_ENERGY,
  ATHLETICS_MAX_ENERGY,
  ATHLETICS_PLAYER_EYE_HEIGHT,
  getAthleticsPointAtProgress,
  getAthleticsRouteTangent,
  DESERT_CITADEL_MAIN_LEVEL_Y,
  DESERT_CITADEL_ROOFTOP_LEVEL_Y,
  IRON_JUNCTION_LOADING_LEVEL_Y,
  IRON_JUNCTION_OVERPASS_LEVEL_Y,
  LUNAR_RELAY_BRIDGE_LEVEL_Y,
  LUNAR_RELAY_STAIR_FLIGHTS,
  getArenaGroundHeight,
  TEMPLE_RUNOFF_MAIN_LEVEL_Y,
  TEMPLE_RUNOFF_UPPER_LEVEL_Y,
  type ArenaMapId,
  type TeacherUser
} from "@quizstrike/shared";
import { authApi } from "../../api/client";
import { buildTeacherSpeakingPath, getTournamentInvitationCodeFromSearch, isSpeakingTeacherRoute, isTeacherSpeakingRoute, modeForRoute, normalizeRoutePath, type AppMode } from "../../navigation";
import { appRoute, getPublicPage, publicPagePath } from "../../seo/publicPages";
import GyakutenEigoBrand from "../../ui/GyakutenEigoBrand";
import ProductHubHeader from "../../ui/ProductHubHeader";
import ProductHubHomepage from "../../ui/ProductHubHomepage";
import { useHydrated } from "../../ui/useHydrated";
import QuizStrikeLogo from "../../ui/QuizStrikeLogo";
import {
  CHARACTER_STRESS_COUNTS,
  createCharacterDebugSession,
  summarizeCharacterDebugSession,
  type CharacterStressCount
} from "../../game/characters/CharacterDebugScenarios";
import type { ArenaQuality } from "../../game/gamePreferences";
import type { AthleticsHudState } from "../../game/hudOverlay";
import ArenaLoading from "./shared/ArenaLoading";

const ArenaPreview = lazy(() => import("../../game/ArenaPreview"));
const CharacterArtLab = lazy(() => import("../../ui/CharacterArtLab"));
const CompetitionHub = lazy(() => import("./competition/CompetitionHub"));
const OrganizerWorkspace = lazy(() => import("./competition/CompetitionHub").then((module) => ({ default: module.OrganizerWorkspace })));
const TournamentRegistrationPage = lazy(() => import("./tournament/TournamentRegistrationPage"));
const TournamentStudyPage = lazy(() => import("./tournament/TournamentStudyPage"));
const TeacherWorkspace = lazy(() => import("./teacher/TeacherWorkspace"));
const StudentExperience = lazy(() => import("./student/StudentExperience"));

type ApiWakeState = "waking" | "ready" | "slow";
const TOURNAMENT_TEACHER_RETURN_KEY = "quizstrike_tournament_teacher_return";
const SPEAKING_TEACHER_RETURN_KEY = "quizstrike_speaking_teacher_return";
const DEV_TEACHER_PREVIEW: TeacherUser = { id: "teacher-preview", name: "Peter Hoang", email: "preview@gyakuteneigo.local", role: "teacher" };

export default function App({ initialPath }: { initialPath?: string }) {
  const { language, t } = useSiteTranslation();
  const [routePath, setRoutePath] = useState(() => initialPath ?? appRoute(window.location.pathname));
  const isJoinRoute = routePath === "/join";
  const isGameRoute = routePath === "/game";
  const isSpeakingTeacherRoutePath = isSpeakingTeacherRoute(routePath);
  const isTeacherDashboardPreview = import.meta.env.DEV && isTeacherSpeakingRoute(routePath) && new URLSearchParams(window.location.search).get("teacherPreview") === "1";
  const isQuizStrikeRoute = routePath === "/quiz-strike" || routePath.startsWith("/quiz-strike/") || isSpeakingTeacherRoutePath;
  const isCharacterLabRoute = routePath === "/character-lab";
  const isTournamentStudyRoute = routePath.startsWith("/tournament-study/");
  const isTournamentRegistrationRoute = /^\/quiz-strike\/tournaments\/[^/]+\/register$/.test(routePath);
  const tournamentRegistrationId = isTournamentRegistrationRoute ? routePath.split("/")[3] ?? "" : "";
  const isCharacterLabAvailable = import.meta.env.DEV;
  const [mode, setMode] = useState<AppMode>(() => modeForRoute(routePath));
  const [teacher, setTeacher] = useState<TeacherUser | null>(null);
  const [restoringTeacher, setRestoringTeacher] = useState(() => !import.meta.env.SSR && Boolean(localStorage.getItem("quizstrike_token")));
  const [teacherAuthMode, setTeacherAuthMode] = useState<"login" | "signup">(() => !import.meta.env.SSR && new URLSearchParams(window.location.search).get("auth") === "signup" ? "signup" : "login");
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [apiWakeState, setApiWakeState] = useState<ApiWakeState>("waking");

  const navigateTo = useCallback((nextPath: string, nextMode?: AppMode) => {
    const target = new URL(nextPath, window.location.origin);
    const page = getPublicPage(target.pathname);
    const targetPath = page ? publicPagePath(page.route, language) : normalizeRoutePath(target.pathname);
    const nextRoute = appRoute(targetPath);
    const targetUrl = `${targetPath}${target.search}${target.hash}`;
    if (window.location.pathname !== targetPath || window.location.search !== target.search || window.location.hash !== target.hash) {
      window.history.pushState(null, "", targetUrl);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
    setRoutePath(nextRoute);
    setMode(nextMode ?? modeForRoute(nextRoute));
    setIsMobileNavOpen(false);
  }, [language]);

  useEffect(() => {
    const syncRouteFromHistory = () => {
      const nextRoutePath = appRoute(window.location.pathname);
      setRoutePath(nextRoutePath);
      setMode(modeForRoute(nextRoutePath));
      setIsMobileNavOpen(false);
    };
    window.addEventListener("popstate", syncRouteFromHistory);
    return () => window.removeEventListener("popstate", syncRouteFromHistory);
  }, []);

  useEffect(() => {
    document.body.classList.toggle("gameplay-body-lock", isGameRoute);
    return () => document.body.classList.remove("gameplay-body-lock");
  }, [isGameRoute]);

  useEffect(() => {
    let cancelled = false;
    void authApi
      .warmUp()
      .then(() => {
        if (!cancelled) setApiWakeState("ready");
      })
      .catch(() => {
        if (!cancelled) setApiWakeState("slow");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (isJoinRoute || isGameRoute || isCharacterLabRoute || isTournamentStudyRoute || !isQuizStrikeRoute) return;
    if (isSpeakingTeacherRoutePath) {
      const canonicalPath = buildTeacherSpeakingPath(window.location.pathname);
      window.history.replaceState(null, "", `${canonicalPath}${window.location.search}${window.location.hash}`);
      setRoutePath(canonicalPath);
      return;
    }
    if (!localStorage.getItem("quizstrike_token")) { setRestoringTeacher(false); return; }
    let cancelled = false;
    setRestoringTeacher(true);
    authApi
      .me()
      .then((payload) => {
        if (cancelled) return;
        const data = payload as { user: TeacherUser };
        setTeacher(data.user);
      })
      .catch(() => { if (!cancelled) localStorage.removeItem("quizstrike_token"); })
      .finally(() => { if (!cancelled) setRestoringTeacher(false); });
    return () => { cancelled = true; };
  }, [isJoinRoute, isGameRoute, isQuizStrikeRoute, isCharacterLabRoute, isTournamentStudyRoute, isSpeakingTeacherRoutePath]);

  const logout = () => {
    localStorage.removeItem("quizstrike_token");
    setTeacher(null);
    navigateTo("/", "home");
  };

  const openSpeakingPractice = () => navigateTo("/speak");

  return (
    <main id="main-content" className="app-shell" tabIndex={-1}>
      <a className={`skip-link skip-link-${mode}`} href={mode === "home" ? "#product-hub-title" : "#main-content"}>{t("Skip to main content")}</a>
      {mode === "home" || (!teacher && (mode === "quizStrike" || mode === "teacher")) ? (
        <ProductHubHeader
          active={mode === "quizStrike" ? "quiz" : mode === "teacher" ? "teacher" : undefined}
          onLogin={() => { setTeacherAuthMode("login"); navigateTo("/quiz-strike/teacher/home", "teacher"); }}
          onGetStarted={() => { setTeacherAuthMode("signup"); navigateTo("/quiz-strike/teacher/home", "teacher"); }}
        />
      ) : (
        <header className={`topbar topbar-${mode}${teacher ? " teacher-authenticated" : ""}`}>
          <button className="brand-button" type="button" aria-label={mode === "teacher" ? t("GyakutenEigo home") : t("QuizStrike home")} onClick={() => navigateTo("/", "home")}>
            {mode === "teacher" ? <GyakutenEigoBrand className="public-wordmark" /> : <QuizStrikeLogo />}
          </button>
          <nav className="primary-nav" aria-label={t("Primary")} onKeyDown={(event) => {
            if (event.key === "Escape" && isMobileNavOpen) {
              setIsMobileNavOpen(false);
              event.currentTarget.querySelector<HTMLButtonElement>(".nav-menu-toggle")?.focus();
            }
          }} onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setIsMobileNavOpen(false);
          }}>
            <button
              className="nav-menu-toggle"
              type="button"
              aria-expanded={isMobileNavOpen}
              aria-controls="primary-actions"
              onClick={() => setIsMobileNavOpen((open) => !open)}
            >{t("Menu")}</button>
            <div id="primary-actions" className="top-actions" data-open={isMobileNavOpen ? "true" : "false"}>
              {mode === "quizStrike" && !teacher ? (
                <>
                  <button onClick={() => { setTeacherAuthMode("signup"); navigateTo("/quiz-strike/teacher/home", "teacher"); }}>{t("Create a teacher account")}</button>
                  <a href="/arcade/">Arcade</a>
                  <button onClick={() => navigateTo("/join", "student")}>{t("Join with code")}</button>
                  <button onClick={openSpeakingPractice}>
                    <Mic size={18} aria-hidden="true" />{t("Speaking Practice")}</button>
                  <button className="nav-login" onClick={() => { setTeacherAuthMode("login"); navigateTo("/quiz-strike/teacher/home", "teacher"); }}>{t("Teacher login")}</button>
                </>
              ) : <>
                <button className={mode === "quizStrike" ? "active" : ""} onClick={() => navigateTo("/quiz-strike", "quizStrike")}>
                  <Play size={18} aria-hidden="true" />
                  QuizStrike
                </button>
                <a href="/arcade/">Arcade</a>
                <button className={mode === "student" ? "active" : ""} onClick={() => navigateTo("/join", "student")}>
                  <DoorOpen size={18} aria-hidden="true" />{t("Join with code")}</button>
                <button onClick={openSpeakingPractice}>
                  <Mic size={18} aria-hidden="true" />{t("Speaking Practice")}</button>
                {teacher ? (
                  <>
                    <button className={mode === "teacher" ? "active" : ""} onClick={() => navigateTo("/quiz-strike/teacher/home", "teacher")}>
                      <GraduationCap size={18} aria-hidden="true" />{t("Teacher workspace")}</button>
                    <button onClick={logout}>
                      <LogOut size={18} aria-hidden="true" />{t("Sign out")}</button>
                  </>
                ) : (
                  <button className={mode === "teacher" ? "active" : ""} onClick={() => { setTeacherAuthMode("login"); navigateTo("/quiz-strike/teacher/home", "teacher"); }}>
                    <GraduationCap size={18} aria-hidden="true" />{t("Teacher login")}</button>
                )}
              </>}
            </div>
          </nav>
        </header>
      )}

      {mode === "home" && <ProductHubHomepage onNavigate={navigateTo} />}
      {mode === "quizStrike" && routePath === "/quiz-strike/organizer" && <Suspense fallback={<FeatureLoading label={t("Loading organizer workspace")} />}><OrganizerWorkspace teacher={teacher} onNavigate={navigateTo} /></Suspense>}
      {mode === "quizStrike" && isTournamentRegistrationRoute && <Suspense fallback={<FeatureLoading label={t("Loading tournament registration")} />}><TournamentRegistrationPage
        tournamentId={decodeURIComponent(tournamentRegistrationId)}
        invitationCode={getTournamentInvitationCodeFromSearch(window.location.search)}
        teacher={teacher}
        onTeacherLogin={() => { sessionStorage.setItem(TOURNAMENT_TEACHER_RETURN_KEY, `${window.location.pathname}${window.location.search}`); setTeacherAuthMode("login"); navigateTo("/quiz-strike", "teacher"); }}
      /></Suspense>}
      {mode === "quizStrike" && routePath !== "/quiz-strike/organizer" && !isTournamentRegistrationRoute && <QuizStrikeLanding
        teacher={teacher}
        slug={routePath.startsWith("/quiz-strike/competitions/") ? decodeURIComponent(routePath.slice("/quiz-strike/competitions/".length)) : undefined}
        onNavigate={navigateTo}
        onTeacherLogin={() => { setTeacherAuthMode("login"); navigateTo("/quiz-strike/teacher/home", "teacher"); }}
      />}
      {mode === "tournamentStudy" && <Suspense fallback={<FeatureLoading label={t("Loading tournament study")} />}><TournamentStudyPage tournamentId={decodeURIComponent(routePath.slice("/tournament-study/".length))} /></Suspense>}
      {mode === "characterLab" && (isCharacterLabAvailable ? new URLSearchParams(window.location.search).get("wardrobe") === "1"
        ? <Suspense fallback={<FeatureLoading label={t("Loading character studio")} />}><CharacterArtLab /></Suspense>
        : <CharacterLab /> : <InternalToolNotice onReturn={() => navigateTo("/quiz-strike", "quizStrike")} />)}
      {mode === "teacher" && restoringTeacher && !isTeacherDashboardPreview && <FeatureLoading label={t("Opening your teacher workspace")} />}
      {mode === "teacher" && (!restoringTeacher || isTeacherDashboardPreview) && <Suspense fallback={<FeatureLoading label={t("Loading teacher workspace")} />}><TeacherWorkspace teacher={teacher ?? (isTeacherDashboardPreview ? DEV_TEACHER_PREVIEW : null)} apiWakeState={apiWakeState} initialMode={teacherAuthMode} initialPath={routePath} onNavigate={navigateTo} onLogout={logout} onAuthed={(user) => {
          setTeacher(user);
          setRestoringTeacher(false);
          const storedReturnTo = sessionStorage.getItem(TOURNAMENT_TEACHER_RETURN_KEY) ?? sessionStorage.getItem(SPEAKING_TEACHER_RETURN_KEY);
          const returnTo = storedReturnTo
            ? (() => {
                const target = new URL(storedReturnTo, window.location.origin);
                return `${buildTeacherSpeakingPath(target.pathname)}${target.search}${target.hash}`;
              })()
            : routePath === "/quiz-strike/teacher" || routePath.startsWith("/quiz-strike/teacher/")
              ? `${buildTeacherSpeakingPath(routePath)}${window.location.search}${window.location.hash}`
              : undefined;
          sessionStorage.removeItem(TOURNAMENT_TEACHER_RETURN_KEY);
          sessionStorage.removeItem(SPEAKING_TEACHER_RETURN_KEY);
          navigateTo(returnTo ?? "/quiz-strike/teacher/home", returnTo ? modeForRoute(returnTo.split(/[?#]/u)[0] ?? "") : "teacher");
        }} /></Suspense>}
      {mode === "student" && <Suspense fallback={<FeatureLoading label={t("Loading game")} />}><StudentExperience onExit={() => navigateTo("/quiz-strike", "quizStrike")} /></Suspense>}
    </main>
  );
}

function InternalToolNotice({ onReturn }: { onReturn: () => void }) {
  const { t } = useSiteTranslation();
  return (
    <section className="notice-panel">
      <h1>{t("Internal diagnostic")}</h1>
      <p>{t("Character Lab is available only in local development. It is not a supported public game mode.")}</p>
      <button className="primary" onClick={onReturn}>{t("Return to Quiz-Strike")}</button>
    </section>
  );
}

function CharacterLab() {
  const { t } = useSiteTranslation();
  const previewParams = new URLSearchParams(window.location.search);
  // The lab is also used to inspect the playable camera. Keep diagnostics
  // opt-in so collision boxes and performance text cannot cover the course.
  const showDebugOverlay = previewParams.get("debugOverlay") === "1" && previewParams.get("cleanPreview") !== "1";
  // Reproducible ground-level approaches for walking the real FPS controller.
  const lunarStairId = previewParams.get("lunarStair");
  const lunarStair = LUNAR_RELAY_STAIR_FLIGHTS.find(flight => flight.id === `lunar-${lunarStairId}-stairs`);
  const lunarStairPosition = useMemo(() => {
    if (!lunarStair) return undefined;
    const along = (lunarStair.axis === "x" ? lunarStair.x : lunarStair.z)
      - lunarStair.direction * (lunarStair.length / 2 + 2);
    return {
      x: (lunarStair.axis === "x" ? along : lunarStair.x) * ARENA_SCALE,
      z: (lunarStair.axis === "z" ? along : lunarStair.z) * ARENA_SCALE,
      y: ARENA_PLAYER_EYE_HEIGHT,
      facing: lunarStair.axis === "x" ? -lunarStair.direction * Math.PI / 2 : lunarStair.direction === 1 ? Math.PI : 0
    };
  }, [lunarStair]);
  const [count, setCount] = useState<CharacterStressCount>(40);
  const [isMoving, setIsMoving] = useState(true);
  const [tick, setTick] = useState(0);
  const [athleticsLab, setAthleticsLab] = useState(false);
  const [labMapId, setLabMapId] = useState<ArenaMapId>(() => {
    const requested = previewParams.get("map");
    return requested === "lunar_relay" || requested === "iron_junction" || requested === "temple_runoff" ? requested : "desert_citadel";
  });
  const [labQuality, setLabQuality] = useState<ArenaQuality>("balanced");
  const [labView, setLabView] = useState<"overview" | "fps">(lunarStair ? "fps" : "overview");
  const [labLevel, setLabLevel] = useState<"lower" | "market" | "cistern" | "flag" | "main" | "upper">(lunarStair ? "lower" : "main");
  const athleticsProgressValue = previewParams.get("athleticsProgress");
  const athleticsProgressParam = athleticsProgressValue === null ? 0 : Number(athleticsProgressValue);
  const athleticsProgress = Number.isFinite(athleticsProgressParam)
    ? Math.min(0.96, Math.max(0, athleticsProgressParam))
    : 0;
  const session = useMemo(() => {
    const generated = createCharacterDebugSession({ count, tick });
    const standardLabLevel = labLevel === "market" || labLevel === "cistern"
      ? "lower"
      : labLevel === "flag" ? "main" : labLevel;
    const athleticsPoint = getAthleticsPointAtProgress(athleticsProgress);
    const athleticsTangent = getAthleticsRouteTangent(athleticsProgress);
    const athleticsTestPosition = {
      x: athleticsPoint.x,
      y: athleticsPoint.y + ATHLETICS_PLAYER_EYE_HEIGHT,
      z: athleticsPoint.z,
      facing: Math.atan2(-athleticsTangent.x, -athleticsTangent.z)
    };
    const testPosition = athleticsLab
      ? athleticsTestPosition
      : labMapId === "lunar_relay"
        ? (standardLabLevel === "lower" ? lunarStairPosition : undefined) ?? {
            lower: { x: -65 * ARENA_SCALE, y: ARENA_PLAYER_EYE_HEIGHT, z: 70 * ARENA_SCALE, facing: -.7 },
            main: { x: -65 * ARENA_SCALE, y: ARENA_PLAYER_EYE_HEIGHT, z: -55 * ARENA_SCALE, facing: -.45 },
            upper: { x: -65 * ARENA_SCALE, y: LUNAR_RELAY_BRIDGE_LEVEL_Y + ARENA_PLAYER_EYE_HEIGHT, z: 0, facing: -.9 }
          }[standardLabLevel]
      : labMapId === "temple_runoff"
      ? {
          lower: { x: 0, y: ARENA_PLAYER_EYE_HEIGHT, z: 0, facing: -Math.PI / 2 },
          main: { x: -52 * ARENA_SCALE, y: TEMPLE_RUNOFF_MAIN_LEVEL_Y + ARENA_PLAYER_EYE_HEIGHT, z: 100 * ARENA_SCALE, facing: 0 },
          upper: { x: 0, y: TEMPLE_RUNOFF_UPPER_LEVEL_Y + ARENA_PLAYER_EYE_HEIGHT, z: 40 * ARENA_SCALE, facing: 0 }
        }[standardLabLevel]
      : labMapId === "iron_junction"
        ? {
            // Give the local visual-audit camera a clear, collision-safe
            // approach to the new central train landmark.
            lower: { x: 60 * ARENA_SCALE, y: ARENA_PLAYER_EYE_HEIGHT, z: 0, facing: Math.PI / 2 },
            main: { x: -140 * ARENA_SCALE, y: IRON_JUNCTION_LOADING_LEVEL_Y + ARENA_PLAYER_EYE_HEIGHT, z: -57 * ARENA_SCALE, facing: Math.PI },
            upper: { x: -40 * ARENA_SCALE, y: IRON_JUNCTION_OVERPASS_LEVEL_Y + ARENA_PLAYER_EYE_HEIGHT, z: 25 * ARENA_SCALE, facing: -Math.PI / 2 }
          }[standardLabLevel]
        : {
            lower: { x: -60 * ARENA_SCALE, y: ARENA_PLAYER_EYE_HEIGHT, z: 120 * ARENA_SCALE, facing: -Math.PI / 2 },
            market: { x: -175 * ARENA_SCALE, y: ARENA_PLAYER_EYE_HEIGHT, z: -92 * ARENA_SCALE, facing: -1.35 },
            cistern: { x: -115 * ARENA_SCALE, y: ARENA_PLAYER_EYE_HEIGHT, z: 120 * ARENA_SCALE, facing: Math.PI },
            flag: { x: 0, y: DESERT_CITADEL_MAIN_LEVEL_Y + ARENA_PLAYER_EYE_HEIGHT, z: 20 * ARENA_SCALE, facing: 0 },
            main: { x: -80 * ARENA_SCALE, y: DESERT_CITADEL_MAIN_LEVEL_Y + ARENA_PLAYER_EYE_HEIGHT, z: 0, facing: -Math.PI / 2 },
            upper: { x: 30 * ARENA_SCALE, y: DESERT_CITADEL_ROOFTOP_LEVEL_Y + ARENA_PLAYER_EYE_HEIGHT, z: -156 * ARENA_SCALE, facing: Math.PI / 2 }
          }[labLevel];
    const players = generated.players.map((player, index) => {
      if (athleticsLab) {
        const progress = labView === "fps" && index === 0
          ? athleticsProgress
          : labView === "overview"
            ? Math.min(0.97, 0.04 + (index / Math.max(1, count - 1)) * 0.9)
            : Math.min(0.97, Math.max(0, athleticsProgress - Math.max(1, index) * 0.014));
        const point = getAthleticsPointAtProgress(progress);
        const tangent = getAthleticsRouteTangent(progress);
        const lateral = labView === "overview" ? ((index % 5) - 2) * 3.2 : (index - 4) * 3.4;
        const completedLaps = labView === "overview" ? Math.min(2, Math.floor(index / 16)) : index % 3;
        const checkpointIndex = Math.min(ATHLETICS_CHECKPOINT_COUNT, Math.floor(progress * ATHLETICS_CHECKPOINT_COUNT));
        const athletics = {
          questionIndex: Math.min(12, completedLaps * 4 + (index % 5)),
          checkpointIndex,
          routeProgress: progress,
          gateOpen: true,
          falls: index % 11 === 0 ? 1 : 0,
          lastSafeCheckpointIndex: checkpointIndex,
          checkpointSplitsMs: [],
          completedLaps,
          lapSplitsMs: [],
          status: "racing" as const
        };
        return {
          ...player,
          isAlive: true,
          health: 100,
          role: "human" as const,
          energy: Math.max(100, ATHLETICS_MAX_ENERGY - (index % 8) * 92),
          x: index === 0 && labView === "fps" ? testPosition.x : point.x - tangent.z * lateral,
          y: index === 0 && labView === "fps" ? testPosition.y : point.y + ATHLETICS_PLAYER_EYE_HEIGHT,
          z: index === 0 && labView === "fps" ? testPosition.z : point.z + tangent.x * lateral,
          facing: index === 0 && labView === "fps" ? testPosition.facing : Math.atan2(-tangent.x, -tangent.z),
          athletics
        };
      }
      if (index === 0) return { ...player, ...testPosition };
      if (labMapId === "lunar_relay" && (labView !== "fps" || count !== 10 || index > 8)) {
        const x = ((index % 8) - 3.5) * 22 * ARENA_SCALE;
        const z = [-55, 32, 100, -158, 156][Math.floor(index / 8) % 5] * ARENA_SCALE;
        return { ...player, x, z, y: getArenaGroundHeight(labMapId, x, z) + ARENA_PLAYER_EYE_HEIGHT };
      }
      if (labView !== "fps" || count !== 10 || index > 8) return player;

      // Keep the focused aura ladder in a compact, camera-relative formation
      // so all eight active tiers can be compared without moving the player.
      const slot = index - 1;
      const lateral = (slot - 3.5) * 5.2;
      const distance = 18 + Math.abs(lateral) * 0.08;
      const forwardX = -Math.sin(testPosition.facing);
      const forwardZ = -Math.cos(testPosition.facing);
      const rightX = Math.cos(testPosition.facing);
      const rightZ = -Math.sin(testPosition.facing);
      return {
        ...player,
        x: testPosition.x + forwardX * distance + rightX * lateral,
        y: testPosition.y,
        z: testPosition.z + forwardZ * distance + rightZ * lateral,
        facing: testPosition.facing + Math.PI
      };
    });
    return {
      ...generated,
      settings: {
        ...generated.settings,
        mapId: athleticsLab ? ATHLETICS_ARENA_MAP_ID : labMapId,
        gameMode: athleticsLab ? "athletics" : generated.settings.gameMode
      },
      players
    };
  }, [athleticsLab, athleticsProgress, count, tick, labMapId, labLevel, labView, lunarStairPosition]);
  const summary = useMemo(() => summarizeCharacterDebugSession(session), [session]);
  const athleticsPlayer = session.players[0]?.athletics;
  const athleticsHud: AthleticsHudState | undefined = athleticsLab && labView === "fps" ? {
    startRemainingSeconds: 0,
    remainingSeconds: 420,
    checkpointIndex: athleticsPlayer?.checkpointIndex ?? 0,
    completedLaps: athleticsPlayer?.completedLaps ?? 0,
    requiredLaps: 3,
    routeProgress: athleticsPlayer?.routeProgress ?? athleticsProgress,
    rank: 1,
    totalRacers: count,
    energy: session.players[0]?.energy ?? ATHLETICS_MAX_ENERGY,
    maxEnergy: ATHLETICS_MAX_ENERGY,
    criticalEnergy: ATHLETICS_CRITICAL_ENERGY,
    canAnswer: true,
    status: "racing",
  } : undefined;

  useEffect(() => {
    if (!isMoving) return;
    const interval = window.setInterval(() => setTick((value) => value + 1), 220);
    return () => window.clearInterval(interval);
  }, [isMoving]);

  return (
    <section className="character-lab">
      <div className="section-heading">
        <div>
          <h1>{t("Character Lab")}</h1>
          <p>{t("Development test arena for multiplayer character readability, LOD, and stress checks.")}</p>
        </div>
        <div className="button-row" aria-label={t("Stress test presets")}>
          {CHARACTER_STRESS_COUNTS.map((preset) => (
            <button
              key={preset}
              className={count === preset ? "active" : ""}
              aria-pressed={count === preset}
              onClick={() => setCount(preset)}
            >
              {preset}{" "}{t("players")}</button>
          ))}
        </div>
      </div>

      <div className="character-lab-grid">
        <div className="panel character-lab-controls">
          <h2>{t("Scenario")}</h2>
          <div className="button-row" aria-label={t("Character lab map")}>
            <button className={athleticsLab ? "active" : ""} aria-pressed={athleticsLab} onClick={() => setAthleticsLab(true)}>{t("Skyline Adventure Park")}</button>
            <button className={!athleticsLab && labMapId === "desert_citadel" ? "active" : ""} aria-pressed={!athleticsLab && labMapId === "desert_citadel"} onClick={() => { setAthleticsLab(false); setLabMapId("desert_citadel"); }}>{t("Desert Citadel")}</button>
            <button className={!athleticsLab && labMapId === "iron_junction" ? "active" : ""} aria-pressed={!athleticsLab && labMapId === "iron_junction"} onClick={() => { setAthleticsLab(false); setLabMapId("iron_junction"); }}>{t("Iron Junction")}</button>
            <button className={!athleticsLab && labMapId === "temple_runoff" ? "active" : ""} aria-pressed={!athleticsLab && labMapId === "temple_runoff"} onClick={() => { setAthleticsLab(false); setLabMapId("temple_runoff"); }}>{t("Temple Runoff")}</button>
            <button className={!athleticsLab && labMapId === "lunar_relay" ? "active" : ""} aria-pressed={!athleticsLab && labMapId === "lunar_relay"} onClick={() => { setAthleticsLab(false); setLabMapId("lunar_relay"); }}>{t("Lunar Relay")}</button>
          </div>
          <div className="button-row" aria-label={t("Character lab quality")}>
            <button className={labQuality === "performance" ? "active" : ""} aria-pressed={labQuality === "performance"} onClick={() => setLabQuality("performance")}>{t("Low")}</button>
            <button className={labQuality === "balanced" ? "active" : ""} aria-pressed={labQuality === "balanced"} onClick={() => setLabQuality("balanced")}>{t("Medium")}</button>
            <button className={labQuality === "high" ? "active" : ""} aria-pressed={labQuality === "high"} onClick={() => setLabQuality("high")}>{t("High")}</button>
          </div>
          <div className="button-row" aria-label={t("Character lab camera")}>
            <button className={labView === "overview" ? "active" : ""} aria-pressed={labView === "overview"} onClick={() => setLabView("overview")}>{t("Overview")}</button>
            <button className={labView === "fps" ? "active" : ""} aria-pressed={labView === "fps"} onClick={() => setLabView("fps")}>{t("Playable FPS")}</button>
          </div>
          {labView === "fps" && (athleticsLab ? (
            <div className="button-row" aria-label={t("Athletics diagnostic view")}>
              <span className="mini-copy">{t("Course focus:")}{" "}{Math.round(athleticsProgress * 100)}{t("% route progress · use the URL to stage another level")}</span>
            </div>
          ) : (
            <div className="button-row" aria-label={t("Map test level")}>
              <button className={labLevel === "lower" ? "active" : ""} aria-pressed={labLevel === "lower"} onClick={() => setLabLevel("lower")}>{labMapId === "temple_runoff" ? t("River ↓") : t("Ground •")}</button>
              {labMapId === "desert_citadel" && <button className={labLevel === "market" ? "active" : ""} aria-pressed={labLevel === "market"} onClick={() => setLabLevel("market")}>{t("Market •")}</button>}
              {labMapId === "desert_citadel" && <button className={labLevel === "cistern" ? "active" : ""} aria-pressed={labLevel === "cistern"} onClick={() => setLabLevel("cistern")}>{t("Cistern •")}</button>}
              {labMapId === "desert_citadel" && <button className={labLevel === "flag" ? "active" : ""} aria-pressed={labLevel === "flag"} onClick={() => setLabLevel("flag")}>{t("Flag ⚑")}</button>}
              <button className={labLevel === "main" ? "active" : ""} aria-pressed={labLevel === "main"} onClick={() => setLabLevel("main")}>{labMapId === "lunar_relay" ? t("Observatory •") : labMapId === "temple_runoff" ? t("Main •") : labMapId === "iron_junction" ? t("Loading ↑") : t("Citadel ↑")}</button>
              <button className={labLevel === "upper" ? "active" : ""} aria-pressed={labLevel === "upper"} onClick={() => setLabLevel("upper")}>{labMapId === "lunar_relay" ? t("Relay ↑") : labMapId === "temple_runoff" ? t("Bridge ↑") : labMapId === "iron_junction" ? t("Overpass ↑") : t("Lookout ↑↑")}</button>
            </div>
          ))}
          {athleticsLab && <p className="mini-copy">{t("The default playable view starts on the race grid. Use")}{" "}<code>?athleticsProgress=0.08</code>{" "}{t("through")}{" "}<code>0.96</code>{" "}{t("to inspect later elevations.")}</p>}
          <div className="lab-metrics">
            <span><strong>{summary.total}</strong>{t("Total")}</span>
            <span><strong>{summary.alive}</strong>{t("Alive")}</span>
            <span><strong>{summary.teams.blue}</strong>{t("Alpha")}</span>
            <span><strong>{summary.teams.red}</strong>{t("Bravo")}</span>
            <span><strong>{summary.gearTypes}</strong>{t("Gear sets")}</span>
          </div>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={isMoving}
              onChange={(event) => setIsMoving(event.target.checked)}
            />{t("Simulate network movement")}</label>
          <button onClick={() => setTick((value) => value + 1)}>
            <RefreshCw size={18} aria-hidden="true" />{t("Step Simulation")}</button>
          <p className="mini-copy">{t("This route uses generated session data only. It does not create a classroom session or affect student gameplay.")}</p>
        </div>

        <div className="character-lab-arena">
          <Suspense fallback={<ArenaLoading label={t("Loading character lab")} />}>
            <ArenaPreview
              key={`${athleticsLab ? ATHLETICS_ARENA_MAP_ID : labMapId}:${labView}:${labLevel}`}
              session={session}
              currentPlayer={labView === "fps" ? session.players[0] : undefined}
              view={labView}
              suppressHint={labView === "fps"}
              debugOverlay={showDebugOverlay}
              debugLabel={athleticsLab ? `${count}-racer Skyline Park stress` : `${count}-player character stress`}
              quality={labQuality}
              athleticsHud={athleticsHud}
              onOpenQuestion={athleticsLab ? () => undefined : undefined}
            />
          </Suspense>
        </div>
      </div>
    </section>
  );
}

export function GyakutenEigoHome({ onOpenGame, onJoinGame }: { onOpenGame: () => void; onJoinGame: () => void }) {
  const { t } = useSiteTranslation();
  return (
    <div className="product-home rescued-home">
      <section className="site-home site-home-esports" aria-labelledby="quizstrike-home-title">
        <div className="site-home-copy">
          <span className="eyebrow">{t("A teacher-led classroom game")}</span>
          <h1 id="quizstrike-home-title">{t("Make every correct answer matter.")}</h1>
          <p>{t("QuizStrike turns review into a live team game. Students answer questions, make choices, and help their team while teachers stay in control.")}</p>
          <span className="hero-tagline">{t("Learn together. Play together.")}</span>
          <div className="hero-proof-row" aria-label={t("Product qualities")}>
            <span><Users size={16} aria-hidden="true" />{t("Class vs. class energy")}</span>
            <span><Zap size={16} aria-hidden="true" />{t("School vs. school spirit")}</span>
            <span><Shield size={16} aria-hidden="true" />{t("Teacher-controlled matches")}</span>
          </div>
          <div className="button-row">
            <button className="primary" onClick={onOpenGame}>
              <Play size={18} aria-hidden="true" />{t("Create your first game")}</button>
            <button onClick={onJoinGame}>
              <DoorOpen size={18} aria-hidden="true" />{t("Join with a code")}</button>
          </div>
        </div>
        <article className="game-host-card" aria-label={t("QuizStrike game preview")}>
          <div className="hero-arena-preview">
            <img className="game-host-card-art" src="/assets/quizstrike-classroom-cover.webp" alt={t("QuizStrike cover art showing red and blue teams answering questions in a desert arena.")} width={1672} height={941} fetchPriority="high" />
            <span className="game-host-card-label">{t("Live game · Desert Citadel")}</span>
          </div>
          <div className="game-preview-meta">
            <span className="game-preview-objective game-preview-objective-new"><Target size={16} aria-hidden="true" />{t("Answer · earn · outplay")}</span>
            <span className="game-preview-objective"><Target size={16} aria-hidden="true" />{t("Answer · earn · capture")}</span>
            <strong>{t("Every question changes the scoreboard.")}</strong>
            <small>{t("Build momentum. Make the comeback. Take the round.")}</small>
          </div>
          <div className="game-preview-signal-row" aria-label={t("Match highlights")}>
            <span><strong>2</strong><small>{t("rival teams")}</small></span>
            <span><strong>{t("Live")}</strong><small>{t("teacher-hosted")}</small></span>
            <span><strong>{t("All in")}</strong><small>{t("student focus")}</small></span>
          </div>
        </article>
      </section>

      <section className="landing-section product-intro esports-proof-section" aria-labelledby="why-play-title">
        <div className="section-kicker">{t("Why students lean in")}</div>
        <h2 id="why-play-title">{t("Review that feels like game day.")}</h2>
        <p className="section-lede">{t("A correct answer is more than a point. It powers the next move, gives the team a reason to communicate, and keeps the whole class watching the scoreboard.")}</p>
        <div className="value-card-grid">
          <article><Zap size={22} aria-hidden="true" /><h3>{t("Every answer has impact")}</h3><p>{t("Correct answers create momentum students can feel immediately.")}</p></article>
          <article><Users size={22} aria-hidden="true" /><h3>{t("Classroom rivalry, real teamwork")}</h3><p>{t("Compete as a class, communicate under pressure, and celebrate the comeback together.")}</p></article>
          <article><Shield size={22} aria-hidden="true" /><h3>{t("Teachers run the match")}</h3><p>{t("Choose the questions, rules, pace, and finish line from one focused workspace.")}</p></article>
        </div>
      </section>

      <section className="landing-section founder-story-section" aria-labelledby="founder-story-title">
        <div className="founder-story-intro">
          <span className="eyebrow">{t("The story behind QuizStrike")}</span>
          <h2 id="founder-story-title">{t("Built for real classroom time.")}</h2>
          <span className="founder-story-signoff">{t("Peter · Founder, QuizStrike")}</span>
        </div>
        <div className="founder-story-card">
          <p className="founder-greeting">{t("Hi! I’m Peter.")}</p>
          <p>{t("I started")}{" "}<strong>QuizStrike</strong>{" "}{t("because I wanted review to feel active, social, and worth showing up for.")}</p>
          <p>{t("Teachers need a game they can start quickly, guide clearly, and connect back to learning. Students need a reason to talk, think, and try again.")}</p>
          <p>{t("That is what")}{" "}<strong>QuizStrike</strong>{" "}{t("is for: a classroom game where every answer helps the team make its next move.")}</p>
          <p className="founder-closing">{t("I hope it gives your next lesson a little more energy.")}</p>
        </div>
      </section>

      <section className="landing-section mode-section" aria-labelledby="modes-title">
        <div>
          <span className="eyebrow">{t("Choose your matchup")}</span>
          <h2 id="modes-title">{t("One question can swing the whole round.")}</h2>
        </div>
        <div className="mode-card-grid">
          <article className="mode-card flag-mode-card"><span>01</span><h3>{t("Class vs. class tactics")}</h3><p>{t("Push the objective, protect your lead, and make every answer count when the other team is closing in.")}</p></article>
          <article className="mode-card zombie-mode-card"><span>02</span><h3>{t("Team survival mode")}</h3><p>{t("Answer quickly, keep your team moving, and turn a pressure-filled review into a shared mission.")}</p></article>
          <article className="mode-card classic-mode-card"><span>03</span><h3>{t("Quick start, full focus")}</h3><p>{t("Run a clean warmup or a school-day showdown with a simple mode that gets everyone playing fast.")}</p></article>
        </div>
      </section>

      <section className="landing-section classroom-flow-section" aria-labelledby="classroom-flow-title">
        <div>
          <span className="eyebrow">{t("From lesson plan to leaderboard")}</span>
          <h2 id="classroom-flow-title">{t("Set the matchup in minutes.")}</h2>
        </div>
        <ol className="classroom-flow">
          <li><span>1</span><strong>{t("Load the questions")}</strong><p>{t("Paste study terms or build a custom set for the lesson you are teaching.")}</p></li>
          <li><span>2</span><strong>{t("Choose the matchup")}</strong><p>{t("Set the mode, pace, rewards, and rules for your classroom showdown.")}</p></li>
          <li><span>3</span><strong>{t("Share the join code")}</strong><p>{t("Students join from a browser with a nickname—no student email required.")}</p></li>
          <li><span>4</span><strong>{t("Recap the result")}</strong><p>{t("Use participation, accuracy, and missed-question data to plan the next play.")}</p></li>
        </ol>
      </section>

      <section className="landing-section faq-section" aria-labelledby="faq-title">
        <div><span className="eyebrow">{t("Built for the real classroom")}</span><h2 id="faq-title">{t("Live competition. Lasting learning.")}</h2></div>
        <div className="faq-list">
          <details open><summary>{t("Is this only for high-stakes competition?")}</summary><p>{t("No. Use it for a five-minute warmup, a focused review, or a full class-vs-class event.")}</p></details>
           <details><summary>{t("Can teachers keep the game on track?")}</summary><p>{t("Yes. Teachers create and start games, choose the mode and settings, watch the roster, and end the game when the lesson is ready.")}</p></details>
          <details><summary>{t("What happens after the matchup?")}</summary><p>{t("The teacher workspace keeps participation and question-accuracy information ready for the next lesson and the next rematch.")}</p></details>
        </div>
      </section>

      <section className="landing-final-cta">
        <span className="eyebrow">{t("Ready for the next matchup?")}</span>
        <h2 className="landing-final-cta-title">{t("Turn your next review into the main event.")}</h2>
        <h2>{t("Bring the questions. We’ll bring the game loop.")}</h2>
         <div className="button-row"><button className="primary" onClick={onOpenGame}><Play size={18} aria-hidden="true" />{t("Create your first game")}</button></div>
      </section>
    </div>
  );
}

function FeatureLoading({ label }: { label: string }) {
  const { t } = useSiteTranslation();
  return <section className="notice-panel" role="status"><p>{t(label)}…</p></section>;
}

function QuizStrikeLanding({ teacher, slug, onNavigate, onTeacherLogin }: { teacher?: TeacherUser | null; slug?: string; onNavigate: (path: string, mode?: "quizStrike" | "teacher") => void; onTeacherLogin: () => void }) {
  const { t } = useSiteTranslation();
  const hydrated = useHydrated();
  return <>
    {!slug && <section className="quiz-classroom-entry" aria-labelledby="quiz-classroom-title">
      <div><span className="auth-kicker">{t("QuizStrike · Classroom games")}</span><h2 id="quiz-classroom-title">{t("Ready to play with your class?")}</h2><p>{t("Play QuizStrike in a live 3D arena. Answer questions, buy gear and tag rivals to win the round.")}</p></div>
      <div className="quiz-classroom-actions">
        <button className="primary" type="button" disabled={!hydrated} onClick={() => onNavigate("/quiz-strike/teacher/library", "teacher")}><GraduationCap size={18} aria-hidden="true" />{t("Host a classroom game")}</button>
        <button type="button" disabled={!hydrated} onClick={() => onNavigate("/join")}><DoorOpen size={18} aria-hidden="true" />{t("Join with a code")}</button>
      </div>
    </section>}
    <Suspense fallback={<FeatureLoading label={t("Loading QuizStrike")} />}><CompetitionHub teacher={teacher} slug={slug} onNavigate={onNavigate} onTeacherLogin={onTeacherLogin} /></Suspense>
  </>;
}

