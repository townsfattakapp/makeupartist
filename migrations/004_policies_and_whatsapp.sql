-- 004_policies_and_whatsapp.sql
-- 1. Studio policies: overtime, early-morning starts, cancellation and rescheduling, payment timing.
-- 2. Client consent records (terms accepted, WhatsApp updates, photos of their look).
-- 3. Extra-charge kinds on bookings, the policies a booking was confirmed under, cancellation outcomes.
-- 4. WhatsApp pipeline: outbox, automations, delivery status and inbound messages.

-- ---------------------------------------------------------------------------
-- 1. Studio policies
-- Money values stay NULL until the studio sets them. The website then says the amount is
-- agreed in the quotation, instead of showing a number nobody decided.
-- ---------------------------------------------------------------------------
ALTER TABLE site_settings
  ADD COLUMN IF NOT EXISTS legal_name TEXT,
  ADD COLUMN IF NOT EXISTS grievance_contact TEXT,
  -- Overtime: time beyond the booked finish, including waiting caused by a late start.
  ADD COLUMN IF NOT EXISTS overtime_rate NUMERIC(12,2) CHECK (overtime_rate IS NULL OR overtime_rate >= 0),
  ADD COLUMN IF NOT EXISTS overtime_increment_minutes INT NOT NULL DEFAULT 30 CHECK (overtime_increment_minutes IN (15, 30, 60)),
  ADD COLUMN IF NOT EXISTS overtime_grace_minutes INT NOT NULL DEFAULT 15 CHECK (overtime_grace_minutes BETWEEN 0 AND 120),
  -- Early-morning surcharge, per artist, for start times before this time.
  ADD COLUMN IF NOT EXISTS early_start_before TIME,
  ADD COLUMN IF NOT EXISTS early_start_fee NUMERIC(12,2) CHECK (early_start_fee IS NULL OR early_start_fee >= 0),
  -- Cancellation: [{ "minDays": 60, "chargePercent": 0 }, { "minDays": 30, "chargePercent": 50 }, { "minDays": 0, "chargePercent": 100 }]
  -- chargePercent is the share of the booking value kept when the client cancels at least minDays before.
  ADD COLUMN IF NOT EXISTS advance_refundable BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cancellation_tiers JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Rescheduling
  ADD COLUMN IF NOT EXISTS reschedule_free_until_days INT CHECK (reschedule_free_until_days IS NULL OR reschedule_free_until_days >= 0),
  ADD COLUMN IF NOT EXISTS reschedule_fee NUMERIC(12,2) CHECK (reschedule_fee IS NULL OR reschedule_fee >= 0),
  ADD COLUMN IF NOT EXISTS reschedule_max_count INT CHECK (reschedule_max_count IS NULL OR reschedule_max_count >= 0),
  ADD COLUMN IF NOT EXISTS reschedule_window_months INT CHECK (reschedule_window_months IS NULL OR reschedule_window_months BETWEEN 1 AND 36),
  -- Payment timing and holds
  ADD COLUMN IF NOT EXISTS balance_due_days_before INT CHECK (balance_due_days_before IS NULL OR balance_due_days_before BETWEEN 0 AND 90),
  ADD COLUMN IF NOT EXISTS quote_validity_days INT CHECK (quote_validity_days IS NULL OR quote_validity_days BETWEEN 1 AND 365),
  ADD COLUMN IF NOT EXISTS hold_days INT CHECK (hold_days IS NULL OR hold_days BETWEEN 1 AND 60),
  -- Free text the studio writes in its own words
  ADD COLUMN IF NOT EXISTS travel_policy TEXT,
  ADD COLUMN IF NOT EXISTS trial_policy TEXT,
  ADD COLUMN IF NOT EXISTS policy_notes TEXT,
  -- Raised every time the policies change, so each request records the version the client accepted.
  ADD COLUMN IF NOT EXISTS policies_version INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS policies_updated_on DATE;

ALTER TABLE site_settings ADD CONSTRAINT site_settings_cancellation_tiers_array CHECK (jsonb_typeof(cancellation_tiers) = 'array');

-- ---------------------------------------------------------------------------
-- 2. Consent
-- whatsapp_consent: NULL = never asked; OPTED_IN / OPTED_OUT with when and how.
-- ---------------------------------------------------------------------------
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS whatsapp_consent TEXT CHECK (whatsapp_consent IN ('OPTED_IN', 'OPTED_OUT')),
  ADD COLUMN IF NOT EXISTS whatsapp_consent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS whatsapp_consent_source TEXT CHECK (whatsapp_consent_source IN ('WEBSITE_FORM', 'STAFF', 'WHATSAPP_REPLY')),
  ADD COLUMN IF NOT EXISTS photo_consent BOOLEAN,
  ADD COLUMN IF NOT EXISTS photo_consent_at TIMESTAMPTZ,
  -- Set when personal details were erased on request (DPDP Act). Financial records stay.
  ADD COLUMN IF NOT EXISTS anonymised_at TIMESTAMPTZ;

