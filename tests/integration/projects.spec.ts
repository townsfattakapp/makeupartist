import { expect, test } from '@playwright/test';
import { createBooking, getBooking, loadHeld } from '@/lib/server/domain/bookings';
import { cancelProject, confirmProjectSessions, createProject, getProject } from '@/lib/server/domain/projects';
import { getContractMoney, recordPayment, saveExpense } from '@/lib/server/domain/finance';
import { todayISO } from '@/lib/format';
import { artistUser, dayFor, newCustomer, owner } from '../support/fixtures';

// Scenarios 13 (multi-day wedding), 14 (team on a project) and 12 (profit per project).

test.describe.configure({ mode: 'serial' });

const haldi = dayFor(5);
const wedding = dayFor(5, 1);
let projectId = '';
let sessionIds: string[] = [];

test('13–14. a multi-day wedding groups its sessions under one contract with its team', async () => {
  const me = await owner();
  const artist = await artistUser();
  const c = await newCustomer('Project Bride', me);
  projectId = await createProject(
    {
      title: 'Test wedding: Riya & Arjun',
      customerId: c.id,
      type: 'WEDDING',
      location: 'Jaipur',
      agreedAmount: 180000,
      discountAmount: 10000,
      status: 'PLANNING',
      members: [
        { teamMemberId: me.teamMemberId!, role: 'Lead artist' },
        { teamMemberId: artist.teamMemberId!, role: 'Hair', fee: 12000 },
      ],
    },
    me,
  );

  const sessions = [
    { title: 'Haldi', eventDate: haldi, startTime: '09:00', endTime: '11:00', assignees: [artist.teamMemberId!] },
    { title: 'Wedding', eventDate: wedding, startTime: '15:00', endTime: '18:00', assignees: [me.teamMemberId!, artist.teamMemberId!] },
  ];
  sessionIds = [];
  for (const s of sessions) {
    const b = await createBooking({ customerId: c.id, projectId, peopleCount: 1, quotedAmount: 99999, discountAmount: 0, status: 'QUOTATION_SENT', ...s }, me);
    sessionIds.push(b.id);
  }

  const p = (await getProject(projectId))!;
  expect(p.sessionCount).toBe(2);
  expect([p.startDate, p.endDate]).toEqual([haldi, wedding]);
  expect(p.members.map((m) => m.role).sort()).toEqual(['Hair', 'Lead artist']);
  // Sessions carry no price of their own: the contract value lives on the project.
  expect((await getBooking(sessionIds[0]))?.quotedAmount).toBe(0);
  expect((await getContractMoney('PROJECT', projectId))?.value).toBe(170000);
  expect(await loadHeld(haldi, wedding)).toEqual([]);
});

test('confirming the project confirms every session and holds both dates', async () => {
  const me = await owner();
  const res = await confirmProjectSessions(projectId, me);
  expect(res).toEqual({ confirmed: 2, failed: [] });
  expect((await getProject(projectId))?.status).toBe('CONFIRMED');
  expect((await loadHeld(haldi, wedding)).map((h) => h.id).sort()).toEqual([...sessionIds].sort());
});

test('12. payments on a session belong to the project; profit is received minus job costs', async () => {
  const me = await owner();
  const today = todayISO();
  await recordPayment({ bookingId: sessionIds[1], kind: 'ADVANCE', amount: 51000, method: 'BANK_TRANSFER', paidOn: today }, me);
  await recordPayment({ projectId, kind: 'PARTIAL', amount: 49000, method: 'UPI', paidOn: today }, me);
  await saveExpense(null, { title: 'Train tickets to Jaipur', category: 'TRAVEL', amount: 6400, expenseDate: today, projectId }, me);
  await saveExpense(null, { title: 'Hair assistant for haldi', category: 'FREELANCE_ARTISTS', amount: 12000, expenseDate: today, bookingId: sessionIds[0] }, me);

  const m = (await getContractMoney('PROJECT', projectId))!;
  expect(m.received).toBe(100000);
  expect(m.balance).toBe(70000);
  expect(m.paymentStatus).toBe('PARTIAL');
  expect(m.expenses).toBe(18400); // project costs plus costs booked against its sessions
  expect(m.profit).toBe(81600);
  // The session itself is not a separate contract.
  expect(await getContractMoney('BOOKING', sessionIds[1])).toBeNull();
});

test('cancelling the project cancels its sessions and frees both dates; money stays on record', async () => {
  const me = await owner();
  await cancelProject(projectId, { reason: 'Wedding moved abroad', by: 'CLIENT' }, me);
  expect((await getProject(projectId))?.status).toBe('CANCELLED');
  for (const id of sessionIds) expect((await getBooking(id))?.status).toBe('CANCELLED');
  expect(await loadHeld(haldi, wedding)).toEqual([]);
  const m = (await getContractMoney('PROJECT', projectId))!;
  expect(m.isCancelled).toBe(true);
  expect(m.received).toBe(100000); // refunds are recorded explicitly, never implied
});
