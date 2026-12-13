import 'server-only';
import { getPool, many, type Queryable } from '../db';
import type { SessionUser } from '../auth/session';
import { addAcademyApplicationEvent, addActivity } from './activities';
import { WHATSAPP_CONSENT_SOURCES, type WhatsappConsent, type WhatsappConsentSource } from '@/lib/constants';

// WhatsApp consent. WhatsApp's Business Policy requires a client's agreement before a business
// starts a conversation, and an opt-out must be honoured everywhere that number appears.
// The latest decision wins: a fresh "yes" on the booking form after an earlier STOP counts.

/**
 * Record a client's WhatsApp decision. With phoneNormalized, every customer, lead and academy
 * application with that number is updated (an opt-out by phone covers them all); otherwise only
 * the given customer/lead.
 */
export async function recordWhatsappConsent(
  input: {
    consent: WhatsappConsent;
    source: WhatsappConsentSource;
    customerId?: string | null;
    leadId?: string | null;
    phoneNormalized?: string | null;
  },
  user: SessionUser | null,
  db: Queryable = getPool(),
): Promise<{ customers: string[]; leads: string[]; applications: string[] }> {
  const customers = await many<{ id: string }>(
    `UPDATE customers SET whatsapp_consent = $1, whatsapp_consent_at = now(), whatsapp_consent_source = $2, updated_at = now()
      WHERE deleted_at IS NULL AND (id = $3::uuid OR ($4::text IS NOT NULL AND (phone_normalized = $4 OR regexp_replace(coalesce(whatsapp, ''), '\\D', '', 'g') IN ($4, right($4, 10)))))
      RETURNING id`,
    [input.consent, input.source, input.customerId ?? null, input.phoneNormalized ?? null],
    db,
  );
  const leads = await many<{ id: string }>(
    `UPDATE leads SET whatsapp_consent = $1, updated_at = now()
      WHERE deleted_at IS NULL AND (id = $2::uuid OR ($3::text IS NOT NULL AND phone_normalized = $3))
      RETURNING id`,
    [input.consent, input.leadId ?? null, input.phoneNormalized ?? null],
    db,
  );
  // Academy applicants answer by phone only (STOP / START on WhatsApp).
  const applications = input.phoneNormalized
    ? await many<{ id: string }>(
        `UPDATE academy_applications SET whatsapp_consent = $1, whatsapp_consent_at = now(), updated_at = now()
          WHERE deleted_at IS NULL AND whatsapp_normalized = $2 AND whatsapp_consent IS DISTINCT FROM $1
          RETURNING id`,
        [input.consent, input.phoneNormalized],
        db,
      )
    : [];
  const text =
    input.consent === 'OPTED_IN'
      ? `Client agreed to booking updates on WhatsApp (${WHATSAPP_CONSENT_SOURCES[input.source].toLowerCase()}).`
      : `Client opted out of WhatsApp messages (${WHATSAPP_CONSENT_SOURCES[input.source].toLowerCase()}). No automatic messages will be sent.`;
  for (const c of customers) await addActivity('SYSTEM', text, { customerId: c.id }, user, db);
  for (const l of leads) if (!customers.length || l.id === input.leadId) await addActivity('SYSTEM', text, { leadId: l.id }, user, db);
  const by = { id: user?.id ?? null, name: user?.name ?? 'WhatsApp' };
  const appText = input.consent === 'OPTED_IN' ? 'Applicant agreed to updates on WhatsApp (replied START).' : 'Applicant opted out of WhatsApp messages (replied STOP).';
  for (const a of applications) await addAcademyApplicationEvent(a.id, 'SYSTEM', appText, by, db);
  return { customers: customers.map((c) => c.id), leads: leads.map((l) => l.id), applications: applications.map((a) => a.id) };
}

/**
 * The WhatsApp decision that applies to a client: an opt-out on any matching record wins,
 * then an opt-in on the customer or lead, else null (never asked).
 */
export async function whatsappConsentFor(
  where: { customerId?: string | null; leadId?: string | null; academyApplicationId?: string | null; phoneNormalized?: string | null },
  db: Queryable = getPool(),
): Promise<WhatsappConsent | null> {
  const rows = await many<{ consent: WhatsappConsent | null }>(
    `SELECT whatsapp_consent AS consent FROM customers
      WHERE deleted_at IS NULL AND (id = $1::uuid OR ($3::text IS NOT NULL AND phone_normalized = $3))
     UNION ALL
     SELECT whatsapp_consent FROM leads
      WHERE deleted_at IS NULL AND (id = $2::uuid OR ($3::text IS NOT NULL AND phone_normalized = $3))
     UNION ALL
     SELECT whatsapp_consent FROM academy_applications
      WHERE deleted_at IS NULL AND (id = $4::uuid OR ($3::text IS NOT NULL AND whatsapp_normalized = $3))`,
    [where.customerId ?? null, where.leadId ?? null, where.phoneNormalized ?? null, where.academyApplicationId ?? null],
    db,
  );
  if (rows.some((r) => r.consent === 'OPTED_OUT')) return 'OPTED_OUT';
  if (rows.some((r) => r.consent === 'OPTED_IN')) return 'OPTED_IN';
  return null;
}
