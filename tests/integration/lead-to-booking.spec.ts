import { expect, test } from '@playwright/test';
import { many, one } from '@/lib/server/db';
import { convertLead, createLead, findLeadDuplicates, getLead, listLeads, logLeadContact, setLeadStatus, updateLead } from '@/lib/server/domain/leads';
import { getBooking, loadHeld } from '@/lib/server/domain/bookings';
import { listNotifications } from '@/lib/server/domain/notifications';
import { listTasks } from '@/lib/server/domain/tasks';
import { asRole, dayFor, owner, serviceId, uniquePhone } from '../support/fixtures';

// Scenarios 1–5: a customer enquires, the studio is told, follows up, quotes, and converts the lead.
// Throughout, a lead or an unconfirmed booking never holds a date.

test.describe.configure({ mode: 'serial' });

const eventDate = dayFor(1);
const phone = uniquePhone();
let leadId = '';

test('1. a website enquiry becomes a new lead with a reference and a first follow-up', async () => {
  const svc = await serviceId();
  const lead = await createLead(
    { name: 'Integration Bride', phone, email: 'bride.integration@example.test', source: 'WEBSITE', serviceId: svc, eventType: 'Wedding', eventDate, location: 'Pune', peopleCount: 3, message: 'Morning ceremony' },
    null,
  );
  leadId = lead.id;
  expect(lead.reference).toMatch(/^KP-L\d{2}-\d{4}$/);
  expect(lead.duplicate).toBe(false);

  const saved = await getLead(lead.id);
  expect(saved?.status).toBe('NEW');
  expect(saved?.source).toBe('WEBSITE');
  const tasks = await listTasks({ leadId: lead.id, status: 'OPEN' });
  expect(tasks.map((t) => t.type)).toEqual(['FOLLOW_UP']);
});

test('2. staff who handle leads are notified; staff who do not are not', async () => {
  const me = await owner();
  const { items } = await listNotifications(me.id);
  expect(items.some((n) => n.type === 'NEW_LEAD' && n.link === `/admin/leads/${leadId}`)).toBe(true);

  const artistNotes = await many(`SELECT n.id FROM notifications n JOIN users u ON u.id = n.user_id WHERE u.role = 'ARTIST' AND n.link = $1`, [`/admin/leads/${leadId}`]);
  expect(artistNotes).toHaveLength(0);
});

test('a second enquiry from the same phone is flagged as a duplicate', async () => {
  const again = await createLead({ name: 'Integration Bride (again)', phone: `+91 ${phone}`, source: 'INSTAGRAM' }, null);
  expect(again.duplicate).toBe(true);
  const lead = (await getLead(leadId))!;
  const dups = await findLeadDuplicates(lead);
  expect(dups.leads.map((l) => l.id)).toContain(again.id);
});

test('3. logging a call moves a new lead to contacted and completes the due follow-up', async () => {
  const me = await owner();
  // Make the first follow-up due now so "complete follow-ups" applies to it.
  await one(`UPDATE tasks SET due_at = now() WHERE lead_id = $1 AND status = 'OPEN'`, [leadId]);
  await logLeadContact(leadId, { type: 'CALL', body: 'Spoke to the bride; sending a quote.', completeFollowUps: true }, me);
  const lead = await getLead(leadId);
  expect(lead?.status).toBe('CONTACTED');
  expect(await listTasks({ leadId, status: 'OPEN' })).toHaveLength(0);
  const acts = await many<{ type: string }>(`SELECT type FROM activities WHERE lead_id = $1 ORDER BY created_at`, [leadId]);
  expect(acts.map((a) => a.type)).toEqual(expect.arrayContaining(['SYSTEM', 'CALL', 'STATUS_CHANGE']));
});

test('4. sending a quotation records the amount and the stage', async () => {
  const me = await owner();
  const lead = (await getLead(leadId))!;
  await updateLead(
    leadId,
    { name: lead.name, phone: lead.phone, email: lead.email, source: lead.source, serviceId: lead.serviceId, eventType: lead.eventType, eventDate: lead.eventDate, location: lead.location, peopleCount: lead.peopleCount, quotedAmount: 52000, message: lead.message },
    me,
  );
  await setLeadStatus(leadId, 'QUOTATION_SENT', { note: 'Quote sent on WhatsApp' }, me);
  const after = await getLead(leadId);
  expect(after?.status).toBe('QUOTATION_SENT');
  expect(after?.quotedAmount).toBe(52000);

  // A lead can't be marked lost without a reason, and "converted" only happens through conversion.
  await expect(setLeadStatus(leadId, 'LOST', {}, me)).rejects.toThrow(/reason/i);
  await expect(setLeadStatus(leadId, 'CONVERTED', {}, me)).rejects.toThrow();
});

test('5. converting the lead creates the customer and a booking that does not hold the date yet', async () => {
  const me = await owner();
  const before = await loadHeld(eventDate, eventDate);

  const result = await convertLead(
    leadId,
    { mode: 'BOOKING', title: 'Wedding makeup', eventDate, startTime: '07:00', location: 'Pune', serviceId: await serviceId(), peopleCount: 3, amount: 52000, status: 'AWAITING_ADVANCE', assignees: [] },
    me,
  );
  expect(result.bookingId).toBeTruthy();
  const lead = await getLead(leadId);
  expect(lead?.status).toBe('CONVERTED');
  expect(lead?.convertedBookingId).toBe(result.bookingId);
  expect(lead?.customerId).toBe(result.customerId);

  const booking = await getBooking(result.bookingId!);
  expect(booking?.status).toBe('AWAITING_ADVANCE');
  expect(booking?.customerId).toBe(result.customerId);
  expect(booking?.quotedAmount).toBe(52000);

  // Awaiting advance is a request, not a confirmed booking: availability is unchanged.
  expect(await loadHeld(eventDate, eventDate)).toEqual(before);

  // A converted lead leaves the open pipeline.
  const open = await listLeads({ status: ['NEW', 'CONTACTED', 'QUOTATION_SENT'], q: 'Integration Bride' });
  expect(open.rows.map((l) => l.id)).not.toContain(leadId);
});

test('roles without confirm rights cannot convert straight into a confirmed booking', async () => {
  const me = await owner();
  const other = await createLead({ name: 'Integration Second', phone: uniquePhone(), source: 'REFERRAL', eventDate: dayFor(1, 1) }, me);
  await expect(
    convertLead(
      other.id,
      { mode: 'BOOKING', title: 'Party makeup', eventDate: dayFor(1, 1), startTime: '10:00', peopleCount: 1, amount: 8000, status: 'CONFIRMED', assignees: [] },
      asRole(me, 'ASSISTANT'),
    ),
  ).rejects.toThrow();
  expect((await getLead(other.id))?.status).toBe('NEW');
});
