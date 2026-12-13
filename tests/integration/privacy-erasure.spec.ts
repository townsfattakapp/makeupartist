import { expect, test } from '@playwright/test';
import { exec, many, one } from '@/lib/server/db';
import { addDays, normalizePhone, todayISO } from '@/lib/format';
import { addActivity } from '@/lib/server/domain/activities';
import { createBooking } from '@/lib/server/domain/bookings';
import { createCustomer, customerMoney, eraseCustomer, exportCustomerData } from '@/lib/server/domain/customers';
import { recordPayment } from '@/lib/server/domain/finance';
import { createLead } from '@/lib/server/domain/leads';
import { enqueueClientMessage } from '@/lib/server/domain/outbox';
import { asRole, dayFor, owner, uniquePhone } from '../support/fixtures';

// A client asks to be forgotten. Their personal data goes; the studio's accounts stay whole:
// booking and payment amounts, dates, receipt numbers and references are kept.

test.describe.configure({ mode: 'serial' });

const NAME = 'Erase Me Patel';

test('erasing a customer removes personal data and keeps bookings, payments and totals', async () => {
  const me = await owner();
  const phone = uniquePhone();
  const c = await createCustomer({ name: NAME, phone, email: 'erase.me@example.test', city: 'Pune', allergies: 'Latex', notes: 'Prefers mornings' }, me);
  const lead = await createLead(
    { name: NAME, phone, email: 'erase.me@example.test', source: 'WEBSITE', location: 'Taj, Pune', message: 'Wedding at the Taj' },
    null,
    { consent: { termsVersion: 1, whatsapp: true, photos: true } },
  );
  const booking = await createBooking(
    {
      customerId: c.id,
      leadId: lead.id,
      title: `${NAME} wedding`,
      eventDate: dayFor(44),
      startTime: '09:00',
      endTime: '11:00',
      location: 'Taj, Pune',
      peopleCount: 1,
      quotedAmount: 40000,
      discountAmount: 0,
      status: 'AWAITING_ADVANCE',
      requirements: 'Soft glam, latex-free',
      assignees: [],
    },
    me,
  );
  const pay = await recordPayment({ bookingId: booking.id, kind: 'ADVANCE', amount: 12000, method: 'UPI', paidOn: todayISO(), transactionRef: 'UPI-ERASE-1', notes: `Paid by ${NAME}` }, me);
  // The wedding has since happened.
  const pastDate = addDays(todayISO(), -10);
  await exec(`UPDATE bookings SET status = 'COMPLETED', event_date = $2 WHERE id = $1`, [booking.id, pastDate]);

  await exec(
    `INSERT INTO messages (channel, provider, status, direction, to_address, phone_normalized, body, customer_id)
     VALUES ('WHATSAPP', 'MANUAL', 'SENT', 'OUT', $1, $2, $3, $4)`,
    [phone, normalizePhone(phone), `Hi ${NAME}, see you on the day`, c.id],
  );
  await enqueueClientMessage({ event: 'LEAD_RECEIVED', dedupeKey: `LEAD_RECEIVED:${lead.id}`, links: { leadId: lead.id } });
  await addActivity('NOTE', `Called ${NAME} about the latex allergy`, { customerId: c.id }, me);
  const file = await one<{ id: string }>(
    `INSERT INTO files (purpose, is_public, filename, mime_type, size_bytes, sha256, data) VALUES ('REFERENCE', false, 'erase-me.jpg', 'image/jpeg', 3, 'test-erase', '\\x010203'::bytea) RETURNING id`,
  );
  await exec(`INSERT INTO attachments (file_id, label, customer_id) VALUES ($1, 'Reference look', $2)`, [file!.id, c.id]);

  // The copy for an access request has it all, before anything is erased.
  const copy = (await exportCustomerData(c.id))!;
  expect(JSON.stringify(copy)).toContain('erase.me@example.test');
  expect((copy.payments as unknown[]).length).toBe(1);

  const moneyBefore = await customerMoney(c.id);
  expect(moneyBefore.received).toBe(12000);

  await eraseCustomer(c.id, me);

  const cust = await one(`SELECT * FROM customers WHERE id = $1`, [c.id]);
  expect(cust?.name).toBe('Erased customer');
  for (const col of ['phone', 'phone_normalized', 'email', 'city', 'allergies', 'notes', 'whatsapp_consent']) expect(cust?.[col]).toBeNull();
  expect(cust?.anonymised_at).not.toBeNull();

  const l = await one(`SELECT name, phone, email, location, message, terms_version FROM leads WHERE id = $1`, [lead.id]);
  expect(l).toMatchObject({ name: 'Erased customer', phone: null, email: null, location: null, message: null, terms_version: 1 });

  // The accounts are untouched.
  const b = await one(`SELECT reference, quoted_amount, event_date, status, location, requirements, title FROM bookings WHERE id = $1`, [booking.id]);
  expect(b).toMatchObject({ reference: booking.reference, quoted_amount: 40000, event_date: pastDate, status: 'COMPLETED', location: null, requirements: null });
  expect(b?.title).not.toContain(NAME);
  const p = await one(`SELECT receipt_number, amount, transaction_ref, notes FROM payments WHERE id = $1`, [pay.id]);
  expect(p).toMatchObject({ receipt_number: pay.receiptNumber, amount: 12000, transaction_ref: 'UPI-ERASE-1', notes: null });
  expect(await customerMoney(c.id)).toEqual(moneyBefore);

  // Messages, notes, queued messages and files.
  const msgs = await many(`SELECT body, to_address, phone_normalized FROM messages WHERE customer_id = $1`, [c.id]);
  expect(msgs).toEqual([{ body: '[erased]', to_address: 'erased', phone_normalized: null }]);
  const queued = await one(`SELECT status, skip_reason FROM message_outbox WHERE lead_id = $1`, [lead.id]);
  expect(queued).toMatchObject({ status: 'SKIPPED', skip_reason: 'Personal data erased' });
  const notes = await many(`SELECT body FROM activities WHERE customer_id = $1 AND type = 'NOTE'`, [c.id]);
  expect(notes.map((n) => n.body)).toEqual(['[erased]']);
  expect(await one(`SELECT id FROM files WHERE id = $1`, [file!.id])).toBeNull();
  const leftovers = await many(`SELECT title FROM tasks WHERE (lead_id = $1 OR customer_id = $2) AND title LIKE '%' || $3 || '%'`, [lead.id, c.id, NAME]);
  expect(leftovers).toHaveLength(0);

  const logged = await one(`SELECT summary FROM audit_log WHERE action = 'erase' AND entity_id = $1`, [c.id]);
  expect(logged).not.toBeNull();
  await expect(eraseCustomer(c.id, me)).rejects.toThrow(/already been erased/);
});

