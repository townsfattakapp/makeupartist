-- 002_platform.sql
-- Business platform schema: auth, CRM, bookings, projects, finance, team, inventory,
-- messaging, files and audit. Extends 001_init.sql in place so existing databases upgrade.
-- Conventions: money NUMERIC(12,2); calendar dates DATE + TIME in studio-local time;
-- statuses are TEXT + CHECK (easier to evolve than enums); soft delete via deleted_at.

-- ---------------------------------------------------------------------------
-- Users & roles (was enum OWNER/EDITOR)
-- ---------------------------------------------------------------------------
ALTER TABLE users ALTER COLUMN role DROP DEFAULT;
ALTER TABLE users ALTER COLUMN role TYPE TEXT
  USING (CASE role::text WHEN 'EDITOR' THEN 'MANAGER' ELSE role::text END);
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'ASSISTANT';
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('OWNER','MANAGER','ARTIST','ASSISTANT','ACCOUNTANT'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
-- Hashes written by the old HMAC scheme cannot be verified; they must be reset.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_reset_password BOOLEAN NOT NULL DEFAULT false;
UPDATE users SET must_reset_password = true WHERE password_hash NOT LIKE 'scrypt$%';

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip TEXT,
  user_agent TEXT,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL,
  count INT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  summary TEXT,
  changes JSONB,
  ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);

-- Sequential, human-readable reference numbers per kind and year.
CREATE TABLE IF NOT EXISTS counters (
  kind TEXT NOT NULL,
  year INT NOT NULL,
  value INT NOT NULL DEFAULT 0,
  PRIMARY KEY (kind, year)
);

-- ---------------------------------------------------------------------------
-- Studio settings (single row)
-- ---------------------------------------------------------------------------
ALTER TABLE site_settings
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS map_url TEXT,
  ADD COLUMN IF NOT EXISTS facebook_url TEXT,
  ADD COLUMN IF NOT EXISTS youtube_url TEXT,
  ADD COLUMN IF NOT EXISTS artist_photo_url TEXT,
  ADD COLUMN IF NOT EXISTS about_intro TEXT,
  ADD COLUMN IF NOT EXISTS philosophy TEXT,
  ADD COLUMN IF NOT EXISTS experience_years INT,
  ADD COLUMN IF NOT EXISTS expertise TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS achievements TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS certifications TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS reference_prefix TEXT NOT NULL DEFAULT 'KP',
  ADD COLUMN IF NOT EXISTS daily_capacity INT NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS default_session_minutes INT NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS travel_buffer_minutes INT NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS min_notice_days INT NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS booking_window_months INT NOT NULL DEFAULT 18,
  ADD COLUMN IF NOT EXISTS advance_percent INT NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS working_days INT[] NOT NULL DEFAULT ARRAY[0,1,2,3,4,5,6],
  ADD COLUMN IF NOT EXISTS earliest_start TIME NOT NULL DEFAULT '04:00',
  ADD COLUMN IF NOT EXISTS latest_start TIME NOT NULL DEFAULT '20:00',
  ADD COLUMN IF NOT EXISTS receipt_footer TEXT,
  ADD COLUMN IF NOT EXISTS gst_number TEXT,
  ADD COLUMN IF NOT EXISTS public_whatsapp_message TEXT;
ALTER TABLE site_settings ADD CONSTRAINT site_settings_capacity_check CHECK (daily_capacity BETWEEN 1 AND 20);
ALTER TABLE site_settings ADD CONSTRAINT site_settings_advance_check CHECK (advance_percent BETWEEN 0 AND 100);

