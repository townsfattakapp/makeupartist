import { expect, test } from '@playwright/test';
import { exec, many, one } from '@/lib/server/db';
import { cancelBooking, createBooking, getBooking, setBookingStatus, type BookingInput } from '@/lib/server/domain/bookings';
import { addBookingCharge } from '@/lib/server/domain/charges';
import { createProject } from '@/lib/server/domain/projects';
import { eraseCustomer } from '@/lib/server/domain/customers';
import { messageContext, renderTemplate } from '@/lib/server/domain/messages';
import {
  createQuotation,
  listQuotations,
  markQuotationSent,
  noteQuotationMessage,
  quotationDraft,
  quotationForClient,
  quotationSummary,
  withdrawQuotation,
} from '@/lib/server/domain/quotations';
import { addDays, formatDate, money, todayISO } from '@/lib/format';
import { quotationUrl } from '@/lib/quotation';
import { withoutEmptyOptional } from '@/lib/whatsapp';
import { accountant, artistUser, dayFor, newCustomer, owner } from '../support/fixtures';

// Quotations: the written price a client receives. A quotation never holds the date and never
// counts as money received; the client keeps exactly the version that was sent.

test.describe.configure({ mode: 'serial' });

const day = dayFor(56);
let original: Record<string, unknown> | null = null;

test.beforeAll(async () => {
  original = await one(`SELECT advance_percent, quote_validity_days, balance_due_days_before, advance_refundable FROM site_settings LIMIT 1`);
  // Example policy values for these tests only.
  await exec(`UPDATE site_settings SET advance_percent = 30, quote_validity_days = 7, balance_due_days_before = 3, advance_refundable = false`);
});

test.afterAll(async () => {
  if (!original) return;
  await exec(`UPDATE site_settings SET advance_percent = $1, quote_validity_days = $2, balance_due_days_before = $3, advance_refundable = $4`, [
    original.advance_percent,
    original.quote_validity_days,
    original.balance_due_days_before,
    original.advance_refundable,
  ]);
});

async function booking(over: Partial<BookingInput> = {}) {
  const me = await owner();
  const c = await newCustomer(`Quote ${Math.random().toString(36).slice(2, 7)}`, me);
  const b = await createBooking(
    {
      customerId: c.id,
      title: 'Bridal makeup',
      eventDate: day,
      startTime: '06:00',
      endTime: '09:00',
      location: 'Chhindwara',
      peopleCount: 1,
      quotedAmount: 40000,
      discountAmount: 2000,
      status: 'INQUIRY',
      assignees: [],
      items: [{ description: 'Hair extensions', quantity: 2, unitPrice: 1500 }],
      ...over,
    },
    me,
  );
  return { id: b.id, reference: b.reference, customerId: c.id };
}

