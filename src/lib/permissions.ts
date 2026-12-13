// Role → permission matrix. Shared by server (enforcement) and client (hiding controls).
// Server code must always enforce; hiding a button is never the security boundary.

export const ROLES = ['OWNER', 'MANAGER', 'ARTIST', 'ASSISTANT', 'ACCOUNTANT'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  ARTIST: 'Makeup artist',
  ASSISTANT: 'Assistant',
  ACCOUNTANT: 'Accountant',
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  OWNER: 'Full access, including users, settings and the audit log.',
  MANAGER: 'Runs day-to-day operations: CRM, bookings, projects, finance and website content.',
  ARTIST: 'Sees their own assignments, the calendar and client notes. No financial data.',
  ASSISTANT: 'Handles leads, customers, scheduling and messages. No financial data.',
  ACCOUNTANT: 'Payments, expenses and reports. Read-only access to bookings and customers.',
};

export type Permission =
  | 'dashboard.view'
  | 'leads.view'
  | 'leads.edit'
  | 'customers.view'
  | 'customers.edit'
  | 'bookings.view' // all bookings
  | 'bookings.view_own' // only bookings the user's team profile is assigned to
  | 'bookings.edit'
  | 'bookings.confirm' // confirm, cancel, reschedule (affects availability)
  | 'calendar.view'
  | 'calendar.manage'
  | 'projects.view'
  | 'projects.edit'
  | 'finance.view'
  | 'payments.record'
  | 'payments.void'
  | 'expenses.manage'
  | 'reports.view'
  | 'team.view'
  | 'team.manage'
  | 'inventory.view'
  | 'inventory.manage'
  | 'messages.send'
  | 'templates.manage'
  | 'content.manage'
  | 'settings.manage'
  | 'users.manage'
  | 'audit.view'
  | 'academy.view' // academy applications, courses, batches and students
  | 'academy.manage'; // work applications, enrol students, edit courses and batches

const ALL: Permission[] = [
  'dashboard.view', 'leads.view', 'leads.edit', 'customers.view', 'customers.edit', 'bookings.view',
  'bookings.view_own', 'bookings.edit', 'bookings.confirm', 'calendar.view', 'calendar.manage', 'projects.view',
  'projects.edit', 'finance.view', 'payments.record', 'payments.void', 'expenses.manage', 'reports.view',
  'team.view', 'team.manage', 'inventory.view', 'inventory.manage', 'messages.send', 'templates.manage',
  'content.manage', 'settings.manage', 'users.manage', 'audit.view', 'academy.view', 'academy.manage',
];

const MATRIX: Record<Role, ReadonlySet<Permission>> = {
  OWNER: new Set(ALL),
  MANAGER: new Set(ALL.filter((p) => !['settings.manage', 'users.manage', 'audit.view', 'payments.void'].includes(p))),
  ARTIST: new Set<Permission>([
    'dashboard.view', 'bookings.view_own', 'calendar.view', 'customers.view', 'projects.view', 'inventory.view',
    'team.view',
  ]),
  ASSISTANT: new Set<Permission>([
    'dashboard.view', 'leads.view', 'leads.edit', 'customers.view', 'customers.edit', 'bookings.view',
    'bookings.view_own', 'bookings.edit', 'calendar.view', 'calendar.manage', 'projects.view', 'team.view',
    'inventory.view', 'inventory.manage', 'messages.send', 'academy.view', 'academy.manage',
  ]),
  ACCOUNTANT: new Set<Permission>([
    'dashboard.view', 'customers.view', 'bookings.view', 'bookings.view_own', 'projects.view', 'finance.view',
    'payments.record', 'payments.void', 'expenses.manage', 'reports.view', 'team.view', 'inventory.view',
    'academy.view',
  ]),
};

export function can(role: Role | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  return MATRIX[role]?.has(permission) ?? false;
}

export function permissionsFor(role: Role): Permission[] {
  return [...MATRIX[role]];
}
