import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_SESSION_SETTINGS, type GameSession, type PlayerSession } from "@quizstrike/shared";
import { getModeScoreSummary, getReadyRoomTitle, getSessionResultText } from "./sessionPresentation";

const player = (overrides: Partial<PlayerSession>): PlayerSession => ({
  id: "player",
  gameSessionId: "session",
  nickname: "Learner",
  team: "blue",
  money: 0,
  isAlive: true,
  health: 100,
  score: 0,
  correctAnswers: 0,
  wrongAnswers: 0,
  gear: "starter_blaster",
  joinedAt: "2026-07-12T00:00:00.000Z",
  ...overrides
});

const zombieSession = (overrides: Partial<GameSession> = {}): GameSession => ({
  id: "session",
  teacherId: "teacher",
  quizSetId: "quiz",
  sessionCode: "ABC123",
  status: "ended",
  maxPlayers: 20,
  settings: { ...DEFAULT_SESSION_SETTINGS, gameMode: "zombie" },
  currentRound: 1,
  players: [player({ role: "human" }), player({ id: "zombie", nickname: "Zombie", team: "red", role: "zombie" })],
  events: [],
  createdAt: "2026-07-12T00:00:00.000Z",
  ...overrides
});

test("Zombie presentation uses the authoritative survivor result and role counts", () => {
  const session = zombieSession({
    events: [{ id: "end", type: "end", message: "Humans survived until time expired.", createdAt: "2026-07-12T00:01:00.000Z" }]
  });
  assert.equal(getSessionResultText(session), "Humans survived until time expired.");
  assert.equal(getModeScoreSummary(session), "Humans 1 – Zombies 1");
});

test("Zombie presentation falls back to conversion result when no Humans remain", () => {
  assert.equal(getSessionResultText(zombieSession({ players: [player({ role: "zombie" })] })), "Zombies converted everyone.");
});

test("Zombie waiting room does not expose team terminology", () => {
  const session = zombieSession({ status: "waiting" });
  assert.equal(getReadyRoomTitle(session, session.players[0]), "Zombie Survival Ready Room");
});

test("Zeus results describe the summit while classic race results keep the finish line", () => {
  const athletics = { questionIndex: 1, checkpointIndex: 6, routeProgress: 0.8, gateOpen: false, falls: 0,
    lastSafeCheckpointIndex: 6, checkpointSplitsMs: [], lapSplitsMs: [], status: "finished" as const, finishPosition: 1, completedLaps: 1 };
  const session = zombieSession({ settings: { ...DEFAULT_SESSION_SETTINGS, gameMode: "athletics", athleticsMode: "zeus" }, players: [player({ athletics })] });
  assert.equal(getSessionResultText(session), "Learner reached the summit and defeated Zeus.");
  session.players = [];
  assert.equal(getSessionResultText(session), "The climb ended before anyone defeated Zeus.");
  session.settings.athleticsMode = "classic";
  session.players = [player({ athletics })];
  assert.equal(getSessionResultText(session), "Learner crossed the finish line first.");
});

test("Team Tag uses this round's points and reports the winner by rounds won", () => {
  const session = zombieSession({
    settings: { ...DEFAULT_SESSION_SETTINGS, gameMode: "classic" },
    players: [player({ team: "red", score: 100, roundPoints: 2 }), player({ team: "blue", score: 40, roundPoints: 5 })],
    roundWins: { blue: 2, red: 1 }
  });
  assert.equal(getModeScoreSummary(session), "Blue 5 – Red 2");
  assert.equal(getSessionResultText(session), "Blue wins · Blue 2 – Red 1 rounds");
});
