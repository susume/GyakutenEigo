import { addSkyFestival } from "./skyFestival";
import { getZeusLight, isZeusStopEnforced } from "@quizstrike/shared";
import { sanitizeAthleticsBattleEnergyCost, type AthleticsBattleAction } from "@quizstrike/shared";
import { AthleticsBattleInput, getAthleticsBattlePointerSource } from "./AthleticsBattleInput";
import { AthleticsBattleHud } from "./AthleticsBattleHud";
import { createAthleticsBattleVfx } from "./AthleticsBattleVfx";
import { useSiteTranslation } from "../ui/siteTranslation";
import { seededRandom, makeCanvasTexture, makeLabelTexture } from "./arenaTextures";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import * as THREE from "three";
import {
  ARENA_MAX_AIM_PITCH,
  ARENA_MIN_AIM_PITCH,
  ARENA_SCALE,
  ATHLETICS_COURSE_BOUNDS,
  ATHLETICS_JUMP_ENERGY_COST,
  ATHLETICS_PLAYER_RADIUS,
  ZEUS_SUMMIT_PROGRESS,
  canPlayerFireInMode,
  getAthleticsCourseForMode,
  getAthleticsObstacles,
  getAthleticsStartPosition,
  getChaosEventModifiers,
  getGearFireCooldownMs,
  getGearZoomFovMultiplier,
  getArenaGroundHeight,
  getArenaGroundHeightForPlayer,
  getArenaLevelLabel,
  getPlayerMoveSpeedMultiplier,
  getPlayerWeaponId,
  getTeamSpawnForMap,
  HUNTER_PROJECTILE_COOLDOWN_MS,
  type SessionMapId,
  isGearAutoFireEnabled,
  type GameSession,
  type PlayerSession
} from "@quizstrike/shared";
import { attachArenaInputListeners } from "./inputHandling";
import { useArenaInputMode } from "./input/useArenaInputMode";
import { PointerLookController } from "./input/PointerLookController";
import { radialStick, gamepadLookDelta } from "./input/gamepadInput";
import { loadArenaMapContext } from "./mapLoader";
import { buildArenaMapScene } from "./arenaMapBuilder";
import { createCharacterSync } from "./characterSync";
import { ArenaMinimap } from "./ArenaMinimap";
import { createArenaRenderLoop } from "./arenaLoop";
import {
  FPS_CROUCH_EYE_HEIGHT,
  FPS_JUMP_GRAVITY,
  FPS_JUMP_VELOCITY,
  FPS_STANDING_EYE_HEIGHT,
  findFpsBlockingSurfaceIndex,
  findFpsGroundSupportY,
  findFpsSupportSurfaceY,
  getFpsBodyVerticalBounds,
  getFpsPlayerGroundY,
  smoothFpsGroundedCameraY
} from "./ArenaCamera.js";
import { createArenaSceneSetup, FPS_BASE_FOV, getArenaQualityConfig } from "./sceneSetup";
import { ArenaHudOverlay, type AthleticsHudState } from "./hudOverlay";
import { type CharacterManagerStats } from "./characters/CharacterManager";
import {
  isFireKeyboardEvent,
  isScopeKeyboardEvent,
  resolveCrouching,
  resolveMovementSpeed,
  hasBufferedJump,
  resolveCombatPointerAction,
  shouldFireFromTouchGesture
} from "./arenaInput";
import { gameAudio, type MovementAudioMode } from "./GameAudio";
import { cycleHeavyGunZoom, getWeaponFov, shouldResetWeaponZoom } from "./weaponControls";
import { resolveTouchJoystickVector } from "./touchJoystick";
import { emitArenaVfx, getArenaVfxAnchor, getArenaWeaponVfxKind, type ArenaVfxStats } from "./ArenaVfx";
import { emitArenaAnimation } from "./ArenaAnimation";
import {
  ArenaPerformanceCapture,
  AutoGraphicsQualityController,
  evaluateArenaBudget,
  getArenaRenderBudget,
  type ArenaPerformanceSnapshot
} from "./ArenaPerformance";
import { mountIronJunctionImportedAssets } from "./ironJunctionImportedAssets";
import { mountDesertCitadelImportedAssets } from "./desertCitadelImportedAssets";
import { mountTempleRunoffImportedAssets } from "./templeRunoffImportedAssets";
import { mountAthleticsImportedAssets } from "./athleticsImportedAssets";
import { arenaAssetManager } from "./rendering/assets/ArenaAssetManager";
import { mountCommunityBackdrop } from "./rendering/environment/CommunityEnvironment";
import { createAthleticsModeVisuals } from "./athleticsModeVisuals";
import { buildAthleticsStadiumScene } from "./athleticsStadiumBuilder";
import { getAthleticsDashMultiplier, getAthleticsJumpVelocityMultiplier, isServerDeadlineActive } from "./athleticsClientTiming";
import { getTempleRunoffReviewViewpoint } from "./templeRunoffReviewViewpoints";
import { registerArenaRenderer, type ArenaRendererDiagnosticsHandle } from "./arenaRendererDiagnostics";
import {
  readGamePreferences,
  resolveArenaQuality,
  type ArenaQuality,
} from "./gamePreferences";

interface ArenaPreviewProps {
  session?: GameSession;
  currentPlayer?: PlayerSession;
  view?: "overview" | "fps";
  suppressHint?: boolean;
  controlsDisabled?: boolean;
  inputPaused?: boolean;
  debugOverlay?: boolean;
  debugLabel?: string;
  hitConfirmPulse?: number;
  quality?: ArenaQuality;
  touchControls?: "auto" | "on" | "off";
  lookSensitivity?: number;
  gamepadEnabled?: boolean;
  onMove?: (position: ArenaLivePosition) => void;
  onFire?: (position: ArenaLivePosition) => void;
  onBattleAction?: (action: AthleticsBattleAction, position: ArenaLivePosition, chargeId: string) => Promise<boolean>;
  battleStunSeconds?: number;
  battleProtectionSeconds?: number;
  onInteract?: (position: ArenaLivePosition) => void;
  onOpenQuestion?: (grounded?: boolean) => void;
  onAbilityFromTouch?: () => void;
  athleticsHud?: AthleticsHudState;
  loadDecalAsset?: (assetId: string) => Promise<Blob>;
}

type ArenaLivePosition = {
  x: number;
  z: number;
  y?: number;
  facing: number;
  pitch?: number;
  scoped?: boolean;
  zoomLevel?: number;
  crouching?: boolean;
  jumping?: boolean;
  movementIntent?: boolean;
  jumpStarted?: boolean;
  zeusPhase?: "green" | "red" | "waiting" | "defeated";
  zeusCycleIndex?: number;
};

type ArenaRendererRuntime = {
  applyQuality: (quality: Exclude<ArenaQuality, "auto">) => void;
  retry: () => boolean;
};

const PLAYER_RADIUS = ATHLETICS_PLAYER_RADIUS;
const GAMEPAD_DEAD_ZONE = 0.18;
const KEYBOARD_LOOK_SPEED = 1.9;
const TOUCH_LOOK_SENSITIVITY = 0.006;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const scaleArenaValue = (value: number) => Number((value * ARENA_SCALE).toFixed(2));
const VFX_DEBUG_CUES = [
  ["Weapon fire", "weapon_fire"],
  ["Quick fire", "quick_fire"],
  ["Heavy fire", "heavy_fire"],
  ["Wall hit", "impact"],
  ["Player hit", "player_hit"],
  ["Snow hit", "snowball_impact"],
  ["Correct answer", "reward_burst"],
  ["Purchase", "purchase"],
  ["Elimination", "elimination"],
  ["Spawn", "spawn"],
  ["Flag capture", "flag_capture"],
  ["Round win", "victory"]
] as const;

const movementCode = (event: KeyboardEvent) => {
  const key = event.key.toLowerCase();
  if (event.code === "KeyW" || key === "w") return "KeyW";
  if (event.code === "KeyA" || key === "a") return "KeyA";
  if (event.code === "KeyS" || key === "s") return "KeyS";
  if (event.code === "KeyD" || key === "d") return "KeyD";
  if (event.code === "ShiftLeft" || event.code === "ShiftRight" || key === "shift") return "Shift";
  if (event.code === "Space" || key === " ") return "Space";
  return "";
};

const lookCode = (event: KeyboardEvent) => event.code.startsWith("Arrow") ? event.code : "";

const disposeObject = (object: THREE.Object3D) => {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    child.userData.disposed = true;
    if (mesh.userData?.preserveSharedResources) return;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const material = mesh.material;
    const meshMaterials = Array.isArray(material) ? material : material ? [material] : [];
    meshMaterials.forEach((item) => {
      materials.add(item);
      Object.values(item as THREE.Material & Record<string, unknown>).forEach((value) => {
        if (value instanceof THREE.Texture) textures.add(value);
      });
    });
  });
  geometries.forEach((geometry) => geometry.dispose());
  textures.forEach((texture) => texture.dispose());
  materials.forEach((material) => material.dispose());
};