-- ---------------------------------------------------------------------------
-- Files (uploads stored in the database so they work on any host)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose TEXT NOT NULL CHECK (purpose IN ('MEDIA','REFERENCE','RECEIPT','DOCUMENT')),
  is_public BOOLEAN NOT NULL DEFAULT false,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INT NOT NULL,
  width INT,
  height INT,
  sha256 TEXT NOT NULL,
  data BYTEA NOT NULL,
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS file_id UUID REFERENCES files(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- Services, packages, add-ons
-- ---------------------------------------------------------------------------
ALTER TABLE services
  ADD COLUMN IF NOT EXISTS price_from NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS gallery_urls TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE services ALTER COLUMN price_indicative DROP NOT NULL;
ALTER TABLE services ALTER COLUMN image_url DROP NOT NULL;
UPDATE services SET price_from = NULLIF(regexp_replace(price_indicative, '[^0-9.]', '', 'g'), '')::NUMERIC
  WHERE price_from IS NULL AND price_indicative IS NOT NULL;
UPDATE services SET price_type = 'ON_REQUEST' WHERE price_type = 'ENQUIRE';
ALTER TABLE services ADD CONSTRAINT services_price_type_check
  CHECK (price_type IN ('FIXED','STARTING_AT','ON_REQUEST'));

CREATE TABLE IF NOT EXISTS service_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  price NUMERIC(12,2),
  duration_minutes INT,
  inclusions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  display_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_service_packages_service ON service_packages(service_id);

CREATE TABLE IF NOT EXISTS service_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  price NUMERIC(12,2),
  service_id UUID REFERENCES services(id) ON DELETE CASCADE, -- NULL: offered with every service
  display_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Public content: explicit publish + consent flags
ALTER TABLE testimonials
  ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS consent_obtained BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS source TEXT,
  ADD COLUMN IF NOT EXISTS review_date DATE;
ALTER TABLE faqs ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE portfolio_looks ADD COLUMN IF NOT EXISTS event_date DATE;

-- ---------------------------------------------------------------------------
-- Team
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS team_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  role_title TEXT NOT NULL DEFAULT 'MAKEUP_ARTIST'
    CHECK (role_title IN ('LEAD_ARTIST','MAKEUP_ARTIST','HAIR_STYLIST','ASSISTANT','FREELANCER','MANAGER','OTHER')),
  phone TEXT,
  email TEXT,
  pay_type TEXT NOT NULL DEFAULT 'PER_SESSION' CHECK (pay_type IN ('SALARY','PER_SESSION','COMMISSION','NONE')),
  pay_rate NUMERIC(12,2),
  commission_percent NUMERIC(5,2),
  color TEXT NOT NULL DEFAULT '#8C6A4A',
  working_days INT[] NOT NULL DEFAULT ARRAY[0,1,2,3,4,5,6],
  work_start TIME NOT NULL DEFAULT '05:00',
  work_end TIME NOT NULL DEFAULT '21:00',
  daily_capacity INT NOT NULL DEFAULT 2 CHECK (daily_capacity BETWEEN 1 AND 10),
  is_active BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS team_member_id UUID REFERENCES team_members(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- Customers & leads
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone TEXT,
  phone_normalized TEXT,
  whatsapp TEXT,
  email TEXT,
  email_normalized TEXT,
  city TEXT,
  address TEXT,
  source TEXT,
  skin_type TEXT,
  allergies TEXT,
  preferences TEXT,
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone_normalized) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email_normalized) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(lower(name));

