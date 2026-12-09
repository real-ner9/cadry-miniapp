-- What a vacancy states in a form filters can use: pay per month, work format, level, stack.
-- "taggedAt" is when these were last filled in (by the author, the dialog or the tagger); NULL = not yet.
ALTER TABLE "Vacancy"
  ADD COLUMN "salaryFrom" INTEGER,
  ADD COLUMN "salaryTo" INTEGER,
  ADD COLUMN "currency" TEXT,
  ADD COLUMN "format" TEXT,
  ADD COLUMN "grade" TEXT,
  ADD COLUMN "skills" TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN "taggedAt" TIMESTAMP(3);

CREATE INDEX "Vacancy_format_idx" ON "Vacancy" ("format");
CREATE INDEX "Vacancy_grade_idx" ON "Vacancy" ("grade");
