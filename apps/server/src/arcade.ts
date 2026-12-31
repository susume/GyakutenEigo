import { createHash, randomBytes } from "node:crypto";
import type { Express, RequestHandler, Request } from "express";
import type { PrismaClient } from "@prisma/client";
import type { QuizSet, TeacherUser } from "@quizstrike/shared";

// Public IDs only. No arbitrary URL from a request or saved game is launched.
const titles: Record<string, string> = {
  keep: "Beacon Keep",
  reef: "Reef Log",
  tiles: "Tile Orchard",
  race: "Slipstream Rally",
  trail: "Sky Post",
  island: "Lantern Isles",
  tux: "SuperTux",
  xmoto: "X-Moto",
  rota: "ROTA",
  dungeon: "Shattered Pixel Dungeon",
  numbers: "2048",
  trains: "OpenTTD",
  room: "A Dark Room",
  bubbles: "Frozen Bubble",
  rocks: "Rocks’n’Diamonds",
  hyper: "HyperRogue",
};
const optional = Object.keys(titles).slice(6);
const owner = (req: Request) =>
  (req as Request & { user: TeacherUser }).user.id;
const count = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 1e7;

export function registerArcade(
  app: Express,
  db: PrismaClient | undefined,
  sets: Map<string, QuizSet>,
  auth: RequestHandler,
) {
  const path = "/api/arcade";
  app.use(path, (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  if (!db) {
    app.use(path, (_req, res) => {
      res.status(503).json({ error: "Arcade requires PostgreSQL." });
    });
    return;
  }

  app.post(path, auth, async (req, res) => {
    const set = sets.get(req.body?.id);
    const goal = req.body?.goal;
    const { missions = [], minCorrect = 0, dueAt = null } = req.body ?? {};
    if (
      !Array.isArray(missions) ||
      missions.length > optional.length ||
      missions.some((id) => !optional.includes(id)) ||
      !count(minCorrect) ||
      minCorrect > 500 ||
      (dueAt !== null &&
        (typeof dueAt !== "string" || !Number.isFinite(Date.parse(dueAt))))
    ) {
      res
        .status(400)
        .json({ error: "Check the game list, deadline and practice goal." });
      return;
    }
    if (
      !set ||
      set.teacherId !== owner(req) ||
      set.status === "ARCHIVED" ||
      !set.questions.length ||
      !count(goal) ||
      goal < 1 ||
      goal > 100
    ) {
      res.status(400).json({
        error: "Choose your own non-empty study set and a goal from 1 to 100%.",
      });
      return;
    }
    const questions = set.questions.map((q) => ({
      prompt: q.prompt,
      choices: [q.choiceA, q.choiceB, q.choiceC, q.choiceD],
      answer: "ABCD".indexOf(q.correctChoice),
      explanation: q.explanation ?? "",
    }));
    const unit = await db.arcadeUnit.create({
      data: {
        code: randomBytes(5).toString("hex").toUpperCase(),
        teacherId: owner(req),
        missions: [...new Set<string>(missions)],
        minCorrect,
        dueAt: dueAt ? new Date(dueAt) : null,
        questions,
        title: set.title,
        goal,
      },
    });
    res.json({ code: unit.code });
  });

  app.get(path, auth, async (req, res) => {
    res.json(
      await db.arcadeUnit.findMany({
        where: { teacherId: owner(req) },
        orderBy: { createdAt: "desc" },
        select: {
          code: true,
          title: true,
          goal: true,
          missions: true,
          minCorrect: true,
          dueAt: true,
          createdAt: true,
        },
      }),
    );
  });

  app.delete(path + "/:code", auth, async (req, res) => {
    await db.arcadeUnit.deleteMany({
      where: { code: String(req.params.code), teacherId: owner(req) },
    });
    res.json({ ok: true });
  });

  app.get(path + "/:code", auth, async (req, res) => {
    const unit = await db.arcadeUnit.findFirst({
      where: { code: String(req.params.code), teacherId: owner(req) },
      include: { saves: { orderBy: { updatedAt: "desc" } } },
    });
    if (!unit) {
      res.sendStatus(404);
      return;
    }
    res.json(
      unit.saves.map(({ alias, updatedAt, state }) => {
        const { attempts, correct, streaks, lastGame, quests } = state as {
          lastGame?: string;
          quests?: Record<string, { completed?: number }>;
          attempts: number;
          correct: number;
          streaks: number[];
        };
        return {
          alias,
          lastGame:
            lastGame && Object.hasOwn(titles, lastGame) ? titles[lastGame] : "",
          missionsDone: unit.missions.reduce((sum, id) => {
            const n = quests?.[id]?.completed;
            return sum + (count(n) ? n : 0);
          }, 0),
          updatedAt,
          attempts,
          correct,
          mastery: Math.floor(
            (100 * streaks.filter((n) => n === 2).length) / streaks.length,
          ),
        };
      }),
    );
  });

  // One class can share a NAT. Bound public requests without a timer per device.
  const hits = new Map<string, number>();
  let minute = 0;
  app.post(path + "/:code", async (req, res) => {
    const now = Math.floor(Date.now() / 60000);
    if (minute !== now) {
      hits.clear();
      minute = now;
    }
    const ip = req.ip ?? "";
    hits.set(ip, (hits.get(ip) ?? 0) + 1);
    if (hits.get(ip)! > 600) {
      res.sendStatus(429);
      return;
    }
    const code = String(req.params.code);
    const { key, alias, revision, state } = req.body ?? {};
    if (typeof key !== "string" || !/^[0-9a-f]{32}$/.test(key)) {
      res.sendStatus(400);
      return;
    }
    const player = createHash("sha256")
      .update(code + key)
      .digest("hex");
    const where = { code, player };
    if (state === undefined) {
      const unit = await db.arcadeUnit.findUnique({
        where: { code },
        select: {
          title: true,
          questions: true,
          goal: true,
          missions: true,
          minCorrect: true,
          dueAt: true,
        },
      });
      if (!unit) {
        res.sendStatus(404);
        return;
      }
      const save = await db.arcadeSave.findUnique({
        where: { code_player: where },
        select: { state: true, revision: true, alias: true },
      });
      res.json({ ...unit, save });
      return;
    }
    const { attempts, correct, streaks } = state ?? {};
    if (
      !count(revision) ||
      typeof alias !== "string" ||
      !/^[\p{L}\p{N}_-]{1,20}$/u.test(alias) ||
      !count(attempts) ||
      !count(correct) ||
      correct > attempts ||
      !Array.isArray(streaks) ||
      !streaks.every((n) => count(n) && n <= 2) ||
      JSON.stringify(state).length > 32000
    ) {
      res.sendStatus(400);
      return;
    }
    if (revision === 0) {
      const unit = await db.arcadeUnit.findUnique({
        where: { code },
        select: { questions: true },
      });
      if (
        !unit ||
        !Array.isArray(unit.questions) ||
        streaks.length !== unit.questions.length
      ) {
        res.sendStatus(400);
        return;
      }
      const result = await db.arcadeSave.createMany({
        data: [
          { ...where, alias, state, itemCount: streaks.length, revision: 1 },
        ],
        skipDuplicates: true,
      });
      if (!result.count) {
        res.sendStatus(409);
        return;
      }
    } else {
      const result = await db.arcadeSave.updateMany({
        where: { ...where, revision, alias, itemCount: streaks.length },
        data: { state, revision: revision + 1 },
      });
      if (!result.count) {
        res.sendStatus(409);
        return;
      }
    }
    res.json({ revision: revision + 1 });
  });
}