ALTER TABLE leads
  ADD COLUMN IF NOT EXISTS terms_version INT,
  ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS whatsapp_consent TEXT CHECK (whatsapp_consent IN ('OPTED_IN', 'OPTED_OUT')),
  ADD COLUMN IF NOT EXISTS photo_consent BOOLEAN;

-- ---------------------------------------------------------------------------
-- 3. Bookings and projects
-- ---------------------------------------------------------------------------
ALTER TABLE bookings
  -- The policies in force when the booking was confirmed. Later policy changes do not alter it.
  ADD COLUMN IF NOT EXISTS policy_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS reschedule_count INT NOT NULL DEFAULT 0 CHECK (reschedule_count >= 0),
  ADD COLUMN IF NOT EXISTS cancelled_by TEXT CHECK (cancelled_by IN ('CLIENT', 'STUDIO', 'NO_SHOW')),
  -- What the client owes for a cancelled booking. While set, it replaces the booking value.
  ADD COLUMN IF NOT EXISTS cancellation_charge NUMERIC(12,2) CHECK (cancellation_charge IS NULL OR cancellation_charge >= 0);

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS policy_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_by TEXT CHECK (cancelled_by IN ('CLIENT', 'STUDIO', 'NO_SHOW')),
  ADD COLUMN IF NOT EXISTS cancellation_charge NUMERIC(12,2) CHECK (cancellation_charge IS NULL OR cancellation_charge >= 0);

ALTER TABLE booking_items
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'OTHER'
    CHECK (kind IN ('ADDON', 'OVERTIME', 'EARLY_START', 'TRAVEL', 'EXTRA_PERSON', 'RESCHEDULE_FEE', 'OTHER')),
  ADD COLUMN IF NOT EXISTS minutes INT CHECK (minutes IS NULL OR minutes > 0),
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;
UPDATE booking_items SET kind = 'ADDON' WHERE addon_id IS NOT NULL AND kind = 'OTHER';

-- Contract value: a cancelled booking or project with a decided cancellation charge is worth
-- that charge. received − value below zero is then the refund still owed to the client.
CREATE OR REPLACE VIEW v_contracts AS
SELECT
  'BOOKING'::text AS kind,
  b.id,
  b.reference,
  b.customer_id,
  b.title,
  b.event_date AS start_date,
  b.event_date AS end_date,
  b.status,
  b.status IN ('CONFIRMED','IN_PREPARATION','IN_PROGRESS','COMPLETED','RESCHEDULED') AS is_committed,
  b.status = 'CANCELLED' AS is_cancelled,
  b.service_id,
  (CASE WHEN b.status = 'CANCELLED' AND b.cancellation_charge IS NOT NULL THEN b.cancellation_charge
        ELSE b.quoted_amount
             + COALESCE((SELECT SUM(i.quantity * i.unit_price) FROM booking_items i WHERE i.booking_id = b.id), 0)
             - b.discount_amount END)::NUMERIC(12,2) AS value,
  COALESCE((SELECT SUM(n.net_amount) FROM v_payment_net n WHERE n.booking_id = b.id AND n.project_id IS NULL), 0)::NUMERIC(12,2) AS received,
  COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.booking_id = b.id AND e.deleted_at IS NULL), 0)::NUMERIC(12,2) AS direct_expenses,
  b.created_at
FROM bookings b
WHERE b.project_id IS NULL AND b.deleted_at IS NULL
UNION ALL
SELECT
  'PROJECT'::text,
  p.id,
  p.reference,
  p.customer_id,
  p.title,
  (SELECT MIN(b.event_date) FROM bookings b WHERE b.project_id = p.id AND b.deleted_at IS NULL),
  (SELECT MAX(b.event_date) FROM bookings b WHERE b.project_id = p.id AND b.deleted_at IS NULL),
  p.status,
  p.status IN ('CONFIRMED','IN_PROGRESS','COMPLETED'),
  p.status = 'CANCELLED',
  NULL::uuid,
  (CASE WHEN p.status = 'CANCELLED' AND p.cancellation_charge IS NOT NULL THEN p.cancellation_charge
        ELSE p.agreed_amount - p.discount_amount
             + COALESCE((SELECT SUM(i.quantity * i.unit_price) FROM booking_items i JOIN bookings b ON b.id = i.booking_id
                          WHERE b.project_id = p.id AND b.deleted_at IS NULL), 0) END)::NUMERIC(12,2),
  COALESCE((SELECT SUM(n.net_amount) FROM v_payment_net n WHERE n.project_id = p.id), 0)::NUMERIC(12,2),
  COALESCE((SELECT SUM(e.amount) FROM expenses e
             WHERE e.deleted_at IS NULL
               AND (e.project_id = p.id OR e.booking_id IN (SELECT b.id FROM bookings b WHERE b.project_id = p.id))), 0)::NUMERIC(12,2),
  p.created_at
