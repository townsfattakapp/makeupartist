import type { Permission } from '@/lib/permissions';

/** Plain-language names for each permission, grouped the way the studio thinks about the work. */
export const PERMISSION_GROUPS: { group: string; items: { permission: Permission; label: string }[] }[] = [
  {
    group: 'Clients',
    items: [
      { permission: 'dashboard.view', label: 'See the Today overview' },
      { permission: 'leads.view', label: 'See leads and enquiries' },
      { permission: 'leads.edit', label: 'Work leads: notes, follow-ups, conversion' },
      { permission: 'customers.view', label: 'See customer profiles' },
      { permission: 'customers.edit', label: 'Edit customer profiles' },
    ],
  },
  {
    group: 'Bookings & calendar',
    items: [
      { permission: 'bookings.view', label: 'See every booking' },
      { permission: 'bookings.view_own', label: 'See bookings they are assigned to' },
      { permission: 'bookings.edit', label: 'Create and edit bookings' },
      { permission: 'bookings.confirm', label: 'Confirm, cancel or reschedule (changes availability)' },
      { permission: 'calendar.view', label: 'See the calendar' },
      { permission: 'calendar.manage', label: 'Block dates and manage time off' },
      { permission: 'projects.view', label: 'See weddings and projects' },
      { permission: 'projects.edit', label: 'Create and edit projects' },
    ],
  },
  {
    group: 'Money',
    items: [
      { permission: 'finance.view', label: 'See prices, payments and profit' },
      { permission: 'payments.record', label: 'Record payments and refunds' },
      { permission: 'payments.void', label: 'Void a payment entered by mistake' },
      { permission: 'expenses.manage', label: 'Record and edit expenses' },
      { permission: 'reports.view', label: 'Open reports and exports' },
    ],
  },
  {
    group: 'Studio',
    items: [
      { permission: 'team.view', label: 'See the team' },
      { permission: 'team.manage', label: 'Manage team profiles and fees' },
      { permission: 'inventory.view', label: 'See stock' },
      { permission: 'inventory.manage', label: 'Adjust stock and products' },
      { permission: 'messages.send', label: 'Send WhatsApp messages to clients' },
      { permission: 'templates.manage', label: 'Edit message templates' },
      { permission: 'content.manage', label: 'Edit the public website' },
    ],
  },
  {
    group: 'Academy',
    items: [
      { permission: 'academy.view', label: 'See academy applications, courses and students' },
      { permission: 'academy.manage', label: 'Work applications, enrol students, edit courses and batches' },
    ],
  },
  {
    group: 'Administration',
    items: [
      { permission: 'settings.manage', label: 'Change booking rules and studio settings' },
      { permission: 'users.manage', label: 'Add logins and change roles' },
      { permission: 'audit.view', label: 'Read the audit log' },
    ],
  },
];
