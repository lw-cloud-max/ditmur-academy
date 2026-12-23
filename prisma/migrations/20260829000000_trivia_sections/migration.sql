-- Trivia broadcasts become section-scoped (whole school / primary / secondary).
-- Existing broadcasts keep serving everyone via the 'ALL' default.
ALTER TABLE "TriviaBroadcast" ADD COLUMN "section" TEXT NOT NULL DEFAULT 'ALL';