test('a quotation lists every line, adds up to the booking value and takes the policy defaults', async () => {
  const b = await booking();
  const draft = await quotationDraft({ kind: 'BOOKING', id: b.id });
  expect(draft).not.toBeNull();
  const d = draft!;
  expect(d.blocked).toBeNull();
  expect(d.doc.lines.map((l) => [l.description, l.quantity, l.amount])).toEqual([
    ['Bridal makeup', 1, 40000],
    ['Hair extensions', 2, 3000],
  ]);
  expect(d.doc.subtotal).toBe(43000);
  expect(d.doc.discount).toBe(2000);
  expect(d.doc.total).toBe(41000);
  const value = await one<{ value: number }>(`SELECT value FROM v_contracts WHERE kind = 'BOOKING' AND id = $1`, [b.id]);
  expect(d.doc.total).toBe(value!.value);
  // 30% advance in whole rupees; the price holds 7 days.
  expect(d.defaults.advance).toBe(12300);
  expect(d.doc.validUntil).toBe(addDays(todayISO(), 7));

  const me = await owner();
  const q = await createQuotation({ kind: 'BOOKING', id: b.id }, { note: 'Travel within Chhindwara is included.' }, me);
  expect(q.number).toBe(`${b.reference}-Q1`);
  expect(q.token.length).toBeGreaterThanOrEqual(32);

  const [row] = await listQuotations({ kind: 'BOOKING', id: b.id });
  expect(row.state).toBe('CURRENT');
  expect(row.total).toBe(41000);
  expect(row.advance).toBe(12300);
  expect(row.sentAt).toBeNull();
  expect(row.doc.note).toBe('Travel within Chhindwara is included.');
  expect(row.doc.terms[0]).toContain('reserved once you accept this quotation and the advance of ₹12,300 is received');
  expect(row.doc.terms.join(' ')).toContain('not refundable');
  expect(row.doc.terms.join(' ')).toContain(`The balance of ₹28,700 is due by ${formatDate(addDays(day, -3), 'long')}`);
  expect(row.doc.terms.join(' ')).toContain(`This price holds until ${formatDate(addDays(todayISO(), 7), 'long')}`);

  // Making a quotation reserves nothing and changes nothing on the booking.
  const after = await getBooking(b.id);
  expect(after!.status).toBe('INQUIRY');
  const payments = await one<{ n: number }>(`SELECT count(*) AS n FROM payments WHERE booking_id = $1`, [b.id]);
  expect(payments!.n).toBe(0);
  const activity = await one<{ body: string }>(`SELECT body FROM activities WHERE booking_id = $1 AND type = 'QUOTATION' ORDER BY created_at DESC LIMIT 1`, [b.id]);
  expect(activity!.body).toContain(`${q.number} made: ₹41,000`);
});

test('the quotation message carries the link, its own amounts and the end date', async () => {
  const b = await booking();
  const me = await owner();
  const q = await createQuotation({ kind: 'BOOKING', id: b.id }, { advance: 10000 }, me);
  const ctx = await messageContext({ quotationId: q.id });
  expect(ctx.bookingId).toBe(b.id);
  expect(ctx.vars.quotation_link).toBe(quotationUrl(q.token));
  expect(ctx.vars.quotation_number).toBe(q.number);
  expect(ctx.vars.amount).toBe(money(41000));
  expect(ctx.vars.advance_amount).toBe(money(10000));
  expect(ctx.vars.valid_until).toBe(formatDate(addDays(todayISO(), 7), 'long'));

  const tpl = await one<{ body: string }>(`SELECT body FROM message_templates WHERE key = 'quotation'`);
  const text = renderTemplate(withoutEmptyOptional(tpl!.body, ctx.vars, ctx.optional), ctx.vars);
  expect(text).toContain(quotationUrl(q.token));
  expect(text).toContain('₹41,000');
  expect(text).toContain('An advance of ₹10,000 confirms the date.');
  expect(text).not.toContain('[');

  // From a booking with no quotation, the link and end-date sentences are left out instead of "[…]".
  const plain = await messageContext({ bookingId: b.id });
  const quick = renderTemplate(withoutEmptyOptional(tpl!.body, plain.vars, plain.optional), plain.vars);
  expect(quick).not.toContain('[');
  expect(quick).not.toContain('See the full quotation');
  expect(quick).not.toContain('price holds');
});