test('erasure is refused while a confirmed booking is still to come', async () => {
  const me = await owner();
  const c = await createCustomer({ name: 'Upcoming Bride', phone: uniquePhone(), email: 'upcoming@example.test' }, me);
  const b = await createBooking(
    { customerId: c.id, title: 'Upcoming wedding', eventDate: dayFor(45), startTime: '10:00', endTime: '12:00', peopleCount: 1, quotedAmount: 30000, discountAmount: 0, status: 'CONFIRMED', assignees: [] },
    me,
  );
  await expect(eraseCustomer(c.id, me)).rejects.toThrow(new RegExp(`still to come \\(${b.reference}`));
  const still = await one(`SELECT name, email, anonymised_at FROM customers WHERE id = $1`, [c.id]);
  expect(still).toMatchObject({ name: 'Upcoming Bride', email: 'upcoming@example.test', anonymised_at: null });
});

test('only the owner can erase personal data', async () => {
  const me = await owner();
  const c = await createCustomer({ name: 'Manager Attempt', phone: uniquePhone() }, me);
  await expect(eraseCustomer(c.id, asRole(me, 'MANAGER'))).rejects.toThrow(/Only the owner/);
  expect((await one(`SELECT name FROM customers WHERE id = $1`, [c.id]))?.name).toBe('Manager Attempt');
});
