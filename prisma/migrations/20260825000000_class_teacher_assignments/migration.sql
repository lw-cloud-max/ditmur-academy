BEGIN;

-- Keep the existing Class.teacherId field as a legacy lead-teacher mirror, but
-- move the authoritative assignment list into this join table. Backfill first
-- so every currently assigned class teacher retains their existing access.
CREATE TABLE IF NOT EXISTS "ClassTeacher" (
  "classId" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClassTeacher_pkey" PRIMARY KEY ("classId", "staffId")
);

CREATE INDEX IF NOT EXISTS "ClassTeacher_staffId_idx" ON "ClassTeacher"("staffId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ClassTeacher_classId_fkey'
      AND conrelid = '"ClassTeacher"'::regclass
  ) THEN
    ALTER TABLE "ClassTeacher"
      ADD CONSTRAINT "ClassTeacher_classId_fkey"
      FOREIGN KEY ("classId") REFERENCES "Class"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ClassTeacher_staffId_fkey'
      AND conrelid = '"ClassTeacher"'::regclass
  ) THEN
    ALTER TABLE "ClassTeacher"
      ADD CONSTRAINT "ClassTeacher_staffId_fkey"
      FOREIGN KEY ("staffId") REFERENCES "Staff"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

INSERT INTO "ClassTeacher" ("classId", "staffId")
SELECT "id", "teacherId"
FROM "Class"
WHERE "teacherId" IS NOT NULL
ON CONFLICT ("classId", "staffId") DO NOTHING;

COMMIT;
