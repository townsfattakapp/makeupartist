import { expect, test } from '@playwright/test';
import { many, one } from '@/lib/server/db';
import { bookingRequestSchema, recordBookingRequest, type BookingRequestInput } from '@/app/(site)/book/request';
import { publicAvailability } from '@/lib/availability';
import { todayISO } from '@/lib/format';
import { loadBlocks, loadHeld } from '@/lib/server/domain/bookings';
import { recordWhatsappConsent } from '@/lib/server/domain/consent';
import { createCustomer } from '@/lib/server/domain/customers';
import { convertLead, getLead } from '@/lib/server/domain/leads';
import { enqueueClientMessage } from '@/lib/server/domain/outbox';
import { loadSettings } from '@/lib/server/domain/settings';
import { dayFor, owner, serviceId, uniquePhone } from '../support/fixtures';

// A website booking request records which policy version the client agreed to and their own
// choices on WhatsApp updates and photos, queues one "request received" message, and converting
// the lead carries those choices onto the customer without overwriting a newer decision.

test.describe.configure({ mode: 'serial' });

/** The first date in this file's slot that the website would still offer. */
async function openDate(slot: number): Promise<string> {
  const s = await loadSettings();
  const rules = {
    dailyCapacity: s.dailyCapacity,
    travelBufferMinutes: s.travelBufferMinutes,
    defaultSessionMinutes: s.defaultSessionMinutes,
    workingDays: s.workingDays,
    minNoticeDays: s.minNoticeDays,
    bookingWindowMonths: s.bookingWindowMonths,
  };
  for (let k = 0; k < 7; k++) {
    const d = dayFor(slot, k);
    const [held, blocks] = await Promise.all([loadHeld(d, d), loadBlocks(d, d)]);
    const state = publicAvailability(d, d, todayISO(), { rules, held, blocks })[d];
    if (state === 'available' || state === 'limited') return d;
  }
  throw new Error(`No open date near slot ${slot}`);
}

async function request(overrides: Partial<BookingRequestInput>): Promise<BookingRequestInput> {
  return {
    serviceId: await serviceId(),
    packageId: null,
    addonIds: [],
    eventType: 'Bridal',
    peopleCount: 1,
    date: await openDate(40),
    timeMode: 'READY_BY',
    time: '',
    flexible: true,
    locationType: 'ON_LOCATION',
    venue: '',
    area: 'Pune',
    name: 'Consent Bride',
    phone: uniquePhone(),
    whatsappSame: true,
    whatsapp: '',
    email: '',
    notes: '',
    heardFrom: '',
    consent: true,
    whatsappUpdates: false,
    photoConsent: false,
    website: '',
    startedAt: Date.now() - 60_000,
    ...overrides,
  };
}

let optedInLeadId = '';

test('a website request records the policy version and the client’s choices', async () => {
  const settings = await loadSettings();
  const input = await request({ whatsappUpdates: true, photoConsent: true });
  const { leadId } = await recordBookingRequest(bookingRequestSchema.parse(input));
  optedInLeadId = leadId;
  const lead = await getLead(leadId);
  expect(lead?.termsVersion).toBe(settings.policiesVersion);
  expect(lead?.termsAcceptedAt).not.toBeNull();
  expect(lead?.whatsappConsent).toBe('OPTED_IN');
  expect(lead?.photoConsent).toBe(true);
});

test('options left unticked are recorded as no; the policy agreement itself is required', async () => {
  const { leadId } = await recordBookingRequest(bookingRequestSchema.parse(await request({ name: 'Unticked Bride' })));
  const lead = await getLead(leadId);
  expect(lead?.termsVersion).not.toBeNull();
  expect(lead?.whatsappConsent).toBeNull();
  expect(lead?.photoConsent).toBe(false);

  const refused = bookingRequestSchema.safeParse({ ...(await request({})), consent: false });
  expect(refused.success).toBe(false);
  expect(refused.error?.issues.some((i) => i.path[0] === 'consent')).toBe(true);
});

test('the “request received” message is queued exactly once', async () => {
  const rows = () => many(`SELECT id, status FROM message_outbox WHERE lead_id = $1 AND event = 'LEAD_RECEIVED'`, [optedInLeadId]);
  expect(await rows()).toHaveLength(1);
  const again = await enqueueClientMessage({ event: 'LEAD_RECEIVED', dedupeKey: `LEAD_RECEIVED:${optedInLeadId}`, links: { leadId: optedInLeadId } });
  expect(again).toBe(false);
  expect(await rows()).toHaveLength(1);
});

test('converting the lead carries WhatsApp and photo consent onto the new customer', async () => {
  const me = await owner();
  const lead = (await getLead(optedInLeadId))!;
  const res = await convertLead(
    optedInLeadId,
    { mode: 'BOOKING', title: 'Consent wedding', eventDate: lead.eventDate!, peopleCount: 1, amount: 40000, status: 'QUOTATION_SENT', assignees: [] },
    me,
  );
  const c = await one(`SELECT whatsapp_consent, whatsapp_consent_source, whatsapp_consent_at, photo_consent, photo_consent_at FROM customers WHERE id = $1`, [res.customerId]);
  expect(c?.whatsapp_consent).toBe('OPTED_IN');
  expect(c?.whatsapp_consent_source).toBe('WEBSITE_FORM');
  expect(c?.whatsapp_consent_at).not.toBeNull();
  expect(c?.photo_consent).toBe(true);
  // Dated when the client decided, not when the team converted the lead.
  expect(new Date(c!.photo_consent_at).toISOString()).toBe(lead.termsAcceptedAt);
});

test('a newer opt-out on the customer is not overwritten by the older choice on the lead', async () => {
  const me = await owner();
  const { leadId } = await recordBookingRequest(bookingRequestSchema.parse(await request({ name: 'Changed Mind', whatsappUpdates: true, photoConsent: true })));
  // Later, the client tells the team they do not want WhatsApp messages or photos shared.
  const customer = await createCustomer({ name: 'Changed Mind', phone: uniquePhone() }, me);
  await recordWhatsappConsent({ consent: 'OPTED_OUT', source: 'STAFF', customerId: customer.id }, me);
  await one(`UPDATE customers SET photo_consent = false, photo_consent_at = now() WHERE id = $1`, [customer.id]);

  const lead = (await getLead(leadId))!;
  await convertLead(
    leadId,
    { mode: 'BOOKING', customerId: customer.id, title: 'Changed mind booking', eventDate: lead.eventDate!, peopleCount: 1, amount: 30000, status: 'QUOTATION_SENT', assignees: [] },
    me,
  );
  const c = await one(`SELECT whatsapp_consent, photo_consent FROM customers WHERE id = $1`, [customer.id]);
  expect(c?.whatsapp_consent).toBe('OPTED_OUT');
  expect(c?.photo_consent).toBe(false);
});
