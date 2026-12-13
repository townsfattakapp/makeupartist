import { expect, test } from '@playwright/test';
import { can, ROLES } from '@/lib/permissions';

// Scenario 18 (role permissions) at the matrix level. Pages and actions enforce these on the server;
// the e2e suite checks the same rules through the real app.

test('owner can do everything', () => {
  for (const p of ['users.manage', 'settings.manage', 'payments.void', 'audit.view', 'bookings.confirm'] as const) {
    expect(can('OWNER', p)).toBe(true);
  }
});

test('artists see their own work and no money', () => {
  expect(can('ARTIST', 'bookings.view_own')).toBe(true);
  expect(can('ARTIST', 'bookings.view')).toBe(false);
  expect(can('ARTIST', 'finance.view')).toBe(false);
  expect(can('ARTIST', 'leads.view')).toBe(false);
  expect(can('ARTIST', 'bookings.confirm')).toBe(false);
});

test('assistants run the diary but cannot confirm or see finance', () => {
  expect(can('ASSISTANT', 'leads.edit')).toBe(true);
  expect(can('ASSISTANT', 'bookings.edit')).toBe(true);
  expect(can('ASSISTANT', 'bookings.confirm')).toBe(false);
  expect(can('ASSISTANT', 'finance.view')).toBe(false);
});

test('accountants handle money but cannot change bookings', () => {
  expect(can('ACCOUNTANT', 'payments.record')).toBe(true);
  expect(can('ACCOUNTANT', 'reports.view')).toBe(true);
  expect(can('ACCOUNTANT', 'bookings.edit')).toBe(false);
  expect(can('ACCOUNTANT', 'leads.view')).toBe(false);
});

test('managers cannot manage users, settings or void payments', () => {
  expect(can('MANAGER', 'users.manage')).toBe(false);
  expect(can('MANAGER', 'settings.manage')).toBe(false);
  expect(can('MANAGER', 'payments.void')).toBe(false);
  expect(can('MANAGER', 'bookings.confirm')).toBe(true);
});

test('every role can open the overview; unknown roles get nothing', () => {
  for (const r of ROLES) expect(can(r, 'dashboard.view')).toBe(true);
  expect(can(null, 'dashboard.view')).toBe(false);
});
