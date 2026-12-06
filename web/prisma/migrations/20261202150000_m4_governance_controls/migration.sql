ALTER TABLE "Control" RENAME TO "LegacyControl";

CREATE TYPE "ControlAssessmentStatus" AS ENUM (
    'not_assessed',
    'compliant',
    'partially_compliant',
    'non_compliant',
    'not_applicable'
);

CREATE TYPE "RemediationPriority" AS ENUM ('P1', 'P2', 'P3', 'P4');

CREATE TABLE "Control" (
    "id" TEXT NOT NULL,
    "framework" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "catalogVersion" TEXT NOT NULL,
    "verificationNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Control_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ControlAssessment" (
    "id" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "status" "ControlAssessmentStatus" NOT NULL DEFAULT 'not_assessed',
    "statusOverridden" BOOLEAN NOT NULL DEFAULT false,
    "linkedFindingIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "owner" TEXT,
    "dueDate" TIMESTAMP(3),
    "remediationPriority" "RemediationPriority" NOT NULL DEFAULT 'P4',
    "priorityOverridden" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ControlAssessment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ControlEvidenceNote" (
    "id" TEXT NOT NULL,
    "controlAssessmentId" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "author" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ControlEvidenceNote_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Control_framework_controlId_key"
ON "Control"("framework", "controlId");

CREATE UNIQUE INDEX "ControlAssessment_assessmentId_controlId_key"
ON "ControlAssessment"("assessmentId", "controlId");

CREATE INDEX "ControlAssessment_assessmentId_status_idx"
ON "ControlAssessment"("assessmentId", "status");

CREATE INDEX "ControlEvidenceNote_controlAssessmentId_createdAt_idx"
ON "ControlEvidenceNote"("controlAssessmentId", "createdAt");

ALTER TABLE "ControlAssessment"
ADD CONSTRAINT "ControlAssessment_assessmentId_fkey"
FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ControlAssessment"
ADD CONSTRAINT "ControlAssessment_controlId_fkey"
FOREIGN KEY ("controlId") REFERENCES "Control"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ControlEvidenceNote"
ADD CONSTRAINT "ControlEvidenceNote_controlAssessmentId_fkey"
FOREIGN KEY ("controlAssessmentId") REFERENCES "ControlAssessment"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