export default function ArenaPreview({
  session,
  currentPlayer,
  view = "overview",
  suppressHint = false,
  controlsDisabled = false,
  inputPaused = false,
  debugOverlay = false,
  debugLabel = "Character debug",
  hitConfirmPulse = 0,
  quality = "auto",
  gamepadEnabled = true,
  lookSensitivity = 1,
  touchControls = "auto",
  onMove,
  onFire,
  onBattleAction,
  battleStunSeconds = 0,
  battleProtectionSeconds = 0,
  onInteract,
  onOpenQuestion,
  onAbilityFromTouch,
  athleticsHud,
  loadDecalAsset
}: ArenaPreviewProps) {
  const { t } = useSiteTranslation();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const touchMoveRef = useRef({ forward: 0, right: 0 });
  const touchCrouchRef = useRef(false);
  const fireControlRef = useRef<() => void>(() => undefined);
  const zoomControlRef = useRef<() => void>(() => undefined);
  const interactControlRef = useRef<() => void>(() => undefined);
  const jumpControlRef = useRef<() => void>(() => undefined);
  const questionControlRef = useRef<() => void>(() => undefined);
  const onMoveRef = useRef(onMove);
  const onFireRef = useRef(onFire);
  const onBattleActionRef = useRef(onBattleAction);
  onBattleActionRef.current = onBattleAction;
  const battleControlRef = useRef<AthleticsBattleInput | null>(null);
  const [battleChargeProgress, setBattleChargeProgress] = useState<number | null>(null);
  const onInteractRef = useRef(onInteract);
  const onOpenQuestionRef = useRef(onOpenQuestion);
  const currentPlayerRef = useRef(currentPlayer);
  const sessionRef = useRef(session);
  const athleticsHudRef = useRef(athleticsHud);
  const loadDecalAssetRef = useRef(loadDecalAsset);
  const inputMode = useArenaInputMode(touchControls);
  const gamepadEnabledRef = useRef(gamepadEnabled);
  const lookSensitivityRef = useRef(lookSensitivity);
  const pendingShotsRef = useRef(0);
  const inputPausedRef = useRef(inputPaused);
  const controlsDisabledRef = useRef(controlsDisabled);
  const joystickPointerRef = useRef<number | null>(null);
  const joystickElementRef = useRef<HTMLButtonElement | null>(null);
  const syncPlayersRef = useRef<(session?: GameSession, currentPlayer?: PlayerSession) => void>(() => undefined);
  const zeusClockOffsetRef = useRef(0);
  const previousMovementEpochRef = useRef<number | undefined>(undefined);
  const roundResetRef = useRef<() => void>(() => undefined);
  const rendererRuntimeRef = useRef<ArenaRendererRuntime | null>(null);
  const rendererDiagnosticsRef = useRef<ArenaRendererDiagnosticsHandle | null>(null);
  const activeQualityRef = useRef<Exclude<ArenaQuality, "auto">>("balanced");
  const previousRoundLifecycleKeyRef = useRef<string | undefined>(undefined);
  const previousRoundNumberRef = useRef<number | undefined>(undefined);
  const previousCurrentPlayerIdRef = useRef<string | undefined>(undefined);
  const previousPlayerAliveRef = useRef<boolean | undefined>(undefined);
  const arenaComponentMountedRef = useRef(false);
  const [isPointerLocked, setIsPointerLocked] = useState(false);
  const [touchCrouchEnabled, setTouchCrouchEnabled] = useState(false);
  const [hitPulse, setHitPulse] = useState(0);
  const [zoomLevel, setZoomLevelState] = useState(0);
  const [zoomPulse, setZoomPulse] = useState(0);
  const [weaponCooldown, setWeaponCooldown] = useState<{ startedAt: number; durationMs: number } | null>(null);
  const [miniMapPosition, setMiniMapPosition] = useState<ArenaLivePosition | null>(null);
  const [renderError, setRenderError] = useState("");
  const [fallbackQuality, setFallbackQuality] = useState<Exclude<ArenaQuality, "auto"> | null>(null);
  const [autoResolvedQuality, setAutoResolvedQuality] = useState<Exclude<ArenaQuality, "auto">>(() => resolveArenaQuality("auto"));
  const [autoQualityNotice, setAutoQualityNotice] = useState(false);
  const autoQualityControllerRef = useRef<AutoGraphicsQualityController | null>(null);
  const autoQualityNoticeShownRef = useRef(false);
  const [characterDebugStats, setCharacterDebugStats] = useState<CharacterManagerStats | null>(null);
  const [performanceSnapshot, setPerformanceSnapshot] = useState<ArenaPerformanceSnapshot | null>(null);
  const [vfxDebugStats, setVfxDebugStats] = useState<ArenaVfxStats | null>(null);
  const debugVfxPositionRef = useRef({ x: 0, y: 0.12, z: 0 });
  const previousWeaponRef = useRef<string | null>(null);
  const sceneSessionId = session?.id ?? "training";
  const currentPlayerTeam = currentPlayer?.team ?? "blue";
  const combatWeaponAllowed = !session || canPlayerFireInMode(session.settings.gameMode, currentPlayer?.role);
  const currentWeaponId = currentPlayer && combatWeaponAllowed ? getPlayerWeaponId(currentPlayer) : undefined;
  const isAthleticsMode = session?.settings.gameMode === "athletics";
  const isBattleMode = isAthleticsMode && session?.settings.athleticsBattleEnabled === true;
  const athleticsMode = isAthleticsMode
    ? session?.settings.athleticsMode ?? session?.athletics?.mode ?? "classic"
    : "classic";
  const athleticsCourse = getAthleticsCourseForMode(athleticsMode);
  const arenaMapId: SessionMapId = session?.settings.mapId ?? "desert_citadel";
  const {
    arenaMap,
    environmentKit,
    arenaBounds,
    teamBaseZones,
    captureZones,
    searchRetrieveItems,
    searchRetrieveDeliveryZones,
    isIronJunction,
    isDesertCitadel,
    isTempleRunoff,
    hasMultipleLevels
  } = useMemo(() => loadArenaMapContext(arenaMapId), [arenaMapId]);
  const activeQuality = fallbackQuality
    ?? (quality === "auto" ? autoResolvedQuality : quality);
  const movementLimitX = isAthleticsMode ? ATHLETICS_COURSE_BOUNDS.limitX : arenaBounds.limitX;
  const movementLimitZ = isAthleticsMode ? ATHLETICS_COURSE_BOUNDS.limitZ : arenaBounds.limitZ;
  const serverToLocalX = useCallback((x: number) => clamp(x, -movementLimitX, movementLimitX), [movementLimitX]);
  const serverToLocalZ = useCallback((z: number) => clamp(z, -movementLimitZ, movementLimitZ), [movementLimitZ]);
  const localToServerPosition = useCallback((position: THREE.Vector3, facing: number): ArenaLivePosition => ({
    x: clamp(position.x, -movementLimitX, movementLimitX),
    z: clamp(position.z, -movementLimitZ, movementLimitZ),
    y: Number(position.y.toFixed(2)),
    // Keep movement, fire, and interactions inside the protocol's angle
    // range even after a student has turned several complete revolutions.
    facing: Math.atan2(Math.sin(facing), Math.cos(facing))
  }), [movementLimitX, movementLimitZ]);
  currentPlayerRef.current = currentPlayer;
  sessionRef.current = session;
  athleticsHudRef.current = athleticsHud;
  loadDecalAssetRef.current = loadDecalAsset;
  gamepadEnabledRef.current = gamepadEnabled;
  lookSensitivityRef.current = lookSensitivity;
  activeQualityRef.current = activeQuality;
  const roundLifecycleKey = session
    ? `${session.id}:${session.currentRound}:${session.status}:${session.roundTransition?.phase ?? "active"}`
    : undefined;

  useEffect(() => {
    setFallbackQuality(null);
    const initialAutoQuality = resolveArenaQuality("auto");
    setAutoResolvedQuality(initialAutoQuality);
    autoQualityControllerRef.current = quality === "auto"
      ? new AutoGraphicsQualityController(initialAutoQuality)
      : null;
    autoQualityNoticeShownRef.current = false;
    setAutoQualityNotice(false);
  }, [quality]);

  useEffect(() => {
    if (!autoQualityNotice) return;
    const timeout = window.setTimeout(() => setAutoQualityNotice(false), 4_500);
    return () => window.clearTimeout(timeout);
  }, [autoQualityNotice]);

  useEffect(() => {
    onMoveRef.current = onMove;
    onFireRef.current = onFire;
    onInteractRef.current = onInteract;
    onOpenQuestionRef.current = onOpenQuestion;
    inputPausedRef.current = inputPaused;
    controlsDisabledRef.current = controlsDisabled;
  }, [onMove, onFire, onInteract, onOpenQuestion, inputPaused, controlsDisabled]);

  useEffect(() => {
    rendererDiagnosticsRef.current?.update({
      currentRound: session?.currentRound,
      playerCount: session?.players.length ?? (currentPlayer ? 1 : 0),
      graphicsQuality: activeQuality
    });
  }, [session?.currentRound, session?.players.length, currentPlayer, activeQuality]);

  useEffect(() => {
    arenaComponentMountedRef.current = true;
    return () => {
      arenaComponentMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const resetJoystick = () => {
      joystickPointerRef.current = null;
      touchMoveRef.current = { forward: 0, right: 0 };
      joystickElementRef.current?.style.setProperty("--stick-x", "0px");
      joystickElementRef.current?.style.setProperty("--stick-y", "0px");
    };
    const moveJoystick = (event: PointerEvent) => {
      const joystick = joystickElementRef.current;
      if (!joystick || joystickPointerRef.current !== event.pointerId) return;
      event.preventDefault();
      const vector = resolveTouchJoystickVector(event.clientX, event.clientY, joystick.getBoundingClientRect());
      touchMoveRef.current = { forward: vector.forward, right: vector.right };
      joystick.style.setProperty("--stick-x", `${vector.stickX}px`);
      joystick.style.setProperty("--stick-y", `${vector.stickY}px`);
    };
    const stopJoystick = (event: PointerEvent) => {
      if (joystickPointerRef.current === event.pointerId) resetJoystick();
    };

    window.addEventListener("pointermove", moveJoystick, { passive: false });
    window.addEventListener("pointerup", stopJoystick);
    window.addEventListener("pointercancel", stopJoystick);
    return () => {
      window.removeEventListener("pointermove", moveJoystick);
      window.removeEventListener("pointerup", stopJoystick);
      window.removeEventListener("pointercancel", stopJoystick);
      resetJoystick();
    };
  }, []);

  useEffect(() => {
    if (!controlsDisabled && !inputPaused) return;
    joystickPointerRef.current = null;
    touchMoveRef.current = { forward: 0, right: 0 };
    touchCrouchRef.current = false;
    setTouchCrouchEnabled(false);
    joystickElementRef.current?.style.setProperty("--stick-x", "0px");
    joystickElementRef.current?.style.setProperty("--stick-y", "0px");
  }, [controlsDisabled, inputPaused]);

  useEffect(() => {
    touchCrouchRef.current = false;
    setTouchCrouchEnabled(false);
  }, [session?.settings.gameMode]);

  useEffect(() => {
    if (isAthleticsMode || !currentWeaponId) return;
    const weaponId = currentWeaponId;
    if (previousWeaponRef.current === null) gameAudio.playEvent("weapon_equip");
    else if (previousWeaponRef.current !== weaponId) gameAudio.playEvent("weapon_switch");
    previousWeaponRef.current = weaponId;
  }, [currentWeaponId, isAthleticsMode]);

  useEffect(() => {
    pendingShotsRef.current = 0;
  }, [currentPlayer?.id, currentPlayer?.snowballs, currentPlayer?.isAlive, currentPlayer?.gear, currentPlayer?.weapon, currentPlayer?.perks]);

  useEffect(() => {
    syncPlayersRef.current(session, currentPlayer);
  }, [session, currentPlayer]);

  // Teacher spectator targets and local player identities can change while the
  // renderer remains mounted. Reset the camera/input state for the new target.
  useEffect(() => {
    if (previousCurrentPlayerIdRef.current !== currentPlayer?.id) roundResetRef.current();
    previousCurrentPlayerIdRef.current = currentPlayer?.id;
  }, [currentPlayer?.id]);

  // Live session payloads replace array references, so only primitive scene-build inputs belong in this dependency list.
  useEffect(() => {
    const session = sessionRef.current;
    const currentPlayer = currentPlayerRef.current;
    const initialArenaQuality = activeQualityRef.current;
    const mount = mountRef.current;
    if (!mount) return;
    setRenderError("");
    setPerformanceSnapshot(null);
    setVfxDebugStats(null);

    const isFps = view === "fps";
    const isZombieMode = session?.settings.gameMode === "zombie";
    const fallbackSpawn = isAthleticsMode
      ? getAthleticsStartPosition(0, Math.max(1, session?.players.length ?? 1))
      : currentPlayer ? getTeamSpawnForMap(arenaMapId, currentPlayer.team) : getTeamSpawnForMap(arenaMapId, "blue");
    const templeReviewViewpoint = debugOverlay && isFps && isTempleRunoff
      ? getTempleRunoffReviewViewpoint(new URLSearchParams(window.location.search).get("templeView"))
      : undefined;
    const initialServerX = templeReviewViewpoint?.position[0] ?? (isFiniteNumber(currentPlayer?.x) ? currentPlayer.x : fallbackSpawn.x);
    const initialServerZ = templeReviewViewpoint?.position[2] ?? (isFiniteNumber(currentPlayer?.z) ? currentPlayer.z : fallbackSpawn.z);
    const initialGroundY = isAthleticsMode ? 0 : getArenaGroundHeight(arenaMapId, initialServerX, initialServerZ);
    const initialServerY = templeReviewViewpoint?.position[1] ?? (isFiniteNumber(currentPlayer?.y) ? currentPlayer.y : fallbackSpawn.y);
    const playerPosition = new THREE.Vector3(
      serverToLocalX(initialServerX),
      isFiniteNumber(initialServerY) ? initialServerY : initialGroundY + FPS_STANDING_EYE_HEIGHT,
      serverToLocalZ(initialServerZ)
    );
    debugVfxPositionRef.current = { x: playerPosition.x, y: playerPosition.y, z: playerPosition.z };
    let yaw = templeReviewViewpoint?.yaw ?? (isFiniteNumber(currentPlayer?.facing) ? currentPlayer.facing : fallbackSpawn.facing);
    let pitch = templeReviewViewpoint?.pitch ?? -0.12;
    if (isFps) setMiniMapPosition(localToServerPosition(playerPosition, yaw));

    const sceneSetup = createArenaSceneSetup({
      mount,
      arenaMap,
      isFps,
      isZombieMode,
      isIronJunction,
      isTempleRunoff,
      activeQuality: initialArenaQuality
    });
    if (!sceneSetup) {
      setRenderError("WebGL is not available in this browser. Try updating the browser or enabling hardware acceleration.");
      return;
    }
    const { scene, camera, renderer, qualityConfig } = sceneSetup;
    // The arena can resize when a tablet rotates or the Codex/browser panel
    // changes size without a window resize event.
    const resizeArena = () => {
      const width = Math.max(1, mount.clientWidth);
      const height = Math.max(1, mount.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    const arenaResizeObserver = new ResizeObserver(resizeArena);
    arenaResizeObserver.observe(mount);
    window.addEventListener("resize", resizeArena);
    const rendererDiagnostics = registerArenaRenderer(renderer, {
      currentRound: session?.currentRound,
      playerCount: session?.players.length ?? (currentPlayer ? 1 : 0),
      graphicsQuality: initialArenaQuality
    });
    rendererDiagnosticsRef.current = rendererDiagnostics;
    let disposed = false;
    let contextLost = false;
    let stopRenderLoop: () => void = () => undefined;
    let restartRenderLoop: () => void = () => undefined;
    let runtimeQuality = initialArenaQuality;
    let renderBudget = getArenaRenderBudget(runtimeQuality);
    const performanceCapture = new ArenaPerformanceCapture(renderer, initialArenaQuality, scene);
    const renderSceneSafely = () => {
      if (disposed || contextLost) return false;
      try {
        renderer.render(scene, camera);
        athleticsModeVisuals?.renderOverlay?.(renderer);
        return true;
      } catch {
        contextLost = true;
        stopRenderLoop();
        setRenderError("3D graphics paused on this device. Your game session is safe; retry or reload the game if recovery does not finish.");
        return false;
      }
    };
    const compileSceneSafely = () => {
      if (disposed || contextLost) return false;
      try {
        renderer.compile(scene, camera);
        return true;
      } catch {
        contextLost = true;
        stopRenderLoop();
        setRenderError("3D graphics paused on this device. Your game session is safe; retry or reload the game if recovery does not finish.");
        return false;
      }
    };
    const applyRuntimeQuality = (nextQuality: Exclude<ArenaQuality, "auto">) => {
      const nextConfig = getArenaQualityConfig(arenaMap, nextQuality);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, nextConfig.pixelRatio));
      renderer.setSize(mount.clientWidth, Math.max(1, mount.clientHeight));
      renderer.shadowMap.enabled = !isFps && nextConfig.shadows;
      renderer.domElement.dataset.quality = nextQuality;
      runtimeQuality = nextQuality;
      renderBudget = getArenaRenderBudget(nextQuality);
      performanceCapture.setQuality(nextQuality);
      rendererDiagnostics.update({ graphicsQuality: nextQuality });
    };
    const tryRecoverRenderer = () => {
      if (disposed) return false;
      // A manual retry may happen before the browser emits
      // webglcontextrestored. Clear the guard for one bounded attempt; the
      // safe compile/render wrappers will put it back if the context is still
      // unavailable.
      contextLost = false;
      try {
        applyRuntimeQuality("performance");
        if (!compileSceneSafely() || !renderSceneSafely()) return false;
        restartRenderLoop();
        setFallbackQuality("performance");
        setRenderError("");
        return true;
      } catch {
        contextLost = true;
        stopRenderLoop();
        setRenderError("3D graphics could not recover yet. Your game is still saved; reload the game to try again.");
        return false;
      }
    };
    rendererRuntimeRef.current = { applyQuality: applyRuntimeQuality, retry: tryRecoverRenderer };
    renderer.domElement.dataset.environmentKit = environmentKit?.id ?? "procedural-core";
    const unsubscribeAssetProgress = arenaAssetManager.subscribe((progress) => {
      renderer.domElement.dataset.assetsLoaded = String(progress.loaded);
      renderer.domElement.dataset.assetsTotal = String(progress.total);
      renderer.domElement.dataset.assetsFailed = String(progress.failed);
      renderer.domElement.dataset.assetsActive = String(progress.active);
    });
    const athleticsModeVisuals = isAthleticsMode
      ? createAthleticsModeVisuals({ scene, mode: athleticsMode, camera })
      : null;
    const battleVfx = isBattleMode ? createAthleticsBattleVfx(scene, window.matchMedia("(prefers-reduced-motion: reduce)").matches, camera) : null;
    const onWebglContextLost = (event: Event) => {
      event.preventDefault();
      battleControlRef.current?.reset();
      contextLost = true;
      stopRenderLoop();
      rendererDiagnostics.contextLost({
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        devicePixelRatio: window.devicePixelRatio,
        canvasWidth: renderer.domElement.width,
        canvasHeight: renderer.domElement.height
      });
      setRenderError("3D graphics paused while this device restores the game. Your game session is safe; retrying in performance mode.");
    };
    const onWebglContextRestored = () => {
      rendererDiagnostics.contextRestored();
      contextLost = false;
      if (!tryRecoverRenderer()) {
        setRenderError("3D graphics could not recover yet. Your game is still saved; reload the game to try again.");
      }
    };
    renderer.domElement.addEventListener("webglcontextlost", onWebglContextLost, false);
    renderer.domElement.addEventListener("webglcontextrestored", onWebglContextRestored, false);
    const autoQualityController = quality === "auto"
      ? autoQualityControllerRef.current ?? undefined
      : undefined;
    if (isFps) {
      camera.position.set(0, 0, 0);
    } else {
      camera.position.set(0, arenaMapId === "lunar_relay" ? 170 : 238, arenaMapId === "lunar_relay" ? 285 : 246);
      camera.lookAt(0, arenaMapId === "lunar_relay" ? 12 : 0, arenaMapId === "lunar_relay" ? -35 : 0);
    }

    const textureLoader = new THREE.TextureLoader();
    const loadTexture = (path: string) => {
      const url = `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`;
      const texture = textureLoader.load(url);
      texture.colorSpace = THREE.SRGBColorSpace;
      return texture;
    };

    const emptyVfxTexture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1, THREE.RGBAFormat);
    emptyVfxTexture.needsUpdate = true;
    const puffTexture = isAthleticsMode ? emptyVfxTexture : loadTexture("/assets/snowball-puff.svg");
    const vfxTextures = isAthleticsMode ? {
      muzzle: emptyVfxTexture,
      trace: emptyVfxTexture,
      spark: emptyVfxTexture,
      smoke: emptyVfxTexture,
      circle: emptyVfxTexture,
      star: emptyVfxTexture,
      magic: emptyVfxTexture,
      snow: emptyVfxTexture
    } : {
      muzzle: loadTexture("/assets/vfx/kenney/muzzle_03.png?v=2"),
      trace: loadTexture("/assets/vfx/kenney/trace_03.png?v=2"),
      spark: loadTexture("/assets/vfx/kenney/spark_03.png?v=2"),
      smoke: loadTexture("/assets/vfx/kenney/smoke_03.png"),
      circle: loadTexture("/assets/vfx/kenney/circle_03.png"),
      star: loadTexture("/assets/vfx/kenney/star_03.png?v=2"),
      magic: loadTexture("/assets/vfx/kenney/magic_03.png?v=2"),
      snow: puffTexture
    };
    const {
      floorTexture,
      stoneTexture,
      woodTexture,
      waterTexture,
      sandTexture,
      metalTexture,
      desertCitadelPbrTextures,
      materialCache,
      staticBatcher,
      collisionProxyMaterial,
      coverBoxes,
      flagMarker,
      templeRunoffArt,
      desertCitadelArt,
      desertCitadelVfx,
      athleticsUpdate
    } = isAthleticsMode
      ? buildAthleticsStadiumScene({
          scene,
          renderer,
          isFps,
          activeQuality: initialArenaQuality,
          qualityConfig,
          makeCanvasTexture,
          course: athleticsCourse,
          questionsPerLap: session?.athletics?.questionsPerLap,
          serverTime: session?.serverTime,
          debugOverlay,
          seededRandom
        })
      : buildArenaMapScene({
      scene,
      renderer,
      arenaMap,
      arenaMapId,
      session,
      arenaBounds,
      teamBaseZones,
      captureZones,
      searchRetrieveDeliveryZones,
      isIronJunction,
      isDesertCitadel,
      isTempleRunoff,
      isFps,
      isZombieMode,
      activeQuality: initialArenaQuality,
      qualityConfig,
      makeCanvasTexture,
      seededRandom,
      scaleArenaValue
    });
    const festival = isDesertCitadel && isFps ? addSkyFestival(scene,isZombieMode) : undefined;
    const assetMountAbortController = new AbortController();
    const ironJunctionAssetsPromise = !isAthleticsMode && isIronJunction
      ? mountIronJunctionImportedAssets({ scene, detail: qualityConfig.detail, isFps, signal: assetMountAbortController.signal })
      : Promise.resolve(null);
    const desertCitadelAssetsPromise = !isAthleticsMode && isDesertCitadel
      ? mountDesertCitadelImportedAssets({ scene, isFps, signal: assetMountAbortController.signal })
      : Promise.resolve(null);
    const templeRunoffAssetsPromise = !isAthleticsMode && isTempleRunoff
      ? mountTempleRunoffImportedAssets({ scene, isFps, signal: assetMountAbortController.signal })
      : Promise.resolve(null);
    const athleticsAssetsPromise = isAthleticsMode && athleticsCourse.closedLoop
      ? mountAthleticsImportedAssets({ scene, detail: qualityConfig.detail, isFps, signal: assetMountAbortController.signal })
      : Promise.resolve(null);
    const communityBackdropPromise = !isAthleticsMode && (isTempleRunoff || isDesertCitadel)
      ? mountCommunityBackdrop(scene, movementLimitX, movementLimitZ, qualityConfig.detail, isFps, assetMountAbortController.signal, isDesertCitadel ? 28 : 12)
      : Promise.resolve(null);
    const importedAssetPromises = [
      ironJunctionAssetsPromise,
      desertCitadelAssetsPromise,
      templeRunoffAssetsPromise,
      athleticsAssetsPromise,
      communityBackdropPromise
    ] as const;
    const releaseImportedAssets = () => {
      assetMountAbortController.abort();
      void Promise.allSettled(importedAssetPromises).then((results) => {
        results.forEach((result) => {
          if (result.status === "fulfilled") result.value?.dispose();
        });
        arenaAssetManager.unloadUnusedAssets();
      });
    };


    const players = session?.players.length ? session.players : currentPlayer ? [currentPlayer] : [];
    const {
      billboardSprites,
      characterFactory,
      characterManager,
      vfxPool,
      unsubscribeVfx,
      unsubscribeAnimation,
      syncPlayers
    } = createCharacterSync({
      scene,
      isFps,
      currentPlayerId: currentPlayerRef.current?.id ?? "",
      players,
      currentPlayer,
      session,
      arenaMapId,
      activeQuality: initialArenaQuality,
      loadDecalAsset: loadDecalAssetRef.current
        ? (assetId) => loadDecalAssetRef.current?.(assetId) ?? Promise.reject(new Error("Decal loader unavailable"))
        : undefined,
      vfxTextures,
      makeLabelTexture,
      serverToLocalX,
      serverToLocalZ,
      flagMarker
    });
    const publishPerformanceDataset = (profile: ArenaPerformanceSnapshot) => {
      const budget = evaluateArenaBudget({
        fps: profile.fps,
        frameMsP95: profile.frameMsP95,
        drawCalls: profile.drawCalls,
        triangles: profile.triangles,
        textureMb: profile.textureMb,
        shadowCasters: profile.shadowCasters,
        activeParticles: vfxPool.particleCount
      }, renderBudget);
      renderer.domElement.dataset.fps = String(profile.fps);
      renderer.domElement.dataset.importedCharacters = String(characterManager.getStats().imported);
      renderer.domElement.dataset.frameP95 = String(profile.frameMsP95);
      renderer.domElement.dataset.drawCalls = String(profile.drawCalls);
      renderer.domElement.dataset.triangles = String(profile.triangles);
      renderer.domElement.dataset.textures = String(profile.textures);
      if (profile.textureMb !== undefined) renderer.domElement.dataset.textureMb = String(profile.textureMb);
      renderer.domElement.dataset.geometries = String(profile.geometries);
      renderer.domElement.dataset.shadowCasters = String(profile.shadowCasters);
      if (profile.heapMb !== undefined) renderer.domElement.dataset.heapMb = String(profile.heapMb);
      renderer.domElement.dataset.longTasks = String(profile.longTasks);
      renderer.domElement.dataset.vfxActive = String(vfxPool.activeCount);
      renderer.domElement.dataset.vfxSprites = String(vfxPool.particleCount);
      renderer.domElement.dataset.vfxDropped = String(vfxPool.getStats().dropped);
      renderer.domElement.dataset.renderBudget = budget.withinBudget ? "within" : budget.violations.join(",");
      renderer.domElement.dataset.renderBudgetDrawCalls = String(renderBudget.maxDrawCalls);
      renderer.domElement.dataset.renderBudgetTriangles = String(renderBudget.maxTriangles);
      renderer.domElement.dataset.renderBudgetTextureMb = String(renderBudget.maxTextureMb);
      renderer.domElement.dataset.renderBudgetShadowCasters = String(renderBudget.maxShadowCasters);
      renderer.domElement.dataset.renderBudgetParticles = String(renderBudget.maxActiveParticles);
      if (environmentKit) renderer.domElement.dataset.environmentBudgetTextureMb = String(environmentKit.budget.targetTextureMb);
      rendererDiagnostics.update({
        currentRound: sessionRef.current?.currentRound,
        playerCount: sessionRef.current?.players.length ?? (currentPlayerRef.current ? 1 : 0),
        graphicsQuality: runtimeQuality
      });
      if (debugOverlay) setPerformanceSnapshot(profile);
      if (debugOverlay) setVfxDebugStats(vfxPool.getStats());
    };
    syncPlayersRef.current = syncPlayers;
    syncPlayers(session, currentPlayer);


    const cameraRig = new THREE.Group();
    if (isFps) {
      scene.add(cameraRig);
      cameraRig.add(camera);

      const getEquippedGearId = () => getPlayerWeaponId(currentPlayerRef.current ?? { gear: "starter_blaster" });
      let firstPersonTeam = currentPlayerRef.current?.team ?? "blue";
      let firstPersonGear = getEquippedGearId();
      let firstPersonModel = characterFactory.createFirstPersonViewModel(firstPersonTeam, firstPersonGear);
      if (isAthleticsMode) firstPersonModel.root.visible = false;
      camera.add(firstPersonModel.root);
      let firstPersonRootBaseY = firstPersonModel.root.position.y;
      let firstPersonWeaponRotation = firstPersonModel.weapon.rotation.clone();
      const fpsMuzzlePosition = new THREE.Vector3();
      const fpsMuzzleWorldPosition = new THREE.Vector3();
      const syncFpsMuzzlePosition = () => {
        camera.updateMatrixWorld(true);
        firstPersonModel.muzzle.getWorldPosition(fpsMuzzleWorldPosition);
        fpsMuzzlePosition.copy(fpsMuzzleWorldPosition);
        camera.worldToLocal(fpsMuzzlePosition);
      };
      const syncFirstPersonLoadout = () => {
        const player = currentPlayerRef.current;
        const mode = sessionRef.current?.settings.gameMode;
        firstPersonModel.root.visible = !isAthleticsMode && (!mode || canPlayerFireInMode(mode, player?.role));
        const nextTeam = player?.team ?? firstPersonTeam;
        const nextGear = getEquippedGearId();
        if (nextTeam === firstPersonTeam && nextGear === firstPersonGear) return;

        if (nextTeam !== firstPersonTeam) {
          const nextModel = characterFactory.createFirstPersonViewModel(nextTeam, nextGear);
          nextModel.root.visible = firstPersonModel.root.visible;
          firstPersonModel.root.removeFromParent();
          camera.add(nextModel.root);
          firstPersonModel = nextModel;
        } else {
          // Weapon geometry/materials are shared by the bounded equipment cache;
          // detaching the old group is the correct ownership boundary here.
          const nextWeapon = characterFactory.createFirstPersonWeapon(nextTeam, nextGear);
          firstPersonModel.weapon.removeFromParent();
          firstPersonModel.weapon = nextWeapon.weapon;
          firstPersonModel.muzzle = nextWeapon.muzzle;
          firstPersonModel.root.add(nextWeapon.weapon);
        }
        firstPersonTeam = nextTeam;
        firstPersonGear = nextGear;
        firstPersonRootBaseY = firstPersonModel.root.position.y;
        firstPersonWeaponRotation = firstPersonModel.weapon.rotation.clone();
        syncFpsMuzzlePosition();
      };

      const flashMaterial = new THREE.SpriteMaterial({
        map: vfxTextures.muzzle,
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false
      });
      const flash = new THREE.Sprite(flashMaterial);
      flash.scale.set(0.62, 0.78, 1);
      camera.add(flash);

      const muzzleRingMaterial = new THREE.MeshBasicMaterial({ color: "#9cecff", transparent: true, opacity: 0, depthTest: false, depthWrite: false });
      const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 6, 18), muzzleRingMaterial);
      camera.add(muzzleRing);

      const snowball = new THREE.Mesh(
        new THREE.SphereGeometry(0.13, 18, 12),
        new THREE.MeshStandardMaterial({ color: "#f7fcff", roughness: 0.32, emissive: "#dff6ff", emissiveIntensity: 0.18 })
      );
      snowball.visible = false;
      camera.add(snowball);

      const projectileTrail = new THREE.Group();
      const trailMaterial = new THREE.MeshBasicMaterial({ color: "#8be9ff", transparent: true, opacity: 0.42, depthWrite: false });
      for (let index = 0; index < 4; index += 1) {
        const mote = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), trailMaterial);
        mote.position.z = index * 0.18;
        mote.scale.setScalar(1 - index * 0.14);
        projectileTrail.add(mote);
      }
      projectileTrail.visible = false;
      camera.add(projectileTrail);

      const tracerMaterial = new THREE.SpriteMaterial({
        map: vfxTextures.trace,
        color: "#b9f4ff",
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const tracer = new THREE.Sprite(tracerMaterial);
      tracer.scale.set(0.09, 0.72, 1);
      tracer.visible = false;
      camera.add(tracer);

      const impactMaterial = new THREE.SpriteMaterial({ map: puffTexture, color: "#b9f4ff", transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
      const impactPuff = new THREE.Sprite(impactMaterial);
      impactPuff.scale.set(0.8, 0.8, 1);
      camera.add(impactPuff);

      let flashUntil = 0;
      let snowballLaunchAt = 0;
      let verticalVelocity = 0;
      let jumpQueuedAt = 0;
      let lastGroundedAt = performance.now();
      const jumpBufferMs = 150;
      const coyoteTimeMs = 110;
      let lastEmptyFireRequestAt = 0;
      let lastLocalFireAt = 0;
      let lastCooldownFxAt = 0;
      let lastFootstepVfxAt = 0;
      let activeZoomLevel = 0;
      let hadPointerLock = false;
      let cooldownTimeout: number | undefined;
      const pendingFireTimers = new Set<number>();
      let wasGrounded = true;
      let landedAt = 0;
      let cameraVisualY = playerPosition.y;
      let fireHeld = false;
      let questionHoldPosition: THREE.Vector3 | null = null;
      let previousControlsDisabled = controlsDisabledRef.current;
      let previousBattleStunned = false;
      let stopBattleHum: (() => void) | undefined;
      let lastBattleProgress = -1;
      const battleInput = new AthleticsBattleInput({
        canCharge: () => isBattleMode && !contextLost && !controlsDisabledRef.current && !inputPausedRef.current
          && sessionRef.current?.status === "active" && sessionRef.current?.athletics?.status === "running"
          && !currentPlayerRef.current?.athletics?.battleStudyPosition
          && (currentPlayerRef.current?.energy ?? 0) >= sanitizeAthleticsBattleEnergyCost(sessionRef.current?.settings.athleticsBattleEnergyCost)
          && Boolean(onBattleActionRef.current),
        send: (action, chargeId) => onBattleActionRef.current?.(action, { ...localToServerPosition(playerPosition, yaw), pitch }, chargeId) ?? Promise.resolve(false),
        progress: (progress) => {
          const quantized = progress === null ? -1 : Math.round(progress * 60);
          if (quantized === lastBattleProgress) return;
          lastBattleProgress = quantized;
          setBattleChargeProgress(progress);
        },
        charging: (active) => {
          stopBattleHum?.();
          stopBattleHum = active ? gameAudio.startBattleCharge() : undefined;
        }
      });
      battleControlRef.current = battleInput;
      jumpControlRef.current = () => {
        if (controlsDisabledRef.current || inputPausedRef.current) return;
        if (isAthleticsMode && (currentPlayerRef.current?.energy ?? 0) < ATHLETICS_JUMP_ENERGY_COST) return;
        jumpQueuedAt = performance.now();
      };
      questionControlRef.current = () => {
        if (controlsDisabledRef.current || inputPausedRef.current || !isAthleticsMode) return;
        const grounded = wasGrounded && !isJumping;
        if (grounded) questionHoldPosition = playerPosition.clone();
        onOpenQuestionRef.current?.(grounded);
      };
      const hasHeavyGun = () => getEquippedGearId() === "power_blaster";
      const hasZoomGear = () => hasHeavyGun() || getGearZoomFovMultiplier(getEquippedGearId()) < 1;
      const hasAutoFireGear = () => isGearAutoFireEnabled(getEquippedGearId());
      const setZoomLevel = (nextLevel: number) => {
        const maxLevel = hasHeavyGun() ? 2 : hasZoomGear() ? 1 : 0;
        const next = Math.max(0, Math.min(maxLevel, nextLevel));
        if (activeZoomLevel === next) return;
        activeZoomLevel = next;
        renderer.domElement.dataset.zoomLevel = String(next);
        setZoomLevelState(next);
        setZoomPulse((value) => value + 1);
        if (hasHeavyGun()) gameAudio.playEvent("heavy_scope");
        else gameAudio.play(next > 0 ? "zoom_in" : "zoom_out");
      };
      zoomControlRef.current = () => {
        if (controlsDisabledRef.current || inputPausedRef.current || !hasHeavyGun()) return;
        setZoomLevel(cycleHeavyGunZoom(activeZoomLevel));
      };
      const fire = () => {
        if (controlsDisabledRef.current || inputPausedRef.current || !onFireRef.current) return;
        gameAudio.warm();
        const currentTime = performance.now();
        if (isAthleticsMode) {
          if (athleticsHudRef.current?.role !== "hunter") return;
          if (currentTime - lastLocalFireAt < HUNTER_PROJECTILE_COOLDOWN_MS) {
            if (currentTime - lastCooldownFxAt > 280) {
              lastCooldownFxAt = currentTime;
              gameAudio.playEvent("cooldown_tick");
            }
            return;
          }
          lastLocalFireAt = currentTime;
          const launchPosition = {
            ...localToServerPosition(playerPosition, yaw),
            pitch,
            scoped: false,
            zoomLevel: 0
          };
          setHitPulse((value) => value + 1);
          gameAudio.playEvent("weapon_fire_basic");
          onFireRef.current(launchPosition);
          return;
        }
        const equippedGearId = getEquippedGearId();
        if (currentTime - lastLocalFireAt < getGearFireCooldownMs(equippedGearId)) {
          if (currentTime - lastCooldownFxAt > 280) {
            lastCooldownFxAt = currentTime;
            if (equippedGearId === "quick_blaster") gameAudio.playEvent("cooldown_tick");
          }
          return;
        }
        const launchPosition = {
          ...localToServerPosition(playerPosition, yaw),
          pitch,
          scoped: activeZoomLevel > 0,
          zoomLevel: activeZoomLevel
        };
        const authoritativeSnowballs = currentPlayerRef.current?.snowballs;
        const availableSnowballs = isFiniteNumber(authoritativeSnowballs)
          ? Math.floor(authoritativeSnowballs) - pendingShotsRef.current
          : Number.POSITIVE_INFINITY;
        if (availableSnowballs <= 0) {
          if (currentTime - lastEmptyFireRequestAt > 350) {
            lastEmptyFireRequestAt = currentTime;
            gameAudio.play("empty_fire");
            onFireRef.current(launchPosition);
          }
          return;
        }
        lastLocalFireAt = currentTime;
        const cooldownMs = getGearFireCooldownMs(equippedGearId);
        setWeaponCooldown({ startedAt: currentTime, durationMs: cooldownMs });
        if (cooldownTimeout) window.clearTimeout(cooldownTimeout);
        cooldownTimeout = window.setTimeout(() => {
          setWeaponCooldown(null);
          if (equippedGearId !== "quick_blaster") gameAudio.playEvent("cooldown_ready");
        }, cooldownMs);
        pendingShotsRef.current += 1;
        flashUntil = performance.now() + 95;
        snowballLaunchAt = currentTime;
        vfxPool.emit({
          kind: getArenaWeaponVfxKind(equippedGearId),
          x: fpsMuzzleWorldPosition.x,
          y: fpsMuzzleWorldPosition.y,
          z: fpsMuzzleWorldPosition.z,
          team: currentPlayerRef.current?.team ?? "blue",
          local: true
        });
        flash.material.opacity = 1;
        muzzleRingMaterial.opacity = 0.88;
        muzzleRing.scale.setScalar(0.72);
        snowball.visible = true;
        projectileTrail.visible = true;
        impactMaterial.opacity = 0;
        setHitPulse((value) => value + 1);
        if (equippedGearId === "power_blaster") {
          gameAudio.playEvent("weapon_fire_heavy_local");
        }
        else gameAudio.playEvent(equippedGearId === "quick_blaster" ? "weapon_fire_quick" : "weapon_fire_basic");
        const fireDispatchTimer = window.setTimeout(() => {
          pendingFireTimers.delete(fireDispatchTimer);
          if (disposed) return;
          if (readGamePreferences().vibrationEnabled) {
            navigator.vibrate?.(18);
          }
          onFireRef.current?.(launchPosition);
        }, 0);
        pendingFireTimers.add(fireDispatchTimer);
      };
      fireControlRef.current = fire;
      interactControlRef.current = () => {
        if (controlsDisabledRef.current || inputPausedRef.current) return;
        onInteractRef.current?.(localToServerPosition(playerPosition, yaw));
      };

      const keys = new Set<string>();
      const lookKeys = new Set<string>();
      let touchLookPointerId: number | null = null;
      let touchLookX = 0;
      let touchLookY = 0;
      let touchLookStartX = 0;
      let touchLookStartY = 0;
      let touchLookStartedAt = 0;
      let touchLookDistance = 0;
      const gamepadMove = { forward: 0, right: 0 };
      let gamepadFireWasPressed = false;
      let gamepadInteractWasPressed = false;
      const applyGamepadInput = (delta: number) => {
        if (!gamepadEnabledRef.current || controlsDisabledRef.current || inputPausedRef.current || !navigator.getGamepads) {
          battleInput.setHeld("gamepad", false, true);
          gamepadMove.forward = 0;
          gamepadMove.right = 0;
          gamepadFireWasPressed = false;
          gamepadInteractWasPressed = false;
          return;
        }
        const gamepad = Array.from(navigator.getGamepads()).find((item) => item?.connected && item.mapping === "standard");
        if (!gamepad) {
          battleInput.setHeld("gamepad", false, true);
          gamepadMove.forward = 0;
          gamepadMove.right = 0;
          gamepadFireWasPressed = false;
          gamepadInteractWasPressed = false;
          return;
        }
        const left = radialStick(gamepad.axes[0], gamepad.axes[1]);
        const look = gamepadLookDelta(gamepad.axes[2] ?? 0, gamepad.axes[3] ?? 0, delta, lookSensitivityRef.current);
        gamepadMove.forward = -left.y;
        gamepadMove.right = left.x;
        yaw += look.yaw;
        pitch = clamp(pitch + look.pitch, ARENA_MIN_AIM_PITCH, ARENA_MAX_AIM_PITCH);
        const firePressed = Boolean(gamepad.buttons[7]?.pressed || gamepad.buttons[0]?.pressed);
        const interactPressed = Boolean(gamepad.buttons[2]?.pressed);
        if (isBattleMode) battleInput.setHeld("gamepad", firePressed);
        else if (firePressed && !gamepadFireWasPressed) fire();
        if (interactPressed && !gamepadInteractWasPressed) onInteractRef.current?.(localToServerPosition(playerPosition, yaw));
        gamepadFireWasPressed = firePressed;
        gamepadInteractWasPressed = interactPressed;
      };
      const onKeyDown = (event: KeyboardEvent) => {
        if (controlsDisabledRef.current || inputPausedRef.current) return;
        // Native button activation belongs to the focused control. In
        // particular, Space on the blast button must not also queue a jump.
        if ((event.code === "Space" || event.key === " " || event.key === "Enter")
          && event.target instanceof Element && event.target.closest("button, [role='button']")) return;
        if (isBattleMode && athleticsHudRef.current?.role === "hunter" && (event.code === "KeyG" || event.key.toLowerCase() === "g")) {
          if (!event.repeat) fire();
          event.preventDefault();
          return;
        }
        if (isFireKeyboardEvent(event)) {
          if (isBattleMode) {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            event.preventDefault();
            if (event.repeat) return;
            gameAudio.warm();
            battleInput.setHeld("keyboard", true);
            return;
          }
          if (hasAutoFireGear()) fireHeld = true;
          fire();
          event.preventDefault();
          return;
        }
        if (event.code === "KeyE" || event.key.toLowerCase() === "e") {
          onInteractRef.current?.(localToServerPosition(playerPosition, yaw));
          event.preventDefault();
          return;
        }
        const code = movementCode(event);
        if (code) {
          if (code === "Space" && !keys.has("Space")) jumpQueuedAt = performance.now();
          keys.add(code);
          event.preventDefault();
          return;
        }
        if (isScopeKeyboardEvent(event) && hasHeavyGun()) {
          // Keyboard repeat must not spin through every scope level while C is held.
          setZoomLevel(cycleHeavyGunZoom(activeZoomLevel));
          event.preventDefault();
          return;
        }
        const look = lookCode(event);
        if (look) {
          lookKeys.add(look);
          event.preventDefault();
        }
      };
      const onKeyUp = (event: KeyboardEvent) => {
        if (isFireKeyboardEvent(event)) { fireHeld = false; battleInput.setHeld("keyboard", false); }
        const code = movementCode(event);
        if (code) keys.delete(code);
        const look = lookCode(event);
        if (look) lookKeys.delete(look);
      };
      const pointerLook = new PointerLookController(renderer.domElement, {
        read: () => ({ yaw, pitch }), write: (state) => { yaw = state.yaw; pitch = state.pitch; },
        enabled: () => !controlsDisabledRef.current && !inputPausedRef.current,
        sensitivity: () => lookSensitivityRef.current,
        minPitch: ARENA_MIN_AIM_PITCH, maxPitch: ARENA_MAX_AIM_PITCH,
        dragFallback: athleticsMode === "zeus"
      });
      const onPointerLockChange = () => {
        const locked = document.pointerLockElement === renderer.domElement;
        setIsPointerLocked(locked);
        if (locked) hadPointerLock = true;
        else if (hadPointerLock) {
          hadPointerLock = false;
          setZoomLevel(0);
          battleInput.reset();
        }
      };
      let pointerLockUnavailable = false;
      const onPointerLockError = () => {
        setIsPointerLocked(false);
        if (athleticsMode === "zeus") {
          pointerLockUnavailable = true;
          renderer.domElement.dataset.lookControl = "drag";
        }
      };
      const onPointerDown = (event: PointerEvent) => {
        if (controlsDisabledRef.current || inputPausedRef.current) return;
        gameAudio.warm();
        renderer.domElement.focus();
        if (event.pointerType === "touch") {
          touchLookPointerId = event.pointerId;
          touchLookX = event.clientX;
          touchLookY = event.clientY;
          touchLookStartX = event.clientX;
          touchLookStartY = event.clientY;
          touchLookStartedAt = performance.now();
          touchLookDistance = 0;
          try {
            renderer.domElement.setPointerCapture(event.pointerId);
          } catch {
            // Window-level tracking keeps touch-look working when capture is unavailable.
          }
          event.preventDefault();
          return;
        }
        if (isBattleMode && event.button === 0) battleInput.setHeld(getAthleticsBattlePointerSource(event.pointerId), true);
        if (document.pointerLockElement !== renderer.domElement) {
          if (athleticsMode === "zeus" && pointerLockUnavailable) return;
          void renderer.domElement.requestPointerLock().catch(onPointerLockError);
          return;
        }
        const action = resolveCombatPointerAction({ button: event.button, buttons: event.buttons });
        if (action === "scope") {
          event.preventDefault();
          setZoomLevel(hasHeavyGun() ? cycleHeavyGunZoom(activeZoomLevel) : 1);
          return;
        }
        if (action !== "fire") return;
        if (isBattleMode) return;
        if (hasAutoFireGear()) fireHeld = true;
        fire();
      };
      const onPointerUp = (event: PointerEvent) => {
        if (event.button === 2 && !hasHeavyGun()) setZoomLevel(0);
        if (event.button === 0) fireHeld = false;
        if (event.button === 0) battleInput.setHeld(getAthleticsBattlePointerSource(event.pointerId), false);
      };
      const onTouchPointerMove = (event: PointerEvent) => {
        if (event.pointerType !== "touch" || event.pointerId !== touchLookPointerId) return;
        if (controlsDisabledRef.current || inputPausedRef.current) return;
        yaw -= (event.clientX - touchLookX) * TOUCH_LOOK_SENSITIVITY * lookSensitivityRef.current;
        pitch = clamp(
          pitch - (event.clientY - touchLookY) * TOUCH_LOOK_SENSITIVITY * lookSensitivityRef.current,
          ARENA_MIN_AIM_PITCH,
          ARENA_MAX_AIM_PITCH
        );
        touchLookDistance = Math.max(touchLookDistance, Math.hypot(event.clientX - touchLookStartX, event.clientY - touchLookStartY));
        touchLookX = event.clientX;
        touchLookY = event.clientY;
        event.preventDefault();
      };
      const finishTouchPointer = (event: PointerEvent) => {
        if (event.pointerType !== "touch" || event.pointerId !== touchLookPointerId) return;
        if (!isBattleMode && shouldFireFromTouchGesture({ distance: touchLookDistance, durationMs: performance.now() - touchLookStartedAt })) fire();
        touchLookPointerId = null;
      };
      const onTouchPointerCancel = (event: PointerEvent) => {
        battleInput.setHeld(getAthleticsBattlePointerSource(event.pointerId), false, true);
        if (event.pointerId === touchLookPointerId) touchLookPointerId = null;
      };
      const onContextMenu = (event: MouseEvent) => event.preventDefault();
      const clearKeys = () => {
        battleInput.reset();
        keys.clear();
        lookKeys.clear();
        setZoomLevel(0);
        fireHeld = false;
        touchCrouchRef.current = false;
        setTouchCrouchEnabled(false);
      };
      const cleanupControls = attachArenaInputListeners({
        rendererElement: renderer.domElement,
        onKeyDown,
        onKeyUp,
        onBlur: clearKeys,
        onPointerLockChange,
        onPointerLockError,
        onPointerDown,
        onPointerUp,
        onTouchPointerMove,
        onTouchPointerUp: finishTouchPointer,
        onTouchPointerCancel,
        onContextMenu
      });
      const onVisibilityChange = () => { if (document.hidden) clearKeys(); };
      document.addEventListener("visibilitychange", onVisibilityChange);

      const updateCamera = (delta = 0) => {
        cameraVisualY = wasGrounded
          ? smoothFpsGroundedCameraY(cameraVisualY, playerPosition.y, delta)
          : playerPosition.y;
        cameraRig.position.set(playerPosition.x, cameraVisualY, playerPosition.z);
        camera.rotation.set(pitch, yaw, 0, "YXZ");
        renderer.domElement.dataset.playerX = playerPosition.x.toFixed(3);
        renderer.domElement.dataset.playerY = playerPosition.y.toFixed(3);
        renderer.domElement.dataset.playerZ = playerPosition.z.toFixed(3);
        renderer.domElement.dataset.playerFacing = yaw.toFixed(5);
      };
      updateCamera();

      let lastMoveEmitAt = 0;
      let lastMiniMapAt = 0;
      let lastDebugStatsAt = 0;
      let isCrouching = false;
      let isJumping = false;
      let movementIntent = false;
      let jumpStarted = false;
      let lastZeusStopAttemptCycle: number | undefined;
      let previousFloorEyeHeight = FPS_STANDING_EYE_HEIGHT;
      let performanceWindowAt = performance.now();
      let lastSentPosition = {
        ...localToServerPosition(playerPosition, yaw),
        crouching: isCrouching,
        jumping: isJumping
      };
      const resetGameplayState = () => {
        if (disposed) return;
        battleInput.reset();
        const player = currentPlayerRef.current;
        const spawn = isAthleticsMode
          ? getAthleticsStartPosition(0, Math.max(1, sessionRef.current?.players.length ?? 1))
          : player ? getTeamSpawnForMap(arenaMapId, player.team) : getTeamSpawnForMap(arenaMapId, "blue");
        const nextX = isFiniteNumber(player?.x) ? serverToLocalX(player.x) : spawn.x;
        const nextZ = isFiniteNumber(player?.z) ? serverToLocalZ(player.z) : spawn.z;
        const nextY = isFiniteNumber(player?.y)
          ? player.y
          : spawn.y ?? (isAthleticsMode ? 0 : getArenaGroundHeight(arenaMapId, nextX, nextZ) + FPS_STANDING_EYE_HEIGHT);
        playerPosition.set(nextX, nextY, nextZ);
        yaw = isFiniteNumber(player?.facing) ? player.facing : spawn.facing;
        pitch = -0.12;
        verticalVelocity = 0;
        jumpQueuedAt = 0;
        lastGroundedAt = performance.now();
        lastLocalFireAt = 0;
        lastEmptyFireRequestAt = 0;
        lastCooldownFxAt = 0;
        lastFootstepVfxAt = 0;
        activeZoomLevel = 0;
        flashUntil = 0;
        snowballLaunchAt = 0;
        landedAt = 0;
        cameraVisualY = playerPosition.y;
        fireHeld = false;
        questionHoldPosition = null;
        wasGrounded = true;
        isCrouching = false;
        isJumping = false;
        movementIntent = false;
        jumpStarted = false;
        lastZeusStopAttemptCycle = undefined;
        touchMoveRef.current = { forward: 0, right: 0 };
        previousFloorEyeHeight = FPS_STANDING_EYE_HEIGHT;
        previousControlsDisabled = controlsDisabledRef.current;
        previousBattleStunned = false;
        lastMoveEmitAt = 0;
        lastMiniMapAt = 0;
        keys.clear();
        lookKeys.clear();
        gamepadMove.forward = 0;
        gamepadMove.right = 0;
        gamepadFireWasPressed = false;
        gamepadInteractWasPressed = false;
        touchLookPointerId = null;
        touchLookDistance = 0;
        touchCrouchRef.current = false;
        setTouchCrouchEnabled(false);
        if (cooldownTimeout) window.clearTimeout(cooldownTimeout);
        cooldownTimeout = undefined;
        pendingFireTimers.forEach((timer) => window.clearTimeout(timer));
        pendingFireTimers.clear();
        pendingShotsRef.current = 0;
        setZoomLevel(0);
        setZoomLevelState(0);
        setWeaponCooldown(null);
        setHitPulse(0);
        flash.material.opacity = 0;
        muzzleRingMaterial.opacity = 0;
        snowball.visible = false;
        projectileTrail.visible = false;
        tracer.visible = false;
        impactMaterial.opacity = 0;
        vfxPool.reset();
        syncPlayersRef.current(sessionRef.current, player);
        syncFirstPersonLoadout();
        updateCamera();
        syncFpsMuzzlePosition();
        lastSentPosition = {
          ...localToServerPosition(playerPosition, yaw),
          crouching: false,
          jumping: false
        };
        setMiniMapPosition(localToServerPosition(playerPosition, yaw));
      };
      roundResetRef.current = resetGameplayState;
      const forwardVector = new THREE.Vector3();
      const rightVector = new THREE.Vector3();
      const movementVector = new THREE.Vector3();
      const nextPosition = new THREE.Vector3();
      const axisPosition = new THREE.Vector3();
        const bodyBox = new THREE.Box3();
        const bodyMin = new THREE.Vector3();
        const bodyMax = new THREE.Vector3();
      const collisionSources = isAthleticsMode
        ? getAthleticsObstacles(Date.now(), athleticsCourse)
        : arenaMap.blocks.filter((block) => block.collides);
      const levelDebugEnabled = import.meta.env.DEV
        && ["1", "true"].includes(
          new URLSearchParams(window.location.search).get("debugArenaLevels")
          ?? new URLSearchParams(window.location.search).get("debugTempleLevels")
          ?? ""
        );
      let lastLevelDebugAt = 0;
      let lastColliderName = "none";
      const maybeEmitPosition = (currentTime: number, serverNowMs: number) => {
        if (controlsDisabledRef.current || inputPausedRef.current) return;
        const zeus = athleticsMode === "zeus" ? sessionRef.current?.athletics?.zeus : undefined;
        const zeusInputActive = athleticsMode === "zeus" && (movementIntent || jumpStarted);
        const zeusStopAttempt = zeusInputActive && zeus?.cycleIndex !== undefined
          && zeus.cycleIndex !== lastZeusStopAttemptCycle && isZeusStopEnforced(zeus, serverNowMs);
        if (currentTime - lastMoveEmitAt < 180 && !zeusStopAttempt) return;
        const nextPosition = {
          ...localToServerPosition(playerPosition, yaw),
          crouching: isCrouching,
          jumping: isJumping,
          ...(zeus ? { movementIntent, jumpStarted, zeusPhase: getZeusLight(zeus, serverNowMs), zeusCycleIndex: zeus.cycleIndex } : {})
        };
        const moved = Math.hypot(nextPosition.x - lastSentPosition.x, nextPosition.z - lastSentPosition.z);
        const movedVertically = Math.abs(Number(nextPosition.y) - Number(lastSentPosition.y));
        const headingDelta = nextPosition.facing - lastSentPosition.facing;
        const turned = Math.abs(Math.atan2(Math.sin(headingDelta), Math.cos(headingDelta)));
        const postureChanged = nextPosition.crouching !== lastSentPosition.crouching
          || nextPosition.jumping !== lastSentPosition.jumping;
        // Continue confirming a stationary Athletics landing so server-side
        // movement clamping can settle onto it or complete fall recovery.
        const athleticsHeartbeat = isAthleticsMode && currentTime - lastMoveEmitAt >= 750;
        if (moved < 0.3 && movedVertically < 0.12 && turned < 0.08 && !postureChanged && !athleticsHeartbeat && !zeusInputActive) return;
        lastMoveEmitAt = currentTime;
        lastSentPosition = nextPosition;
        if (zeusStopAttempt) lastZeusStopAttemptCycle = zeus?.cycleIndex;
        onMoveRef.current?.(nextPosition);
        jumpStarted = false;
      };

      const canOccupy = (next: THREE.Vector3, floorEyeHeight: number) => {
        const verticalBounds = getFpsBodyVerticalBounds(next.y, floorEyeHeight);
        bodyMin.set(next.x - PLAYER_RADIUS, verticalBounds.minY, next.z - PLAYER_RADIUS);
        bodyMax.set(next.x + PLAYER_RADIUS, verticalBounds.maxY, next.z + PLAYER_RADIUS);
        bodyBox.set(bodyMin, bodyMax);
        const blockingIndex = findFpsBlockingSurfaceIndex(coverBoxes, collisionSources, bodyBox, verticalBounds);
        lastColliderName = blockingIndex >= 0 ? collisionSources[blockingIndex]?.id ?? "unknown" : "none";
        return blockingIndex < 0;
      };
      const resolveSurfaceGroundY = (
        x: number,
        z: number,
        eyeY: number,
        floorEyeHeight: number
      ) => {
        const mappedGroundY = isAthleticsMode
          ? 0
          : getArenaGroundHeightForPlayer(
            arenaMapId,
            x,
            z,
            eyeY,
            floorEyeHeight
          );
        if (verticalVelocity > 0) return mappedGroundY;
        const footY = eyeY - floorEyeHeight;
        const supportY = findFpsGroundSupportY(
          coverBoxes, collisionSources, x, z, PLAYER_RADIUS, footY,
          wasGrounded && verticalVelocity === 0
        );
        return supportY === undefined ? mappedGroundY : Math.max(mappedGroundY, supportY);
      };

      const getActiveChaosEventModifiers = (nowMs: number) => {
        const event = sessionRef.current?.athletics?.chaos?.currentEvent;
        return event && nowMs < Date.parse(event.expiresAt) ? getChaosEventModifiers(event) : undefined;
      };
      const isStationaryAthleticsHunter = () => isAthleticsMode && athleticsHudRef.current?.role === "hunter";

      const fpsLoop = createArenaRenderLoop(({ delta, currentTime, elapsed }) => {
        if (contextLost || disposed) {
          stopRenderLoop();
          return;
        }
        syncFirstPersonLoadout();
        const pausedAt = sessionRef.current?.controlState === "teacher_paused" ? sessionRef.current.teacherPausedAt : undefined;
        const authoritativeNowMs = pausedAt ? Date.parse(pausedAt) : Date.now() + zeusClockOffsetRef.current;
        performanceCapture.frame(currentTime);
        // Put target/body previews downrange on the aim line. The former close,
        // side-offset point made them read like HUD clutter beside the weapon.
        debugVfxPositionRef.current = {
          x: playerPosition.x - Math.sin(yaw) * 4.2,
          y: playerPosition.y - FPS_STANDING_EYE_HEIGHT + 0.08,
          z: playerPosition.z - Math.cos(yaw) * 4.2
        };
        vfxPool.setViewPosition(playerPosition);
        vfxPool.update(currentTime);
        const platformCarry = athleticsUpdate?.(elapsed, playerPosition, wasGrounded, authoritativeNowMs, previousFloorEyeHeight);
        if (isAthleticsMode && platformCarry && !inputPausedRef.current && !controlsDisabledRef.current) {
          playerPosition.x += platformCarry.x;
          playerPosition.y += platformCarry.y;
          playerPosition.z += platformCarry.z;
        }
        desertCitadelVfx?.update(elapsed);
        festival?.(elapsed);
        templeRunoffArt?.update(elapsed);
        if (currentTime - performanceWindowAt >= 1000) {
          const profile = performanceCapture.snapshot(currentTime);
          const adjustment = autoQualityController?.update(profile, currentTime);
          if (adjustment) {
            if (adjustment.direction === "lower" && !autoQualityNoticeShownRef.current) {
              autoQualityNoticeShownRef.current = true;
              setAutoQualityNotice(true);
            }
            setAutoResolvedQuality(adjustment.quality);
          }
          publishPerformanceDataset(profile);
          performanceWindowAt = currentTime;
        }
        const battleStunned = isBattleMode && isServerDeadlineActive(currentPlayerRef.current?.athletics?.battleStunnedUntil, authoritativeNowMs);
        const controlsLocked = controlsDisabledRef.current || battleStunned;
        const chaosEventModifiers = getActiveChaosEventModifiers(authoritativeNowMs);
        if (controlsLocked) {
          verticalVelocity = 0;
          jumpQueuedAt = 0;
          keys.clear();
          const followedPlayer = currentPlayerRef.current;
          if (isFiniteNumber(followedPlayer?.x) && isFiniteNumber(followedPlayer?.z)) {
            playerPosition.x += (serverToLocalX(followedPlayer.x) - playerPosition.x) * 0.24;
            playerPosition.z += (serverToLocalZ(followedPlayer.z) - playerPosition.z) * 0.24;
            const followedEyeY = isFiniteNumber(followedPlayer.y)
              ? followedPlayer.y
              : (isAthleticsMode ? 0 : getArenaGroundHeight(arenaMapId, followedPlayer.x, followedPlayer.z)) + FPS_STANDING_EYE_HEIGHT;
            playerPosition.y += (followedEyeY - playerPosition.y) * 0.24;
            if (isFiniteNumber(followedPlayer.facing)) yaw = followedPlayer.facing;
          }
        } else if (previousControlsDisabled) {
          // A recovery completion can teleport the authoritative player while
          // the same renderer instance remains mounted. Snap the local camera
          // to that safe landing before accepting retry input.
          const followedPlayer = currentPlayerRef.current;
          if (isFiniteNumber(followedPlayer?.x) && isFiniteNumber(followedPlayer?.z)) {
            playerPosition.x = serverToLocalX(followedPlayer.x);
            playerPosition.z = serverToLocalZ(followedPlayer.z);
            playerPosition.y = isFiniteNumber(followedPlayer.y)
              ? followedPlayer.y
              : (isAthleticsMode ? 0 : getArenaGroundHeight(arenaMapId, followedPlayer.x, followedPlayer.z)) + FPS_STANDING_EYE_HEIGHT;
            if (isFiniteNumber(followedPlayer.facing)) yaw = followedPlayer.facing;
            verticalVelocity = 0;
            jumpQueuedAt = 0;
            wasGrounded = !previousBattleStunned || followedPlayer.jumping !== true;
            isJumping = !wasGrounded;
            questionHoldPosition = null;
          }
        }
        previousControlsDisabled = controlsLocked;
        previousBattleStunned = battleStunned;
        const horizontalLook = Number(lookKeys.has("ArrowLeft")) - Number(lookKeys.has("ArrowRight"));
        const verticalLook = Number(lookKeys.has("ArrowUp")) - Number(lookKeys.has("ArrowDown"));
        yaw += horizontalLook * KEYBOARD_LOOK_SPEED * delta;
        pitch = clamp(
          pitch + verticalLook * KEYBOARD_LOOK_SPEED * delta,
          ARENA_MIN_AIM_PITCH,
          ARENA_MAX_AIM_PITCH
        );
        if (inputPausedRef.current) {
          keys.clear();
          lookKeys.clear();
          if (activeZoomLevel > 0) setZoomLevel(0);
          if (isAthleticsMode
            && !questionHoldPosition
            && wasGrounded
            && currentPlayerRef.current?.athletics?.recoveryActive !== true) {
            questionHoldPosition = playerPosition.clone();
          }
        } else {
          questionHoldPosition = null;
        }
        applyGamepadInput(delta);
        const crouching = battleStunned ? currentPlayerRef.current?.crouching === true : resolveCrouching({
          shiftPressed: keys.has("Shift"),
          touchCrouch: touchCrouchRef.current
        });
        const floorEyeHeight = crouching ? FPS_CROUCH_EYE_HEIGHT : FPS_STANDING_EYE_HEIGHT;
        if (floorEyeHeight !== previousFloorEyeHeight) {
          playerPosition.y += floorEyeHeight - previousFloorEyeHeight;
          previousFloorEyeHeight = floorEyeHeight;
        }
        isCrouching = crouching;
        let surfaceGroundY = resolveSurfaceGroundY(
          playerPosition.x,
          playerPosition.z,
          playerPosition.y,
          floorEyeHeight
        );
        let groundEyeY = surfaceGroundY + floorEyeHeight;
        const currentLevel = isAthleticsMode ? "skyline_adventure_park" : getArenaLevelLabel(arenaMapId, surfaceGroundY);
        const currentNavRegion = isAthleticsMode ? "stadium_loop:skyline_adventure_park" : `${arenaMapId}:${currentLevel}`;
        renderer.domElement.dataset.playerGroundY = surfaceGroundY.toFixed(3);
        renderer.domElement.dataset.detectedFloor = surfaceGroundY.toFixed(3);
        renderer.domElement.dataset.currentNavRegion = currentNavRegion;
        renderer.domElement.dataset.colliderName = lastColliderName;
        renderer.domElement.dataset.currentLevel = currentLevel;
        if (levelDebugEnabled) {
          renderer.domElement.dataset.playerX = playerPosition.x.toFixed(3);
          renderer.domElement.dataset.playerY = playerPosition.y.toFixed(3);
          renderer.domElement.dataset.playerZ = playerPosition.z.toFixed(3);
        }
        if (levelDebugEnabled && currentTime - lastLevelDebugAt >= 1000) {
          console.debug("[Arena level diagnostics]", {
            playerPosition: {
              x: Number(playerPosition.x.toFixed(2)),
              y: Number(playerPosition.y.toFixed(2)),
              z: Number(playerPosition.z.toFixed(2))
            },
            playerGroundY: surfaceGroundY,
            detectedFloor: surfaceGroundY,
            currentNavRegion,
            colliderName: lastColliderName,
            currentLevel
          });
          lastLevelDebugAt = currentTime;
        }
        const grounded = playerPosition.y <= groundEyeY + 0.02 && Math.abs(verticalVelocity) < 0.01;
        if (grounded) lastGroundedAt = currentTime;
        const bufferedJump = hasBufferedJump(jumpQueuedAt, currentTime, grounded, jumpBufferMs);
        const canUseCoyoteTime = grounded || currentTime - lastGroundedAt <= coyoteTimeMs;
        if (bufferedJump && canUseCoyoteTime && !crouching) {
          const jumpHeightScale = getAthleticsJumpVelocityMultiplier({
            jumpBoostUntil: currentPlayerRef.current?.athletics?.jumpBoostUntil,
            chaosJumpHeightCap: chaosEventModifiers?.jumpHeightCap,
            nowMs: authoritativeNowMs
          });
          verticalVelocity = FPS_JUMP_VELOCITY * jumpHeightScale;
          jumpStarted = true;
          jumpQueuedAt = 0;
          emitArenaAnimation({ kind: "jump", playerId: currentPlayerRef.current?.id ?? "", team: currentPlayerRef.current?.team ?? "blue" });
          gameAudio.play("jump");
        }
        if (jumpQueuedAt > 0 && currentTime - jumpQueuedAt > jumpBufferMs) jumpQueuedAt = 0;
        if (!battleStunned) {
          const previousFootY = playerPosition.y - floorEyeHeight;
          verticalVelocity -= FPS_JUMP_GRAVITY * delta;
          playerPosition.y += verticalVelocity * delta;
          if (verticalVelocity <= 0) {
            const supportY = findFpsSupportSurfaceY(
              coverBoxes,
              playerPosition.x,
              playerPosition.z,
              PLAYER_RADIUS,
              previousFootY,
              playerPosition.y - floorEyeHeight
            );
            if (supportY !== undefined && supportY > surfaceGroundY) {
              surfaceGroundY = supportY;
              groundEyeY = supportY + floorEyeHeight;
            }
          }
          if (playerPosition.y < groundEyeY) {
            playerPosition.y = groundEyeY;
            verticalVelocity = 0;
            if (!wasGrounded) {
              landedAt = currentTime;
              emitArenaAnimation({ kind: "land", playerId: currentPlayerRef.current?.id ?? "", team: currentPlayerRef.current?.team ?? "blue" });
              gameAudio.play("land");
            }
            wasGrounded = true;
          } else if (crouching && verticalVelocity === 0) {
            playerPosition.y += (groundEyeY - playerPosition.y) * 0.18;
          } else {
            wasGrounded = false;
          }
          isJumping = !wasGrounded;
        }

        const activePlayer = currentPlayerRef.current;
        const currentAthleticsPlayer = activePlayer?.athletics;
        const gearSpeedMultiplier = getPlayerMoveSpeedMultiplier(activePlayer ?? { gear: "starter_blaster" });
        const isZombieHuman = session?.settings.gameMode === "zombie" && activePlayer?.role !== "zombie";
        const hasMovementEnergy = isAthleticsMode || isZombieHuman
          ? (activePlayer?.energy ?? 0) > 0
          : true;
        const movementAudioMode: MovementAudioMode = crouching ? "crouch" : "run";
        const moveSpeed = resolveMovementSpeed({ crouching, hasMovementEnergy, gearSpeedMultiplier })
          * getAthleticsDashMultiplier(currentAthleticsPlayer?.dashUntil, authoritativeNowMs)
          * (chaosEventModifiers?.movementSpeedMultiplier ?? 1);
        forwardVector.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        rightVector.set(Math.cos(yaw), 0, -Math.sin(yaw));
        movementVector.set(0, 0, 0);
        const touchMove = touchMoveRef.current;
        if (keys.has("KeyW")) movementVector.add(forwardVector);
        if (keys.has("KeyS")) movementVector.sub(forwardVector);
        if (keys.has("KeyD")) movementVector.add(rightVector);
        if (keys.has("KeyA")) movementVector.sub(rightVector);
        const touchDeadZone = athleticsMode === "zeus" ? 0.12 : 0;
        if (Math.abs(touchMove.forward) > touchDeadZone) movementVector.addScaledVector(forwardVector, touchMove.forward);
        if (Math.abs(touchMove.right) > touchDeadZone) movementVector.addScaledVector(rightVector, touchMove.right);
        if (gamepadMove.forward > GAMEPAD_DEAD_ZONE) movementVector.add(forwardVector);
        if (gamepadMove.forward < -GAMEPAD_DEAD_ZONE) movementVector.sub(forwardVector);
        if (gamepadMove.right > GAMEPAD_DEAD_ZONE) movementVector.add(rightVector);
        if (gamepadMove.right < -GAMEPAD_DEAD_ZONE) movementVector.sub(rightVector);
        movementIntent = movementVector.lengthSq() > 0.01 && !inputPausedRef.current && !controlsDisabledRef.current;
        if (movementVector.lengthSq() > 0 && !isStationaryAthleticsHunter()) {
          const movementSurface: "metal" | "water" | "stone" | "sand" = isAthleticsMode ? "stone" : isIronJunction || arenaMapId === "lunar_relay" ? "metal" : isTempleRunoff ? (surfaceGroundY < 1 ? "water" : "stone") : "sand";
          if (wasGrounded && moveSpeed > 0) {
            gameAudio.playMovementStep(movementAudioMode, currentTime, movementSurface);
            const footstepInterval = crouching ? 360 : 240;
            if (currentTime - lastFootstepVfxAt >= footstepInterval) {
              lastFootstepVfxAt = currentTime;
              vfxPool.emit({
                kind: "footstep",
                x: playerPosition.x,
                y: surfaceGroundY + 0.03,
                z: playerPosition.z,
                surface: movementSurface === "metal" ? "metal" : movementSurface === "water" ? "water" : movementSurface === "stone" ? "stone" : "sand",
                local: true,
                intensity: crouching ? 0.62 : 0.9
              });
            }
          }
          if (movementVector.lengthSq() > 1) movementVector.normalize();
          movementVector.multiplyScalar(moveSpeed * delta);
          nextPosition.copy(playerPosition).add(movementVector);
          nextPosition.x = clamp(nextPosition.x, -movementLimitX + PLAYER_RADIUS, movementLimitX - PLAYER_RADIUS);
          nextPosition.z = clamp(nextPosition.z, -movementLimitZ + PLAYER_RADIUS, movementLimitZ - PLAYER_RADIUS);
          axisPosition.copy(playerPosition);
          axisPosition.x = nextPosition.x;
          const xGroundY = resolveSurfaceGroundY(
            axisPosition.x,
            axisPosition.z,
            axisPosition.y,
            floorEyeHeight
          );
          if (wasGrounded && Math.abs(xGroundY - surfaceGroundY) <= 0.8) axisPosition.y = xGroundY + floorEyeHeight;
          if (canOccupy(axisPosition, floorEyeHeight)) {
            playerPosition.x = axisPosition.x;
            if (wasGrounded) playerPosition.y = axisPosition.y;
          }
          axisPosition.copy(playerPosition);
          axisPosition.z = nextPosition.z;
          surfaceGroundY = resolveSurfaceGroundY(
            playerPosition.x,
            playerPosition.z,
            playerPosition.y,
            floorEyeHeight
          );
          const zGroundY = resolveSurfaceGroundY(
            axisPosition.x,
            axisPosition.z,
            axisPosition.y,
            floorEyeHeight
          );
          if (wasGrounded && Math.abs(zGroundY - surfaceGroundY) <= 0.8) axisPosition.y = zGroundY + floorEyeHeight;
          if (canOccupy(axisPosition, floorEyeHeight)) {
            playerPosition.z = axisPosition.z;
            if (wasGrounded) playerPosition.y = axisPosition.y;
          }
          surfaceGroundY = resolveSurfaceGroundY(
            playerPosition.x,
            playerPosition.z,
            playerPosition.y,
            floorEyeHeight
          );
          groundEyeY = surfaceGroundY + floorEyeHeight;
        }

        if (fireHeld && hasAutoFireGear() && !inputPausedRef.current && !controlsDisabledRef.current) fire();
        battleInput.update();

        if (isAthleticsMode && inputPausedRef.current && questionHoldPosition) {
          playerPosition.copy(questionHoldPosition);
          verticalVelocity = 0;
          jumpQueuedAt = 0;
          wasGrounded = true;
          isJumping = false;
        }

        if (isStationaryAthleticsHunter()) {
          const authoritativeHunter = currentPlayerRef.current;
          if (isFiniteNumber(authoritativeHunter?.x) && isFiniteNumber(authoritativeHunter?.z) && isFiniteNumber(authoritativeHunter?.y)) {
            playerPosition.set(
              serverToLocalX(authoritativeHunter.x),
              authoritativeHunter.y,
              serverToLocalZ(authoritativeHunter.z)
            );
            verticalVelocity = 0;
            wasGrounded = true;
            isJumping = false;
          }
        }
        if (battleStunned) {
          const frozen = currentPlayerRef.current;
          if (isFiniteNumber(frozen?.x) && isFiniteNumber(frozen?.y) && isFiniteNumber(frozen?.z)) {
            // A stun can land mid-jump. Freeze the authoritative pose instead
            // of applying gravity and correcting the camera every frame.
            playerPosition.set(serverToLocalX(frozen.x), frozen.y, serverToLocalZ(frozen.z));
            verticalVelocity = 0;
            isJumping = frozen.jumping === true;
            wasGrounded = !isJumping;
          }
        }

        const equippedGearId = getEquippedGearId();
        if (!hasZoomGear() && activeZoomLevel > 0) setZoomLevel(0);
        if (hasHeavyGun() && activeZoomLevel > 0 && shouldResetWeaponZoom({
          gearId: equippedGearId,
          isAlive: !controlsDisabledRef.current,
          roundActive: !controlsDisabledRef.current,
          inputPaused: inputPausedRef.current,
          pointerLocked: document.pointerLockElement === renderer.domElement
        })) setZoomLevel(0);
        const targetFov = getWeaponFov(equippedGearId, activeZoomLevel, FPS_BASE_FOV);
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov += (targetFov - camera.fov) * 0.18;
          camera.updateProjectionMatrix();
        }
        updateCamera(delta);
        athleticsModeVisuals?.update(sessionRef.current, authoritativeNowMs);
        battleVfx?.update(sessionRef.current, authoritativeNowMs, {
          playerId: currentPlayerRef.current?.id ?? "", position: { x: playerPosition.x, y: playerPosition.y, z: playerPosition.z }, facing: yaw, pitch, progress: battleInput.progress
        });
        if (athleticsMode === "zeus") {
          renderer.domElement.dataset.zeusLight = getZeusLight(sessionRef.current?.athletics?.zeus, authoritativeNowMs);
          renderer.domElement.dataset.zeusModelStatus = athleticsModeVisuals?.getModelStatus?.() ?? "loading";
        }
        if (currentTime - lastMiniMapAt > 220) {
          lastMiniMapAt = currentTime;
          setMiniMapPosition({ ...localToServerPosition(playerPosition, yaw), crouching: isCrouching });
        }
        maybeEmitPosition(currentTime, authoritativeNowMs);
        billboardSprites.forEach((sprite) => sprite.lookAt(camera.position));
        characterManager.update(delta, elapsed, camera);
        if (debugOverlay && currentTime - lastDebugStatsAt > 500) {
          lastDebugStatsAt = currentTime;
          setCharacterDebugStats(characterManager.getStats());
        }
        flash.material.opacity = currentTime < flashUntil ? 0.86 : Math.max(0, flash.material.opacity - delta * 10);
        muzzleRingMaterial.opacity = Math.max(0, muzzleRingMaterial.opacity - delta * 8.5);
        muzzleRing.scale.multiplyScalar(1 + delta * 3.2);
        const landingPulse = Math.max(0, 1 - (currentTime - landedAt) / 220);
        // The viewmodel is camera-relative. Never derive its offset from world
        // elevation: a valid raised platform previously pushed the blue arm
        // through the near plane as if the player were permanently airborne.
        const airborneDip = wasGrounded ? 0 : -0.025;
        firstPersonModel.root.position.y = firstPersonRootBaseY + Math.sin(currentTime * 0.006) * 0.012 + airborneDip - Math.sin(landingPulse * Math.PI) * 0.055;
        firstPersonModel.weapon.rotation.x = firstPersonWeaponRotation.x - flash.material.opacity * 0.035;
        syncFpsMuzzlePosition();
        flash.position.copy(fpsMuzzlePosition);
        muzzleRing.position.copy(fpsMuzzlePosition);
        if (snowballLaunchAt > 0) {
          const travel = clamp((currentTime - snowballLaunchAt) / 260, 0, 1);
          snowball.visible = travel < 1;
          snowball.position.set(
            fpsMuzzlePosition.x,
            fpsMuzzlePosition.y - travel * 0.08,
            fpsMuzzlePosition.z - travel * 6.5
          );
          projectileTrail.visible = travel < 0.96;
          projectileTrail.position.copy(snowball.position);
          projectileTrail.rotation.z = currentTime * 0.01;
          tracer.visible = travel < 0.92;
          tracer.position.copy(snowball.position);
          tracerMaterial.rotation = currentTime * 0.008;
          tracerMaterial.opacity = tracer.visible ? (1 - travel) * 0.72 : 0;
          tracer.scale.set(0.06 + (1 - travel) * 0.04, 0.42 + (1 - travel) * 0.42, 1);
          const scale = Math.max(0.38, 1 - travel * 0.62);
          snowball.scale.setScalar(scale);
          if (travel > 0.82) {
            impactPuff.position.set(fpsMuzzlePosition.x, fpsMuzzlePosition.y - 0.08, fpsMuzzlePosition.z - 6.5);
            impactMaterial.opacity = Math.max(0, (1 - travel) * 3.8);
            impactPuff.scale.setScalar(0.8 + (travel - 0.82) * 5.5);
          }
        }
        renderSceneSafely();
      }, 0.035);
      syncFpsMuzzlePosition();
      flash.position.copy(fpsMuzzlePosition);
      muzzleRing.position.copy(fpsMuzzlePosition);
      flash.material.opacity = 1;
      snowball.visible = true;
      characterManager.update(0, 0, camera);
      compileSceneSafely();
      renderSceneSafely();
      flash.material.opacity = 0;
      snowball.visible = false;
      projectileTrail.visible = false;
      tracer.visible = false;
      renderSceneSafely();
      renderer.domElement.dataset.drawCalls = String(renderer.info.render.calls);
      renderer.domElement.dataset.triangles = String(renderer.info.render.triangles);
      stopRenderLoop = fpsLoop.stop;
      restartRenderLoop = fpsLoop.start;
      if (!contextLost) fpsLoop.start();

      return () => {
        disposed = true;
        fpsLoop.stop();
        arenaResizeObserver.disconnect();
        window.removeEventListener("resize", resizeArena);
        renderer.domElement.removeEventListener("webglcontextlost", onWebglContextLost);
        renderer.domElement.removeEventListener("webglcontextrestored", onWebglContextRestored);
        unsubscribeVfx();
        unsubscribeAnimation();
        performanceCapture.dispose();
        unsubscribeAssetProgress();
        vfxPool.dispose();
        athleticsModeVisuals?.dispose();
        battleVfx?.dispose();
        battleInput.reset();
        battleControlRef.current = null;
        document.removeEventListener("visibilitychange", onVisibilityChange);
        desertCitadelArt?.dispose();
        desertCitadelVfx?.dispose();
        templeRunoffArt?.dispose();
        releaseImportedAssets();
        fireControlRef.current = () => undefined;
        zoomControlRef.current = () => undefined;
        interactControlRef.current = () => undefined;
        jumpControlRef.current = () => undefined;
        questionControlRef.current = () => undefined;
        syncPlayersRef.current = () => undefined;
        roundResetRef.current = () => undefined;
        if (cooldownTimeout) window.clearTimeout(cooldownTimeout);
        cooldownTimeout = undefined;
        pendingFireTimers.forEach((timer) => window.clearTimeout(timer));
        pendingFireTimers.clear();
        setZoomLevel(0);
        setWeaponCooldown(null);
        cleanupControls();
        pointerLook.dispose();
        characterManager.dispose();
        renderer.setAnimationLoop(null);
        renderer.renderLists.dispose();
        disposeObject(scene);
        characterFactory.dispose();
        staticBatcher.dispose();
        collisionProxyMaterial.dispose();
        materialCache.forEach((material) => material.dispose());
        floorTexture.dispose();
        stoneTexture.dispose();
        woodTexture.dispose();
        waterTexture.dispose();
        sandTexture.dispose();
        metalTexture.dispose();
        desertCitadelPbrTextures?.map.dispose();
        desertCitadelPbrTextures?.normalMap.dispose();
        desertCitadelPbrTextures?.roughnessMap.dispose();
        puffTexture.dispose();
        Object.values(vfxTextures).forEach((texture) => {
          if (texture !== puffTexture) texture.dispose();
        });
        if (rendererRuntimeRef.current?.retry === tryRecoverRenderer) rendererRuntimeRef.current = null;
        if (rendererDiagnosticsRef.current === rendererDiagnostics) rendererDiagnosticsRef.current = null;
        rendererDiagnostics.dispose();
        // A dependency-boundary cleanup must leave the context reusable. Only
        // a genuine component unmount gets the stronger WebGL context release.
        if (!arenaComponentMountedRef.current) renderer.forceContextLoss();
        renderer.dispose();
        renderer.domElement.remove();
      };
    }

    roundResetRef.current = () => {
      if (disposed) return;
      vfxPool.reset();
      syncPlayersRef.current(sessionRef.current, currentPlayerRef.current);
    };
    let lastDebugStatsAt = 0;
    let performanceWindowAt = performance.now();
    const overviewLoop = createArenaRenderLoop(({ delta, elapsed, currentTime }) => {
      if (contextLost || disposed) {
        stopRenderLoop();
        return;
      }
      performanceCapture.frame(currentTime);
      // Keep overview previews on the arena floor, not at the orbit camera.
      debugVfxPositionRef.current = { x: 0, y: 0.12, z: -6 };
      vfxPool.setViewPosition(camera.position);
      vfxPool.update(currentTime);
      const pausedAt = sessionRef.current?.controlState === "teacher_paused" ? sessionRef.current.teacherPausedAt : undefined;
      const authoritativeNowMs = pausedAt ? Date.parse(pausedAt) : Date.now() + zeusClockOffsetRef.current;
      athleticsUpdate?.(elapsed, undefined, false, authoritativeNowMs);
      desertCitadelVfx?.update(elapsed);
      templeRunoffArt?.update(elapsed);
      if (currentTime - performanceWindowAt >= 1000) {
        const profile = performanceCapture.snapshot(currentTime);
        const adjustment = autoQualityController?.update(profile, currentTime);
        if (adjustment) {
          if (adjustment.direction === "lower" && !autoQualityNoticeShownRef.current) {
            autoQualityNoticeShownRef.current = true;
            setAutoQualityNotice(true);
          }
          setAutoResolvedQuality(adjustment.quality);
        }
        publishPerformanceDataset(profile);
        performanceWindowAt = currentTime;
      }
      camera.position.x = Math.sin(elapsed * 0.04) * 24;
      camera.position.z = (arenaMapId === "lunar_relay" ? 285 : 246) + Math.cos(elapsed * 0.04) * 16;
      camera.lookAt(0, arenaMapId === "lunar_relay" ? 12 : 0, arenaMapId === "lunar_relay" ? -35 : -6);
      athleticsModeVisuals?.update(sessionRef.current, sessionRef.current?.controlState === "teacher_paused" ? Date.parse(sessionRef.current.teacherPausedAt ?? "") : Date.now() + (athleticsMode === "zeus" ? zeusClockOffsetRef.current : 0));
      battleVfx?.update(sessionRef.current, sessionRef.current?.controlState === "teacher_paused" ? Date.parse(sessionRef.current.teacherPausedAt ?? "") : Date.now() + zeusClockOffsetRef.current);
      billboardSprites.forEach((sprite) => sprite.lookAt(camera.position));
      characterManager.update(delta, elapsed, camera);
      if (debugOverlay && currentTime - lastDebugStatsAt > 500) {
        lastDebugStatsAt = currentTime;
        setCharacterDebugStats(characterManager.getStats());
      }
      renderSceneSafely();
    }, 0.05);
    characterManager.update(0, 0, camera);
    compileSceneSafely();
    renderSceneSafely();
    renderer.domElement.dataset.drawCalls = String(renderer.info.render.calls);
    renderer.domElement.dataset.triangles = String(renderer.info.render.triangles);
    stopRenderLoop = overviewLoop.stop;
    restartRenderLoop = overviewLoop.start;
    if (!contextLost) overviewLoop.start();

    return () => {
      disposed = true;
      overviewLoop.stop();
      arenaResizeObserver.disconnect();
      window.removeEventListener("resize", resizeArena);
      renderer.domElement.removeEventListener("webglcontextlost", onWebglContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onWebglContextRestored);
      unsubscribeVfx();
      unsubscribeAnimation();
      performanceCapture.dispose();
      unsubscribeAssetProgress();
      vfxPool.dispose();
      athleticsModeVisuals?.dispose();
      battleVfx?.dispose();
      desertCitadelArt?.dispose();
      desertCitadelVfx?.dispose();
      templeRunoffArt?.dispose();
      releaseImportedAssets();
      interactControlRef.current = () => undefined;
      jumpControlRef.current = () => undefined;
      questionControlRef.current = () => undefined;
      syncPlayersRef.current = () => undefined;
      roundResetRef.current = () => undefined;
      characterManager.dispose();
      renderer.setAnimationLoop(null);
      renderer.renderLists.dispose();
      disposeObject(scene);
      characterFactory.dispose();
      staticBatcher.dispose();
      collisionProxyMaterial.dispose();
      materialCache.forEach((material) => material.dispose());
      floorTexture.dispose();
      stoneTexture.dispose();
      woodTexture.dispose();
      waterTexture.dispose();
      sandTexture.dispose();
      metalTexture.dispose();
      desertCitadelPbrTextures?.map.dispose();
      desertCitadelPbrTextures?.normalMap.dispose();
      desertCitadelPbrTextures?.roughnessMap.dispose();
      puffTexture.dispose();
      Object.values(vfxTextures).forEach((texture) => {
        if (texture !== puffTexture) texture.dispose();
      });
      if (rendererRuntimeRef.current?.retry === tryRecoverRenderer) rendererRuntimeRef.current = null;
      if (rendererDiagnosticsRef.current === rendererDiagnostics) rendererDiagnosticsRef.current = null;
      rendererDiagnostics.dispose();
      // A dependency-boundary cleanup must leave the context reusable. Only
      // a genuine component unmount gets the stronger WebGL context release.
      if (!arenaComponentMountedRef.current) renderer.forceContextLoss();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [sceneSessionId, view, debugOverlay, quality, arenaMapId, arenaMap, environmentKit, arenaBounds, teamBaseZones, captureZones, searchRetrieveItems, searchRetrieveDeliveryZones, isIronJunction, isDesertCitadel, isTempleRunoff, isAthleticsMode, isBattleMode, athleticsMode, athleticsCourse, localToServerPosition, serverToLocalX, serverToLocalZ, movementLimitX, movementLimitZ, session?.settings.gameMode]);

  useEffect(() => {
    const serverMs = Date.parse(session?.serverTime ?? "");
    zeusClockOffsetRef.current = Number.isFinite(serverMs) ? serverMs - Date.now() : 0;
  }, [session?.serverTime]);

  useEffect(() => {
    const epoch = currentPlayer?.athletics?.movementEpoch;
    if (athleticsMode === "zeus" && epoch !== undefined && previousMovementEpochRef.current !== undefined && epoch !== previousMovementEpochRef.current) roundResetRef.current();
    previousMovementEpochRef.current = epoch;
  }, [currentPlayer?.athletics?.movementEpoch, athleticsMode]);

  useEffect(() => {
    if (previousPlayerAliveRef.current === false && currentPlayer?.isAlive === true) {
      // Respawn is a teleport. Reset posture, held input and camera smoothing
      // before movement can carry the old crouched/death position into a wall.
      roundResetRef.current();
    }
    previousPlayerAliveRef.current = currentPlayer?.isAlive;
  }, [currentPlayer?.id, currentPlayer?.isAlive]);

  // Auto quality changes only adjust renderer settings in place. Manual quality,
  // map, mode, and view changes remain intentional scene rebuild boundaries.
  useEffect(() => {
    rendererRuntimeRef.current?.applyQuality(activeQuality);
  }, [activeQuality]);

  // Round transitions reset local gameplay state explicitly. The renderer and
  // canvas stay mounted while the authoritative session/player snapshot syncs.
  useEffect(() => {
    if (!roundLifecycleKey) return;
    const previousKey = previousRoundLifecycleKeyRef.current;
    const previousRound = previousRoundNumberRef.current;
    const roundChanged = previousRound !== undefined && previousRound !== session?.currentRound;
    const enteringPreparation = session?.roundTransition?.phase === "preparation";
    if (previousKey !== undefined && previousKey !== roundLifecycleKey && (roundChanged || enteringPreparation)) {
      roundResetRef.current();
    }
    previousRoundLifecycleKeyRef.current = roundLifecycleKey;
    previousRoundNumberRef.current = session?.currentRound;
  }, [roundLifecycleKey, session?.currentRound, session?.roundTransition?.phase]);

  const beginTouchMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (controlsDisabled || inputPausedRef.current) return;
    joystickPointerRef.current = event.pointerId;
    const vector = resolveTouchJoystickVector(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
    touchMoveRef.current = { forward: vector.forward, right: vector.right };
    event.currentTarget.style.setProperty("--stick-x", `${vector.stickX}px`);
    event.currentTarget.style.setProperty("--stick-y", `${vector.stickY}px`);
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Window-level tracking keeps the joystick working when pointer capture is unavailable.
    }
  };
  const zoomFromTouch = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (controlsDisabled || inputPausedRef.current) return;
    zoomControlRef.current();
  };
  const toggleCrouchFromTouch = () => {
    if (controlsDisabled || inputPausedRef.current) return;
    const enabled = !touchCrouchRef.current;
    touchCrouchRef.current = enabled;
    setTouchCrouchEnabled(enabled);
  };
  const interactFromTouch = () => {
    interactControlRef.current();
  };
  const jumpFromTouch = () => {
    jumpControlRef.current();
  };
  const questionFromTouch = () => {
    questionControlRef.current();
  };
  const fireFromTouch = () => {
    fireControlRef.current();
  };
  const miniMapPlayer = miniMapPosition ?? (
    isFiniteNumber(currentPlayer?.x) && isFiniteNumber(currentPlayer?.z)
      ? { x: currentPlayer.x, y: currentPlayer.y, z: currentPlayer.z, facing: currentPlayer.facing ?? 0, crouching: currentPlayer.crouching }
      : null
  );
  const miniMapPlayerGround = miniMapPlayer
    ? isAthleticsMode ? 0 : getFpsPlayerGroundY(arenaMapId, miniMapPlayer)
    : 0;
  const miniMapLevel = getArenaLevelLabel(arenaMapId, miniMapPlayerGround);
  const flagCarrier = session?.flag?.carrierId
    ? session.players.find((candidate) => candidate.id === session.flag?.carrierId)
    : undefined;
  const displayedFlagPosition = session?.flag
    ? {
      x: flagCarrier?.x ?? session.flag.position.x,
      y: flagCarrier?.y ?? session.flag.position.y,
      z: flagCarrier?.z ?? session.flag.position.z
    }
    : undefined;
  const vfxDebugEnabled = import.meta.env.DEV && debugOverlay && new URLSearchParams(window.location.search).get("vfxDebug") === "1";
  const triggerDebugVfx = (kind: (typeof VFX_DEBUG_CUES)[number][1]) => {
    const position = debugVfxPositionRef.current;
    const anchor = getArenaVfxAnchor({ kind });
    const anchorY = anchor === "head"
      ? position.y + 4.12
      : anchor === "torso" || anchor === "muzzle"
        ? position.y + 2.9
        : position.y;
    emitArenaVfx({
      kind,
      x: position.x,
      y: anchorY,
      z: position.z,
      anchor,
      team: currentPlayerTeam,
      local: true,
      surface: kind === "impact" ? "metal" : kind === "snowball_impact" ? "snow" : undefined
    });
  };
  const retryRenderer = () => {
    setFallbackQuality("performance");
    if (!rendererRuntimeRef.current?.retry()) {
      setRenderError("3D graphics are still unavailable. Your game session is safe; reload the game to try again.");
    }
  };

  return (
    <div
      className={view === "fps" ? "arena-frame fps-view" : "arena-frame"}
      data-input-mode={inputMode}
      data-weapon-id={isAthleticsMode || !combatWeaponAllowed ? "none" : currentWeaponId ?? "starter_blaster"}
      data-zoom-level={zoomLevel}
    >
      <div className="arena-canvas" ref={mountRef} aria-label={isAthleticsMode ? t(athleticsMode === "zeus" ? "Zeus summit course" : "Skyline Adventure Park athletics course") : t("{value0} arena", { value0: arenaMap.title })} />
      {autoQualityNotice && quality === "auto" && !fallbackQuality && (
        <div className="arena-quality-notice" role="status" aria-live="polite">{t("Graphics adjusted for smoother gameplay")}</div>
      )}
      {renderError && <div className="arena-error" role="alert"><strong>{t("Arena unavailable")}</strong><span>{renderError}</span><button type="button" onClick={retryRenderer}>{t("Retry in performance mode")}</button><button type="button" onClick={() => window.location.reload()}>{t("Reload game")}</button></div>}
      {debugOverlay && characterDebugStats && (
        <div className="character-debug-overlay" aria-label={t("Character debug stats")}>
          <strong>{debugLabel}</strong>
          <span>{characterDebugStats.visible}/{characterDebugStats.total}{" "}{t("visible")}</span>
          <span>{characterDebugStats.alive}{" "}{t("alive")}</span>
          <span>{t("Avg speed")}{" "}{characterDebugStats.averageSpeed}</span>
          <span>{t("LOD")}{" "}{characterDebugStats.lod.LOD0}/{characterDebugStats.lod.LOD1}/{characterDebugStats.lod.LOD2}/{characterDebugStats.lod.LOD3}
          </span>
          {isAthleticsMode && currentPlayer?.athletics && (
            <>
              <span>{t("Course")}{" "}{Math.round(currentPlayer.athletics.routeProgress / (athleticsMode === "zeus" ? ZEUS_SUMMIT_PROGRESS : 1) * 100)}{t("% · checkpoint")}{" "}{currentPlayer.athletics.checkpointIndex}/{athleticsCourse.checkpoints.length}</span>
              <span>{t("Lap")}{" "}{(currentPlayer.athletics.completedLaps ?? 0) + 1}/{session?.athletics?.requiredLaps ?? 1}{" "}{t("· energy")}{" "}{Math.round(currentPlayer.energy ?? 0)}</span>
              <span>{t("Ground normal 0,1,0 · fall boundary y < 0.5 ·")}{" "}{athleticsCourse.movingObstacles.length}{" "}{t("moving colliders")}</span>
              <span>{t("Course bounds ±")}{ATHLETICS_COURSE_BOUNDS.limitX} × ±{ATHLETICS_COURSE_BOUNDS.limitZ}</span>
            </>
          )}
          {performanceSnapshot && (
            <>
              <span>{performanceSnapshot.fps}{" "}{t("FPS · p95")}{" "}{performanceSnapshot.frameMsP95}{" "}{t("ms")}</span>
              <span>{performanceSnapshot.drawCalls}{" "}{t("calls ·")}{" "}{performanceSnapshot.triangles.toLocaleString()}{" "}{t("tris")}</span>
              <span>{performanceSnapshot.longTasks}{" "}{t("long tasks ·")}{" "}{performanceSnapshot.heapMb ?? "n/a"}{" "}{t("MB heap")}</span>
            </>
          )}
          {vfxDebugStats && (
            <span>{t("VFX")}{" "}{vfxDebugStats.active}/{vfxDebugStats.budget.maxActive} · {vfxDebugStats.sprites}{" "}{t("sprites ·")}{" "}{vfxDebugStats.dropped}{" "}{t("dropped")}</span>
          )}
        </div>
      )}
      {vfxDebugEnabled && (
        <div className="vfx-debug-panel" aria-label={t("VFX debug controls")}>
          <strong>{t("VFX Debug")}</strong>
          <div>
            {VFX_DEBUG_CUES.map(([label, kind]) => (
              <button key={kind} type="button" onClick={() => triggerDebugVfx(kind)}>{label}</button>
            ))}
          </div>
        </div>
      )}
      {view === "fps" && (
        <>
          {isBattleMode && currentPlayer?.athletics?.status === "racing" && (
            <AthleticsBattleHud
              progress={battleChargeProgress}
              energy={currentPlayer.energy ?? 0}
              energyCost={sanitizeAthleticsBattleEnergyCost(session?.settings.athleticsBattleEnergyCost)}
              stunSeconds={battleStunSeconds}
              protectionSeconds={battleProtectionSeconds}
              studying={Boolean(currentPlayer.athletics.battleStudyPosition)}
              hunter={athleticsHud?.role === "hunter"}
              showKeyboardAim={athleticsMode === "zeus" && inputMode === "keyboard"}
              disabled={controlsDisabled || inputPaused || session?.status !== "active" || session?.athletics?.status !== "running" || Boolean(currentPlayer.athletics.battleStudyPosition) || !onBattleAction}
              onHold={(source, held, cancelled) => battleControlRef.current?.setHeld(source, held, cancelled)}
            />
          )}
          <ArenaHudOverlay
            showTouchControls={inputMode === "touch"}
            hitPulse={hitPulse}
            hitConfirmPulse={hitConfirmPulse}
            zoomLevel={zoomLevel}
            currentWeaponId={currentWeaponId}
            snowballs={currentPlayer?.snowballs ?? session?.settings.startingSnowballs ?? 0}
            weaponCooldown={weaponCooldown}
            controlsDisabled={controlsDisabled || inputPaused}
            inputPaused={inputPaused}
            isPointerLocked={isPointerLocked}
            suppressHint={suppressHint}
            joystickElementRef={joystickElementRef}
            onBeginTouchMove={beginTouchMove}
            onZoomFromTouch={zoomFromTouch}
            onInteractFromTouch={onInteract ? interactFromTouch : undefined}
            onJumpFromTouch={jumpFromTouch}
            onQuestionFromTouch={isAthleticsMode ? questionFromTouch : undefined}
            onFireFromTouch={(!isAthleticsMode && combatWeaponAllowed) || athleticsHud?.role === "hunter" ? fireFromTouch : undefined}
            onAbilityFromTouch={onAbilityFromTouch}
            onToggleCrouchFromTouch={toggleCrouchFromTouch}
            touchCrouchEnabled={touchCrouchEnabled}
            athleticsHud={isAthleticsMode ? athleticsHud : undefined}
          />
          {!isAthleticsMode && zoomLevel > 0 && (
            <div key={`${zoomLevel}-${zoomPulse}`} className={`scope-overlay scope-level-${zoomLevel} scope-pulse`} aria-hidden="true">
              <span>{t("Heavy Scope")}</span>
              <strong>{zoomLevel === 1 ? "3×" : "7×"}</strong>
            </div>
          )}
          {!isAthleticsMode && <ArenaMinimap
            arenaMap={arenaMap}
            arenaMapId={arenaMapId}
            arenaBounds={arenaBounds}
            teamBaseZones={teamBaseZones}
            captureZones={captureZones}
            searchRetrieveItems={searchRetrieveItems}
            searchRetrieveDeliveryZones={searchRetrieveDeliveryZones}
            hasMultipleLevels={hasMultipleLevels}
            miniMapLevel={miniMapLevel}
            miniMapPlayer={miniMapPlayer}
            displayedFlagPosition={displayedFlagPosition}
            session={session}
          />}
        </>
      )}
    </div>
  );
}
