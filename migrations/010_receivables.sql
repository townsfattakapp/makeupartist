-- Receivables: everything still owed to the studio, in one place.
--
-- Until now "still to collect" meant confirmed bookings and projects only. Two kinds of money
-- owed were missing:
--   * the unpaid part of a cancellation charge (a cancelled booking or project whose charge has
--     been decided, where less than the charge was paid), and
--   * academy course fees still due from current students.
--
-- v_contracts stays the single definition of booking and project money; academy fees are not
-- added to it, so "booked value", conversion and the other booking reports never include course
-- fees. v_academy_fees defines course-fee money per enrolment, and v_receivables brings the three
-- kinds of money owed together for the receivables list, its totals and "Balance due".
--
-- Charges on a cancelled project session (decision): they keep counting in the project value.
-- A project is one agreement priced on the project; cancelling one session only releases its
-- date. If the client will not pay for that session's extras, lower the project's agreed amount
-- or add a discount on the project.

-- 1. v_contracts: + cancellation_decided (cancelled, and the charge kept has been decided).
--    Columns are appended at the end, as CREATE OR REPLACE VIEW requires.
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
  b.created_at,
  (b.status = 'CANCELLED' AND b.cancellation_charge IS NOT NULL) AS cancellation_decided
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
  p.created_at,
  (p.status = 'CANCELLED' AND p.cancellation_charge IS NOT NULL)
FROM projects p
WHERE p.deleted_at IS NULL;

-- 2. Course fees per enrolment. value is NULL while no fee has been agreed (fee on request).
--    received: cash in minus refunds, voided payments excluded.
CREATE OR REPLACE VIEW v_academy_fees AS
SELECT
  e.id,
  e.customer_id,
  e.batch_id,
  b.course_id,
  c.title AS course_title,
  b.label AS batch_label,
  b.start_date,
  b.end_date,
  e.status,
  -- Students who dropped out are not chased for the rest of the fee; a refund, if one is due,
  -- is recorded on the enrolment.
  e.status IN ('ENROLLED', 'COMPLETED') AS is_current,
  (e.fee_agreed - e.discount)::NUMERIC(12,2) AS value,
  COALESCE((SELECT SUM(CASE WHEN p.kind = 'REFUND' THEN -p.amount ELSE p.amount END)
              FROM payments p WHERE p.enrolment_id = e.id AND p.voided_at IS NULL), 0)::NUMERIC(12,2) AS received,
  a.reference AS application_reference,
  e.created_at
FROM academy_enrolments e
JOIN academy_batches b ON b.id = e.batch_id
JOIN academy_courses c ON c.id = b.course_id
LEFT JOIN academy_applications a ON a.id = e.application_id;

-- 3. Everything that can be owed. Filter on value - received > 0 for what is still to collect.
--    reason: BALANCE (confirmed booking or project), CANCELLATION_CHARGE (cancelled, charge
--    decided), ACADEMY_FEE (current student with an agreed fee).
CREATE OR REPLACE VIEW v_receivables AS
SELECT vc.kind, vc.id, vc.reference, vc.title, vc.customer_id, vc.start_date, vc.end_date, vc.status,
       CASE WHEN vc.is_committed THEN 'BALANCE' ELSE 'CANCELLATION_CHARGE' END AS reason,
       vc.value, vc.received
  FROM v_contracts vc
 WHERE vc.is_committed OR vc.cancellation_decided
UNION ALL
SELECT 'ENROLMENT', f.id, COALESCE(f.application_reference, ''),
       f.course_title || COALESCE(' · ' || NULLIF(f.batch_label, ''), ''),
       f.customer_id, f.start_date, f.end_date, f.status, 'ACADEMY_FEE', f.value, f.received
  FROM v_academy_fees f
 WHERE f.is_current AND f.value IS NOT NULL;
