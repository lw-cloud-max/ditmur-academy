-- Server-side lock so a second device or session cannot start a duplicate
-- newsletter campaign while one is in flight. Rows expire via expiresAt.
CREATE TABLE "NewsletterSendLock" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NewsletterSendLock_pkey" PRIMARY KEY ("id")
);
