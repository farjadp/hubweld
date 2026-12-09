-- Organizations phase 2: an admin can refuse an application (docs/specs/organizations.md §4).
ALTER TABLE "Organization" ADD COLUMN "refusedAt" TIMESTAMP(3);
