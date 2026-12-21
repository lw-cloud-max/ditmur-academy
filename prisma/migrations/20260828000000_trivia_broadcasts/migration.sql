-- CreateTable
CREATE TABLE "TriviaBroadcast" (
    "id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "fact" TEXT NOT NULL,
    "quote" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TriviaBroadcast_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TriviaAttempt" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "broadcastId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TriviaAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TriviaBroadcast_createdAt_idx" ON "TriviaBroadcast"("createdAt");

-- CreateIndex
CREATE INDEX "TriviaAttempt_broadcastId_idx" ON "TriviaAttempt"("broadcastId");

-- CreateIndex
CREATE UNIQUE INDEX "TriviaAttempt_studentId_broadcastId_key" ON "TriviaAttempt"("studentId","broadcastId");

-- AddForeignKey
ALTER TABLE "TriviaAttempt" ADD CONSTRAINT "TriviaAttempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TriviaAttempt" ADD CONSTRAINT "TriviaAttempt_broadcastId_fkey" FOREIGN KEY ("broadcastId") REFERENCES "TriviaBroadcast"("id") ON DELETE CASCADE ON UPDATE CASCADE;
