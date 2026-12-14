-- One-time six-digit email sign-in codes for Parent accounts.
CREATE TABLE "ParentSigninCode" (
    "id" TEXT NOT NULL,
    "parentId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ParentSigninCode_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ParentSigninCode_parentId_idx" ON "ParentSigninCode"("parentId");
CREATE INDEX "ParentSigninCode_codeHash_idx" ON "ParentSigninCode"("codeHash");
ALTER TABLE "ParentSigninCode" ADD CONSTRAINT "ParentSigninCode_parentId_fkey"
    FOREIGN KEY ("parentId") REFERENCES "Parent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
