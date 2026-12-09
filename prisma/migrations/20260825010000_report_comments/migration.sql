-- Add optional report comments without modifying existing grades or students.
CREATE TABLE "ReportComment" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "teacherComment" TEXT,
    "headComment" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReportComment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReportComment_studentId_term_key" ON "ReportComment"("studentId", "term");
ALTER TABLE "ReportComment" ADD CONSTRAINT "ReportComment_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
