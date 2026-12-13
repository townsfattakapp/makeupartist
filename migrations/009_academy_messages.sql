-- Academy applicants on WhatsApp.
-- An application from the website queues an "application received" message, exactly like a
-- booking request does; the dispatcher sends it only to applicants who agreed to WhatsApp
-- updates (otherwise it waits in Ready to send for a person). STOP and START replies reach
-- applications too, and a message from an applicant is not mistaken for a new booking enquiry.

ALTER TABLE message_outbox
  ADD COLUMN IF NOT EXISTS academy_application_id UUID REFERENCES academy_applications(id) ON DELETE SET NULL;

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS academy_application_id UUID REFERENCES academy_applications(id) ON DELETE SET NULL;

ALTER TABLE academy_applications
  ADD COLUMN IF NOT EXISTS whatsapp_consent_at TIMESTAMPTZ;

-- The number the applicant gave for WhatsApp (or their phone), as 91XXXXXXXXXX: what inbound
-- messages and consent are matched on.
ALTER TABLE academy_applications
  ADD COLUMN IF NOT EXISTS whatsapp_normalized TEXT;
UPDATE academy_applications
   SET whatsapp_normalized = CASE  -- same rules as normalizePhone() in src/lib/format.ts
         WHEN length(d) = 11 AND left(d, 1) = '0' THEN '91' || right(d, 10)
         WHEN length(d) = 10 THEN '91' || d
         WHEN length(d) >= 8 THEN d
       END
  FROM (SELECT id AS aid, regexp_replace(coalesce(whatsapp, phone, ''), '\D', '', 'g') AS d FROM academy_applications) n
 WHERE n.aid = academy_applications.id AND whatsapp_normalized IS NULL;
CREATE INDEX IF NOT EXISTS idx_academy_applications_whatsapp ON academy_applications(whatsapp_normalized) WHERE deleted_at IS NULL;

INSERT INTO message_automations (event, template_key, enabled, offset_hours) VALUES
  ('ACADEMY_APPLICATION_RECEIVED', 'academy_application_received', true, NULL)
ON CONFLICT (event) DO NOTHING;
