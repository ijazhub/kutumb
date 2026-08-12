-- Kutumb schema

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Every person with health records: the account holder and their family.
CREATE TABLE IF NOT EXISTS members (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL,
  relation      TEXT NOT NULL DEFAULT 'self',
  dob           DATE,
  blood_group   TEXT,
  allergies     TEXT,
  avatar_color  TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- processing : file is in S3, job is on the queue, worker hasn't reported back
-- completed  : worker returned JSON, rows written to the tables below
-- failed     : see failure_reason
CREATE TABLE IF NOT EXISTS prescriptions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id         UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  s3_key            TEXT NOT NULL,
  s3_url            TEXT,
  original_filename TEXT,
  mime_type         TEXT,
  file_size         INTEGER,
  status            TEXT NOT NULL DEFAULT 'processing',
  failure_reason    TEXT,
  extracted_json    JSONB,
  visit_date        DATE,
  doctor_name       TEXT,
  clinic_name       TEXT,
  uploaded_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at      TIMESTAMPTZ,
  CONSTRAINT chk_prescription_status
    CHECK (status IN ('processing','completed','failed'))
);

CREATE INDEX IF NOT EXISTS idx_prescriptions_member ON prescriptions(member_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_prescriptions_status ON prescriptions(status);

-- The four categories the OCR service separates the prescription into.
-- member_id is denormalised onto each so "all active medicines for this person"
-- is a single indexed lookup rather than a join back through prescriptions.

CREATE TABLE IF NOT EXISTS medicines (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id UUID NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  member_id       UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  dosage          TEXT,
  instructions    TEXT,
  duration        TEXT,
  confidence      NUMERIC(4,3),
  is_active       BOOLEAN NOT NULL DEFAULT true,
  refill_due_date DATE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_medicines_member ON medicines(member_id, is_active);

CREATE TABLE IF NOT EXISTS tests (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id UUID NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  member_id       UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  instructions    TEXT,
  due_date        DATE,
  status          TEXT NOT NULL DEFAULT 'pending',
  result          TEXT,
  confidence      NUMERIC(4,3),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_test_status CHECK (status IN ('pending','completed','reviewed','cancelled'))
);
CREATE INDEX IF NOT EXISTS idx_tests_member ON tests(member_id, status);

CREATE TABLE IF NOT EXISTS diet_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id UUID NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  member_id       UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  detail          TEXT,
  confidence      NUMERIC(4,3),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_diet_items_member ON diet_items(member_id);

CREATE TABLE IF NOT EXISTS doctor_notes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id UUID NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  member_id       UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  title           TEXT,
  detail          TEXT NOT NULL,
  confidence      NUMERIC(4,3),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_doctor_notes_member ON doctor_notes(member_id);

-- The dashboard's "Current diagnosis" card and the family-tree profile panel
-- both need this.
CREATE TABLE IF NOT EXISTS diagnoses (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id UUID REFERENCES prescriptions(id) ON DELETE SET NULL,
  member_id       UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  since_date      DATE,
  doctor_name     TEXT,
  notes           TEXT,
  is_active       BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_diagnoses_member ON diagnoses(member_id, is_active);
