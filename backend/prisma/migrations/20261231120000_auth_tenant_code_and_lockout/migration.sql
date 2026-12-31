-- Tenant selector for login.
-- Existing businesses receive a provisional code derived from their id; administrators
-- should rename them to a readable code (lowercase letters, digits, hyphens) afterwards.
ALTER TABLE "Business" ADD COLUMN "code" VARCHAR(40);
UPDATE "Business" SET "code" = 'business-' || substr(replace("id"::text, '-', ''), 1, 12) WHERE "code" IS NULL;
ALTER TABLE "Business" ALTER COLUMN "code" SET NOT NULL;
CREATE UNIQUE INDEX "Business_code_key" ON "Business"("code");

-- Account lockout after repeated failed logins.
ALTER TABLE "User" ADD COLUMN "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lockedUntil" TIMESTAMPTZ(6);