test('sending moves an early booking to "Quotation sent" and nothing further', async () => {
  const b = await booking();
  const me = await owner();
  const q = await createQuotation({ kind: 'BOOKING', id: b.id }, {}, me);
  // A message without the quotation's link or template does not count as sending it.
  expect(await noteQuotationMessage(q.id, { body: 'Hello!', templateKey: 'follow_up', via: 'WHATSAPP_LINK' }, me)).toBe(false);
  expect((await getBooking(b.id))!.status).toBe('INQUIRY');

  expect(await noteQuotationMessage(q.id, { body: `See ${quotationUrl(q.token)}`, templateKey: null, via: 'WHATSAPP_LINK' }, me)).toBe(true);
  const sent = await getBooking(b.id);
  expect(sent!.status).toBe('QUOTATION_SENT');
  const [row] = await listQuotations({ kind: 'BOOKING', id: b.id });
  expect(row.sentAt).not.toBeNull();
  expect(row.sentVia).toBe('WHATSAPP_LINK');
  const statusLog = await many(`SELECT body FROM activities WHERE booking_id = $1 AND type = 'STATUS_CHANGE'`, [b.id]);
  expect(statusLog.some((a) => /Quotation sent/.test(a.body))).toBe(true);

  // A confirmed booking keeps its status when a revised quotation is sent.
  await setBookingStatus(b.id, 'CONFIRMED', null, me);
  const q2 = await createQuotation({ kind: 'BOOKING', id: b.id }, {}, me);
  await markQuotationSent(q2.id, 'OTHER', me);
  expect((await getBooking(b.id))!.status).toBe('CONFIRMED');
  const [latest] = await listQuotations({ kind: 'BOOKING', id: b.id });
  expect(latest.state).toBe('ACCEPTED');
});

test('the client keeps the version sent; a changed booking needs a new quotation, which replaces the old one', async () => {
  const b = await booking();
  const me = await owner();
  const q1 = await createQuotation({ kind: 'BOOKING', id: b.id }, {}, me);
  expect((await quotationSummary({ kind: 'BOOKING', id: b.id })).stale).toBe(false);

  await addBookingCharge(b.id, { kind: 'TRAVEL', description: 'Travel to Nagpur', quantity: 1, unitPrice: 2500 }, me);
  const summary = await quotationSummary({ kind: 'BOOKING', id: b.id });
  expect(summary.stale).toBe(true);
  // The stored quotation still says what was sent.
  expect(summary.latest!.total).toBe(41000);
  expect(summary.latest!.doc.lines).toHaveLength(2);

  const q2 = await createQuotation({ kind: 'BOOKING', id: b.id }, { validUntil: null }, me);
  expect(q2.number).toBe(`${b.reference}-Q2`);
  const old = await quotationForClient(q1.token);
  expect(old!.row.state).toBe('REPLACED');
  expect(old!.latestToken).toBe(q2.token);
  const fresh = await quotationForClient(q2.token);
  expect(fresh!.row.state).toBe('CURRENT');
  expect(fresh!.row.total).toBe(43500);
  expect(fresh!.row.validUntil).toBeNull();
  expect(fresh!.row.doc.terms.join(' ')).not.toContain('price holds');
  await expect(markQuotationSent(q1.id, 'OTHER', me)).rejects.toThrow(/newer quotation/);

  // Withdrawing the newest one does not bring the replaced one back.
  await withdrawQuotation(q2.id, 'Agreed a different price on the phone', me);
  expect((await quotationForClient(q2.token))!.row.state).toBe('WITHDRAWN');
  const again = await quotationForClient(q1.token);
  expect(again!.row.state).toBe('REPLACED');
  expect(again!.latestToken).toBeNull();
  await expect(markQuotationSent(q2.id, 'OTHER', me)).rejects.toThrow(/withdrawn/);

  expect(await quotationForClient('x'.repeat(40))).toBeNull();
});

test('an expired quotation and a cancelled booking say so on the client page', async () => {
  const b = await booking();
  const me = await owner();
  const q = await createQuotation({ kind: 'BOOKING', id: b.id }, {}, me);
  await exec(`UPDATE quotations SET valid_until = $2 WHERE id = $1`, [q.id, addDays(todayISO(), -1)]);
  expect((await quotationForClient(q.token))!.row.state).toBe('EXPIRED');
  await cancelBooking(b.id, { reason: 'Client chose another date', by: 'CLIENT' }, me);
  expect((await quotationForClient(q.token))!.row.state).toBe('CLOSED');
  await expect(createQuotation({ kind: 'BOOKING', id: b.id }, {}, me)).rejects.toThrow(/cancelled/);
});

