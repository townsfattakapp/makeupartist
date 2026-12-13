-- 011_quotations.sql
-- Quotations: the written price a client receives before their date is reserved.
--
-- A quotation is made from a standalone booking or from a project (whose sessions are bookings)
-- and keeps a copy of everything it said (doc): the lines, discount, total, advance, dates, terms
-- and the studio's details on the day it was made. Later edits to the booking never rewrite a
-- quotation the client already has; the team makes a new one (revision 2, 3, …) instead, and the
-- newest one that was not withdrawn is the current one.
--
-- A quotation is never a booking: it does not hold the date, and its total is not money received.
-- The client opens it through an unguessable link (token); the page is not listed anywhere.

CREATE TABLE IF NOT EXISTS quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID REFERENCES bookings(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  revision INT NOT NULL CHECK (revision > 0),
  number TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE CHECK (length(token) >= 32),
  total NUMERIC(12,2) NOT NULL CHECK (total > 0),
  advance_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (advance_amount >= 0 AND advance_amount <= total),
  valid_until DATE,
  doc JSONB NOT NULL,
  sent_at TIMESTAMPTZ,
  sent_via TEXT CHECK (sent_via IN ('WHATSAPP_API', 'WHATSAPP_LINK', 'OTHER')),
  withdrawn_at TIMESTAMPTZ,
  withdrawn_reason TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((booking_id IS NULL) <> (project_id IS NULL)),
  UNIQUE (booking_id, revision),
  UNIQUE (project_id, revision)
);

CREATE INDEX IF NOT EXISTS quotations_customer_idx ON quotations (customer_id);

-- The quotation message now carries the link to the full quotation and how long the price holds.
-- Only the original wording is replaced: a template the studio edited, or one matched to a
-- Meta-approved template, is left as it is.
UPDATE message_templates
   SET body = E'Hi {{customer_name}}, as discussed, the quotation for {{service}} on {{event_date}} is {{amount}}. An advance of {{advance_amount}} confirms the date. The price holds until {{valid_until}}. Reference: {{reference}}.\n\nSee the full quotation: {{quotation_link}}',
       updated_at = now()
 WHERE key = 'quotation'
   AND wa_template_name IS NULL
   AND body = 'Hi {{customer_name}}, as discussed, the quotation for {{service}} on {{event_date}} is {{amount}}. An advance of {{advance_amount}} confirms the date. Reference: {{reference}}.';
