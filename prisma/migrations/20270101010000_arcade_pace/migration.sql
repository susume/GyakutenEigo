ALTER TABLE "ArcadeUnit" ADD COLUMN "pace" TEXT NOT NULL DEFAULT 'balanced' CHECK ("pace" IN ('intensive', 'balanced', 'relaxed'));