FROM projects p
WHERE p.deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 4. WhatsApp
-- ---------------------------------------------------------------------------
-- Template mapping for the WhatsApp Business (Cloud) API. Outside the 24-hour window after a
-- client's last message, WhatsApp only delivers templates approved by Meta.
ALTER TABLE message_templates
  ADD COLUMN IF NOT EXISTS wa_template_name TEXT,
  ADD COLUMN IF NOT EXISTS wa_language TEXT NOT NULL DEFAULT 'en';

-- Message log: outbound (sent by the studio) and inbound (received from clients).
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_status_check;
ALTER TABLE messages ADD CONSTRAINT messages_status_check
  CHECK (status IN ('PREPARED', 'QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'RECEIVED'));
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'OUT' CHECK (direction IN ('OUT', 'IN')),
  ADD COLUMN IF NOT EXISTS phone_normalized TEXT,
  ADD COLUMN IF NOT EXISTS provider_message_id TEXT,
  ADD COLUMN IF NOT EXISTS message_type TEXT NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS media JSONB,
  ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS error_code TEXT,
  -- Inbound only: when someone in the team opened the conversation.
  ADD COLUMN IF NOT EXISTS seen_at TIMESTAMPTZ;
-- Same rule as normalizePhone() in src/lib/format.ts: Indian numbers become 91 + 10 digits.
UPDATE messages m SET phone_normalized = CASE
    WHEN length(x.d) = 10 THEN '91' || x.d
    WHEN length(x.d) = 11 AND left(x.d, 1) = '0' THEN '91' || substr(x.d, 2)
    ELSE x.d END
  FROM (SELECT id, regexp_replace(to_address, '\D', '', 'g') AS d FROM messages) x
 WHERE x.id = m.id AND m.phone_normalized IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_provider_id ON messages(provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_phone ON messages(phone_normalized, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_unseen ON messages(created_at DESC) WHERE direction = 'IN' AND seen_at IS NULL;

-- Which client messages go out automatically, and when.
CREATE TABLE IF NOT EXISTS message_automations (
  event TEXT PRIMARY KEY,
  template_key TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT true,
  -- Timed events only: hours relative to the anchor described in CLIENT_EVENTS (src/lib/constants.ts).
  offset_hours INT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO message_automations (event, template_key, enabled, offset_hours) VALUES
  ('LEAD_RECEIVED',       'lead_received',        true,  NULL),
  ('BOOKING_CONFIRMED',   'booking_confirmed',    true,  NULL),
  ('PAYMENT_RECEIVED',    'payment_receipt',      true,  NULL),
  ('CHARGE_ADDED',        'charge_added',         true,  NULL),
  ('BOOKING_RESCHEDULED', 'booking_rescheduled',  true,  NULL),
  ('BOOKING_CANCELLED',   'booking_cancelled',    true,  NULL),
  ('ADVANCE_REMINDER',    'advance_reminder',     true,  24),
  ('BALANCE_REMINDER',    'payment_reminder',     true,  NULL),
  ('EVENT_REMINDER',      'appointment_reminder', true,  -24),
  ('THANK_YOU',           'thank_you',            false, 24)
ON CONFLICT (event) DO NOTHING;

-- Outbox: business actions record the message to send in their own transaction; a dispatcher
-- sends it afterwards. Nothing is lost if sending fails, and dedupe_key stops repeats.
CREATE TABLE IF NOT EXISTS message_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event TEXT NOT NULL REFERENCES message_automations(event),
  dedupe_key TEXT NOT NULL UNIQUE,
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
  vars JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- PENDING: waiting for the dispatcher. READY: waiting for a person to send it (no API
  -- connected, or the client has not agreed to automatic messages). SENT / SKIPPED / FAILED: done.
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'READY', 'SENT', 'SKIPPED', 'FAILED')),
  send_after TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempts INT NOT NULL DEFAULT 0,
  last_error TEXT,
  skip_reason TEXT,
  message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_outbox_due ON message_outbox(send_after) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_outbox_ready ON message_outbox(created_at DESC) WHERE status = 'READY';
CREATE INDEX IF NOT EXISTS idx_outbox_booking ON message_outbox(booking_id);

-- Webhook health, shown in Settings → Integrations.
CREATE TABLE IF NOT EXISTS integration_events (
  id BIGSERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_integration_events ON integration_events(provider, created_at DESC);
