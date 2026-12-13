-- 008_academy.sql
-- Makeup academy: courses, batches, applications (with history), enrolments, course-fee
-- payments in the shared payments table, and teaching time reserved in the calendar.
-- Nothing here invents courses, fees or dates: the studio adds them in Admin → Academy.

-- ---------------------------------------------------------------------------
-- Settings (one row)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS academy_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  -- Off: /academy is not published at all.
  enabled BOOLEAN NOT NULL DEFAULT true,
  -- Off: the page stays up but the form is closed.
  accepting_applications BOOLEAN NOT NULL DEFAULT true,
  intro TEXT,
  -- Fees, instalments and refunds in the studio's own words. NULL until written.
  fee_policy TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO academy_settings (id, intro)
VALUES (1, 'We are planning makeup courses. Register your interest and we will contact you when the first batches open.')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Courses and batches
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS academy_courses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  slug TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('SELF_MAKEUP', 'BEGINNER', 'ADVANCED', 'PROFESSIONAL')),
  summary TEXT NOT NULL,
  curriculum TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  duration_text TEXT,
  mode TEXT NOT NULL DEFAULT 'IN_STUDIO' CHECK (mode IN ('IN_STUDIO', 'ONLINE', 'HYBRID')),
  -- NULL: fee on request.
  fee NUMERIC(12,2) CHECK (fee IS NULL OR fee >= 0),
  kit_included TEXT,
  certificate TEXT,
  image_url TEXT,
  is_published BOOLEAN NOT NULL DEFAULT false,
  display_order INT NOT NULL DEFAULT 0,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_academy_courses_slug ON academy_courses(slug) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS academy_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id UUID NOT NULL REFERENCES academy_courses(id),
  label TEXT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  -- Weekdays the class meets: 0 = Sunday … 6 = Saturday.
  class_days INT[] NOT NULL DEFAULT ARRAY[]::INT[],
  start_time TIME,
  end_time TIME,
  seats INT NOT NULL CHECK (seats BETWEEN 1 AND 500),
  -- NULL: the course fee applies.
  fee_override NUMERIC(12,2) CHECK (fee_override IS NULL OR fee_override >= 0),
  teacher_id UUID REFERENCES team_members(id) ON DELETE SET NULL,
  -- "Full" is not a status: it is worked out from seats and enrolments.
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED', 'COMPLETED', 'CANCELLED')),
  -- Keep TEACHING blocks in the calendar for every class day.
  reserve_calendar BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CHECK (end_date >= start_date),
  CHECK ((start_time IS NULL) = (end_time IS NULL)),
  CHECK (start_time IS NULL OR end_time > start_time),
  CHECK (class_days <@ ARRAY[0, 1, 2, 3, 4, 5, 6])
);
CREATE INDEX IF NOT EXISTS idx_academy_batches_course ON academy_batches(course_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_academy_batches_start ON academy_batches(start_date) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- Applications (an application is not a seat)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS academy_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT,
  phone_normalized TEXT,
  whatsapp TEXT,
  email TEXT,
  email_normalized TEXT,
  date_of_birth DATE,
  city TEXT,
  course_id UUID REFERENCES academy_courses(id) ON DELETE SET NULL,
  batch_id UUID REFERENCES academy_batches(id) ON DELETE SET NULL,
  preferred_start TEXT,
  preferred_schedule TEXT CHECK (preferred_schedule IN ('WEEKDAY', 'WEEKEND', 'ANY')),
  mode_preference TEXT CHECK (mode_preference IN ('IN_STUDIO', 'ONLINE', 'EITHER')),
  experience TEXT CHECK (experience IN ('NONE', 'SELF_TAUGHT', 'WORKING_ARTIST')),
  goal TEXT CHECK (goal IN ('PERSONAL', 'CAREER', 'UPSKILL')),
  heard_from TEXT,
  message TEXT,
  -- Under 18 on the day they applied: a parent or guardian must agree (DPDP Act).
  is_minor BOOLEAN NOT NULL DEFAULT false,
  guardian_name TEXT,
  guardian_phone TEXT,
  guardian_consent_at TIMESTAMPTZ,
  terms_accepted_at TIMESTAMPTZ,
  fee_policy_seen BOOLEAN NOT NULL DEFAULT false,
  whatsapp_consent TEXT CHECK (whatsapp_consent IN ('OPTED_IN', 'OPTED_OUT')),
  status TEXT NOT NULL DEFAULT 'NEW'
    CHECK (status IN ('NEW', 'CONTACTED', 'COUNSELLING', 'WAITLISTED', 'ENROLLED', 'NOT_JOINING')),
  not_joining_reason TEXT,
  next_follow_up_at TIMESTAMPTZ,
  assigned_to UUID REFERENCES team_members(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'WEBSITE'
    CHECK (source IN ('WEBSITE', 'WALK_IN', 'PHONE', 'INSTAGRAM', 'WHATSAPP', 'REFERRAL', 'OTHER')),
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CHECK (phone IS NOT NULL OR whatsapp IS NOT NULL OR email IS NOT NULL),
  CHECK (NOT is_minor OR (guardian_name IS NOT NULL AND guardian_phone IS NOT NULL AND guardian_consent_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_academy_applications_status ON academy_applications(status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_academy_applications_created ON academy_applications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_academy_applications_phone ON academy_applications(phone_normalized);
CREATE INDEX IF NOT EXISTS idx_academy_applications_follow_up ON academy_applications(next_follow_up_at) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS academy_application_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES academy_applications(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('NOTE', 'CALL', 'WHATSAPP', 'EMAIL', 'MEETING', 'STATUS_CHANGE', 'SYSTEM')),
  body TEXT NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_academy_application_events_app ON academy_application_events(application_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Enrolments (a seat in a batch). The fee agreed is the contract value; payments are cash.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS academy_enrolments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID REFERENCES academy_applications(id) ON DELETE SET NULL,
  customer_id UUID NOT NULL REFERENCES customers(id),
  batch_id UUID NOT NULL REFERENCES academy_batches(id),
  -- NULL: not agreed yet (the course fee is on request and nobody has set it).
  fee_agreed NUMERIC(12,2) CHECK (fee_agreed IS NULL OR fee_agreed >= 0),
  discount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  status TEXT NOT NULL DEFAULT 'ENROLLED' CHECK (status IN ('ENROLLED', 'COMPLETED', 'DROPPED')),
  dropped_reason TEXT,
  certificate_issued_on DATE,
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (batch_id, customer_id),
  CHECK (fee_agreed IS NULL OR discount <= fee_agreed)
);
CREATE INDEX IF NOT EXISTS idx_academy_enrolments_batch ON academy_enrolments(batch_id);
CREATE INDEX IF NOT EXISTS idx_academy_enrolments_customer ON academy_enrolments(customer_id);

-- Course fees go in the shared payments table so cash received, receipts and reports include them.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS enrolment_id UUID REFERENCES academy_enrolments(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_payments_enrolment ON payments(enrolment_id);
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_check;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_contract_check;
ALTER TABLE payments ADD CONSTRAINT payments_contract_check
  CHECK (booking_id IS NOT NULL OR project_id IS NOT NULL OR enrolment_id IS NOT NULL);

-- ---------------------------------------------------------------------------
-- Teaching time in the calendar
-- ---------------------------------------------------------------------------
ALTER TABLE calendar_blocks ADD COLUMN IF NOT EXISTS academy_batch_id UUID REFERENCES academy_batches(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_calendar_blocks_batch ON calendar_blocks(academy_batch_id);
ALTER TABLE calendar_blocks DROP CONSTRAINT IF EXISTS calendar_blocks_kind_check;
ALTER TABLE calendar_blocks ADD CONSTRAINT calendar_blocks_kind_check
  CHECK (kind IN ('HOLIDAY', 'PERSONAL', 'TRAVEL', 'TEACHING', 'OTHER'));
