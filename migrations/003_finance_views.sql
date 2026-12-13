-- 003_finance_views.sql
-- One definition of contract value, cash received and balance, used by every screen and report.
--
-- A "contract" is either a standalone booking or a project (whose sessions are bookings).
--   value    = quoted/agreed amount + extra charges (booking_items) − discount
--   received = payments − refunds (voided payments excluded)
--   balance  = value − received   (negative means the customer has overpaid)
-- Payments for a project's sessions carry project_id, so they are counted once, on the project.

CREATE OR REPLACE VIEW v_payment_net AS
SELECT p.*, CASE WHEN p.kind = 'REFUND' THEN -p.amount ELSE p.amount END AS net_amount
FROM payments p
WHERE p.voided_at IS NULL;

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
  (b.quoted_amount
     + COALESCE((SELECT SUM(i.quantity * i.unit_price) FROM booking_items i WHERE i.booking_id = b.id), 0)
     - b.discount_amount)::NUMERIC(12,2) AS value,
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
  (p.agreed_amount - p.discount_amount
     + COALESCE((SELECT SUM(i.quantity * i.unit_price) FROM booking_items i JOIN bookings b ON b.id = i.booking_id
                  WHERE b.project_id = p.id AND b.deleted_at IS NULL), 0))::NUMERIC(12,2),
  COALESCE((SELECT SUM(n.net_amount) FROM v_payment_net n WHERE n.project_id = p.id), 0)::NUMERIC(12,2),
  COALESCE((SELECT SUM(e.amount) FROM expenses e
             WHERE e.deleted_at IS NULL
               AND (e.project_id = p.id OR e.booking_id IN (SELECT b.id FROM bookings b WHERE b.project_id = p.id))), 0)::NUMERIC(12,2),
  p.created_at
FROM projects p
WHERE p.deleted_at IS NULL;