CREATE TABLE IF NOT EXISTS leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT NOT NULL UNIQUE,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  phone TEXT,
  phone_normalized TEXT,
  whatsapp TEXT,
  email TEXT,
  email_normalized TEXT,
  source TEXT NOT NULL DEFAULT 'WEBSITE'
    CHECK (source IN ('INSTAGRAM','WHATSAPP','WEBSITE','FACEBOOK','REFERRAL','GOOGLE','WALK_IN','OTHER')),
  service_id UUID REFERENCES services(id) ON DELETE SET NULL,
  package_id UUID REFERENCES service_packages(id) ON DELETE SET NULL,
  event_type TEXT,
  event_date DATE,
  preferred_time TEXT,
  location TEXT,
  people_count INT NOT NULL DEFAULT 1,
  estimated_budget NUMERIC(12,2),
  message TEXT,
  status TEXT NOT NULL DEFAULT 'NEW'
    CHECK (status IN ('NEW','CONTACTED','INTERESTED','CONSULTATION','QUOTATION_SENT','NEGOTIATION','CONVERTED','LOST')),
  lost_reason TEXT,
  quoted_amount NUMERIC(12,2),
  next_follow_up_at TIMESTAMPTZ,
  assigned_to UUID REFERENCES team_members(id) ON DELETE SET NULL,
  converted_at TIMESTAMPTZ,
  legacy_enquiry_id UUID,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_follow_up ON leads(next_follow_up_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(phone_normalized);
CREATE INDEX IF NOT EXISTS idx_leads_email ON leads(email_normalized);
CREATE INDEX IF NOT EXISTS idx_leads_created ON leads(created_at DESC);

-- ---------------------------------------------------------------------------
-- Projects (multi-session assignments) & bookings (each dated appointment)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  customer_id UUID NOT NULL REFERENCES customers(id),
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  type TEXT NOT NULL DEFAULT 'WEDDING' CHECK (type IN ('WEDDING','PHOTOSHOOT','EVENT','GROUP','OTHER')),
  venue TEXT,
  location TEXT,
  agreed_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (agreed_amount >= 0),
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  status TEXT NOT NULL DEFAULT 'PLANNING'
    CHECK (status IN ('PLANNING','CONFIRMED','IN_PROGRESS','COMPLETED','CANCELLED')),
  instructions TEXT,
  cancel_reason TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_projects_customer ON projects(customer_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS project_members (
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  team_member_id UUID NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  role TEXT,
  fee NUMERIC(12,2),
  PRIMARY KEY (project_id, team_member_id)
);

CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES customers(id),
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  service_id UUID REFERENCES services(id) ON DELETE SET NULL,
  package_id UUID REFERENCES service_packages(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  event_type TEXT,
  event_date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  location TEXT,
  venue TEXT,
  people_count INT NOT NULL DEFAULT 1 CHECK (people_count >= 1),
  -- For bookings inside a project the project's agreed amount is the contract value,
  -- so quoted_amount stays 0 there (enforced in application code).
  quoted_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quoted_amount >= 0),
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  status TEXT NOT NULL DEFAULT 'INQUIRY'
    CHECK (status IN ('INQUIRY','CONTACTED','CONSULTATION_SCHEDULED','QUOTATION_SENT','AWAITING_ADVANCE',
                      'CONFIRMED','IN_PREPARATION','IN_PROGRESS','COMPLETED','CANCELLED','RESCHEDULED')),
  requirements TEXT,
  internal_notes TEXT,
  travel_buffer_minutes INT,
  confirmed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancel_reason TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  CHECK (end_time IS NULL OR start_time IS NULL OR end_time > start_time)
);
CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(event_date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings(customer_id);
CREATE INDEX IF NOT EXISTS idx_bookings_project ON bookings(project_id);

-- Extra charges and add-ons on a booking (part of the contract value)
CREATE TABLE IF NOT EXISTS booking_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  addon_id UUID REFERENCES service_addons(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  quantity INT NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_items_booking ON booking_items(booking_id);

CREATE TABLE IF NOT EXISTS booking_assignments (
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  team_member_id UUID NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  role TEXT,
  fee NUMERIC(12,2),
  PRIMARY KEY (booking_id, team_member_id)
);
CREATE INDEX IF NOT EXISTS idx_booking_assignments_member ON booking_assignments(team_member_id);

ALTER TABLE leads ADD COLUMN IF NOT EXISTS converted_booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS converted_project_id UUID REFERENCES projects(id) ON DELETE SET NULL;

-- Blocked dates / time (holidays, personal time, travel). team_member_id NULL = whole studio.
CREATE TABLE IF NOT EXISTS calendar_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_member_id UUID REFERENCES team_members(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  kind TEXT NOT NULL DEFAULT 'PERSONAL' CHECK (kind IN ('HOLIDAY','PERSONAL','TRAVEL','OTHER')),
  reason TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK ((start_time IS NULL) = (end_time IS NULL)),
  CHECK (start_time IS NULL OR end_time > start_time)
);
CREATE INDEX IF NOT EXISTS idx_calendar_blocks_range ON calendar_blocks(start_date, end_date);

-- ---------------------------------------------------------------------------
-- Activity timeline, tasks (follow-ups, consultations), attachments
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL CHECK (type IN ('NOTE','CALL','WHATSAPP','EMAIL','SMS','MEETING','STATUS_CHANGE','QUOTATION','PAYMENT','SYSTEM')),
  body TEXT NOT NULL,
  meta JSONB,
  lead_id UUID REFERENCES leads(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES bookings(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activities_lead ON activities(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activities_customer ON activities(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activities_booking ON activities(booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activities_project ON activities(project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL DEFAULT 'FOLLOW_UP' CHECK (type IN ('FOLLOW_UP','CONSULTATION','TRIAL','PAYMENT_REMINDER','OTHER')),
  title TEXT NOT NULL,
  notes TEXT,
  due_at TIMESTAMPTZ NOT NULL,
  duration_minutes INT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','DONE','CANCELLED')),
  lead_id UUID REFERENCES leads(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES bookings(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES team_members(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(status, due_at);
CREATE INDEX IF NOT EXISTS idx_tasks_lead ON tasks(lead_id);

CREATE TABLE IF NOT EXISTS attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id UUID NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  label TEXT,
  lead_id UUID REFERENCES leads(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES bookings(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attachments_lead ON attachments(lead_id);
CREATE INDEX IF NOT EXISTS idx_attachments_customer ON attachments(customer_id);
CREATE INDEX IF NOT EXISTS idx_attachments_booking ON attachments(booking_id);

-- ---------------------------------------------------------------------------
-- Finance
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES customers(id),
  booking_id UUID REFERENCES bookings(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES projects(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('ADVANCE','PARTIAL','FINAL','ADDITIONAL','REFUND')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0), -- refunds are positive amounts with kind REFUND
  method TEXT NOT NULL CHECK (method IN ('CASH','UPI','BANK_TRANSFER','CARD','ONLINE','CHEQUE','OTHER')),
  paid_on DATE NOT NULL,
  transaction_ref TEXT,
  notes TEXT,
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at TIMESTAMPTZ,
  void_reason TEXT,
  CHECK (booking_id IS NOT NULL OR project_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments(booking_id);
CREATE INDEX IF NOT EXISTS idx_payments_project ON payments(project_id);
CREATE INDEX IF NOT EXISTS idx_payments_paid_on ON payments(paid_on) WHERE voided_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_payments_customer ON payments(customer_id);

CREATE TABLE IF NOT EXISTS recurring_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_method TEXT,
  vendor TEXT,
  frequency TEXT NOT NULL CHECK (frequency IN ('WEEKLY','MONTHLY','QUARTERLY','YEARLY')),
  next_due_date DATE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN (
    'MAKEUP_PRODUCTS','COSMETICS','BRUSHES_TOOLS','SKINCARE','TRAVEL','FUEL','ACCOMMODATION',
    'ASSISTANT_PAYMENTS','STAFF_SALARIES','FREELANCE_ARTISTS','MARKETING','PHOTOGRAPHY',
    'EQUIPMENT','PACKAGING','RENT_UTILITIES','MISCELLANEOUS')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  expense_date DATE NOT NULL,
  payment_method TEXT CHECK (payment_method IN ('CASH','UPI','BANK_TRANSFER','CARD','ONLINE','CHEQUE','OTHER')),
  vendor TEXT,
  booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  team_member_id UUID REFERENCES team_members(id) ON DELETE SET NULL,
  recurring_expense_id UUID REFERENCES recurring_expenses(id) ON DELETE SET NULL,
  receipt_file_id UUID REFERENCES files(id) ON DELETE SET NULL,
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_expenses_booking ON expenses(booking_id);
CREATE INDEX IF NOT EXISTS idx_expenses_project ON expenses(project_id);
CREATE INDEX IF NOT EXISTS idx_expenses_member ON expenses(team_member_id);

-- ---------------------------------------------------------------------------
-- Inventory
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  brand TEXT,
  category TEXT NOT NULL DEFAULT 'OTHER' CHECK (category IN (
    'FOUNDATION','CONCEALER','LIPSTICK','EYESHADOW','SKINCARE','BRUSHES','TOOLS','HAIR','OTHER')),
  unit TEXT NOT NULL DEFAULT 'pcs',
  quantity NUMERIC(10,2) NOT NULL DEFAULT 0,
  low_stock_threshold NUMERIC(10,2) NOT NULL DEFAULT 1,
  purchase_price NUMERIC(12,2),
  expiry_date DATE,
  supplier TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('IN','OUT','ADJUST')),
  quantity NUMERIC(10,2) NOT NULL, -- IN/OUT positive; ADJUST may be negative
  unit_cost NUMERIC(12,2),
  booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  expense_id UUID REFERENCES expenses(id) ON DELETE SET NULL,
  note TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Messaging & notifications
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS message_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'WHATSAPP' CHECK (channel IN ('WHATSAPP','SMS','EMAIL')),
  subject TEXT,
  body TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel TEXT NOT NULL CHECK (channel IN ('WHATSAPP','SMS','EMAIL')),
  provider TEXT NOT NULL CHECK (provider IN ('WA_LINK','WHATSAPP_API','SMS_API','EMAIL_SMTP','MANUAL')),
  status TEXT NOT NULL CHECK (status IN ('PREPARED','SENT','FAILED')),
  to_address TEXT NOT NULL,
  subject TEXT,
  body TEXT NOT NULL,
  template_key TEXT,
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  error TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_messages_customer ON messages(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_lead ON messages(lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  link TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read_at, created_at DESC);

-- ---------------------------------------------------------------------------
-- Carry legacy website enquiries into the CRM, then retire the old tables.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.enquiries') IS NOT NULL THEN
    INSERT INTO leads (reference, name, phone, phone_normalized, email, email_normalized, source, service_id,
                       event_type, event_date, preferred_time, location, people_count, message, status,
                       legacy_enquiry_id, created_at, updated_at)
    SELECT e.reference_number, e.full_name, e.phone, regexp_replace(e.phone, '[^0-9]', '', 'g'),
           e.email, lower(e.email), 'WEBSITE', e.service_id, e.event_type, e.event_date, e.ready_by_time,
           e.location, COALESCE(e.guests_count, 1),
           concat_ws(E'\n', NULLIF(e.aesthetic_notes, ''), NULLIF('Budget: ' || e.budget_range, 'Budget: '),
                     NULLIF('Internal: ' || e.internal_notes, 'Internal: ')),
           CASE e.status::text
             WHEN 'NEW' THEN 'NEW' WHEN 'CONTACTED' THEN 'CONTACTED' WHEN 'QUOTED' THEN 'QUOTATION_SENT'
             WHEN 'CONFIRMED' THEN 'NEGOTIATION' WHEN 'COMPLETED' THEN 'NEGOTIATION' ELSE 'LOST' END,
           e.id, e.created_at, e.updated_at
    FROM enquiries e
    WHERE NOT EXISTS (SELECT 1 FROM leads l WHERE l.legacy_enquiry_id = e.id);
    IF EXISTS (SELECT 1 FROM enquiries) THEN
      -- Keep the originals for reference; nothing reads them any more.
      ALTER TABLE enquiry_status_history RENAME TO legacy_enquiry_status_history;
      ALTER TABLE enquiries RENAME TO legacy_enquiries;
    ELSE
      DROP TABLE enquiry_status_history;
      DROP TABLE enquiries;
      DROP TYPE IF EXISTS enquiry_status;
    END IF;
  END IF;
END $$;
DROP TYPE IF EXISTS user_role;