test('a project is quoted as one: agreed amount, every session and its charges', async () => {
  const me = await owner();
  const c = await newCustomer(`Quote project ${Math.random().toString(36).slice(2, 7)}`, me);
  const projectId = await createProject(
    { title: 'Wedding of Riya', customerId: c.id, type: 'WEDDING', agreedAmount: 90000, discountAmount: 5000, status: 'PLANNING', members: [] },
    me,
  );
  const session = (title: string, offset: number) =>
    createBooking(
      { customerId: c.id, projectId, title, eventDate: dayFor(56, offset), startTime: '10:00', endTime: '13:00', peopleCount: 1, quotedAmount: 0, discountAmount: 0, status: 'CONTACTED', assignees: [] },
      me,
    );
  const haldi = await session('Haldi', 1);
  const wedding = await session('Wedding', 2);
  await addBookingCharge(wedding.id, { kind: 'EXTRA_PERSON', description: 'Mother of the bride', quantity: 1, unitPrice: 6000 }, me);

  // A session never gets its own quotation: the price is on the project.
  await expect(createQuotation({ kind: 'BOOKING', id: haldi.id }, {}, me)).rejects.toThrow(/part of project/);

  const q = await createQuotation({ kind: 'PROJECT', id: projectId }, {}, me);
  const [row] = await listQuotations({ kind: 'PROJECT', id: projectId });
  expect(row.doc.kind).toBe('PROJECT');
  expect(row.doc.sessions.map((s) => s.title)).toEqual(['Haldi', 'Wedding']);
  expect(row.doc.lines.map((l) => [l.description, l.amount])).toEqual([
    ['Wedding of Riya', 90000],
    ['Mother of the bride', 6000],
  ]);
  expect(row.doc.lines[1].detail).toContain('Wedding');
  expect(row.total).toBe(91000);
  const value = await one<{ value: number }>(`SELECT value FROM v_contracts WHERE kind = 'PROJECT' AND id = $1`, [projectId]);
  expect(row.total).toBe(value!.value);

  const ctx = await messageContext({ quotationId: q.id });
  expect(ctx.projectId).toBe(projectId);
  expect(ctx.vars.amount).toBe(money(91000));

  const { moved } = await markQuotationSent(q.id, 'WHATSAPP_API', me);
  expect(moved).toBe(2);
  expect((await getBooking(haldi.id))!.status).toBe('QUOTATION_SENT');
  expect((await getBooking(wedding.id))!.status).toBe('QUOTATION_SENT');
});

test('only people who see prices and edit bookings can make or withdraw quotations', async () => {
  const b = await booking();
  await expect(createQuotation({ kind: 'BOOKING', id: b.id }, {}, await artistUser())).rejects.toThrow();
  await expect(createQuotation({ kind: 'BOOKING', id: b.id }, {}, await accountant())).rejects.toThrow();
  const q = await createQuotation({ kind: 'BOOKING', id: b.id }, {}, await owner());
  await expect(withdrawQuotation(q.id, null, await artistUser())).rejects.toThrow();

  await expect(createQuotation({ kind: 'BOOKING', id: b.id }, { validUntil: addDays(todayISO(), -2) }, await owner())).rejects.toThrow(/passed/);
  await expect(createQuotation({ kind: 'BOOKING', id: b.id }, { advance: 999999 }, await owner())).rejects.toThrow(/advance/i);
  const free = await booking({ quotedAmount: 0, discountAmount: 0, items: [] });
  await expect(createQuotation({ kind: 'BOOKING', id: free.id }, {}, await owner())).rejects.toThrow(/price/);
});

test('erasing a client removes their quotations, so the links stop working', async () => {
  const b = await booking();
  const me = await owner();
  const q = await createQuotation({ kind: 'BOOKING', id: b.id }, {}, me);
  await cancelBooking(b.id, { reason: 'Not going ahead', by: 'CLIENT' }, me);
  await eraseCustomer(b.customerId, me);
  expect(await quotationForClient(q.token)).toBeNull();
  const left = await one<{ n: number }>(`SELECT count(*) AS n FROM quotations WHERE booking_id = $1`, [b.id]);
  expect(left!.n).toBe(0);
});
