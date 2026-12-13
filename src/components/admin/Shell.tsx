'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  Boxes,
  CalendarDays,
  ChartColumn,
  ExternalLink,
  FolderKanban,
  Globe,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  UserRound,
  UsersRound,
  Wallet,
  CalendarCheck,
  X,
  GraduationCap,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { can, ROLE_LABELS, type Permission, type Role } from '@/lib/permissions';
import { relativeTime } from '@/lib/format';
import { ToastProvider } from './toast';
import { Avatar } from './primitives';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  permission: Permission | Permission[];
}

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: '',
    items: [
      { href: '/admin', label: 'Today', icon: LayoutDashboard, permission: 'dashboard.view' },
      { href: '/admin/calendar', label: 'Calendar', icon: CalendarDays, permission: 'calendar.view' },
    ],
  },
  {
    group: 'Clients',
    items: [
      { href: '/admin/leads', label: 'Leads', icon: Inbox, permission: 'leads.view' },
      { href: '/admin/bookings', label: 'Bookings', icon: CalendarCheck, permission: ['bookings.view', 'bookings.view_own'] },
      { href: '/admin/projects', label: 'Projects', icon: FolderKanban, permission: 'projects.view' },
      { href: '/admin/customers', label: 'Customers', icon: UserRound, permission: 'customers.view' },
      { href: '/admin/academy', label: 'Academy', icon: GraduationCap, permission: 'academy.view' },
    ],
  },
  {
    group: 'Business',
    items: [
      { href: '/admin/finance', label: 'Finance', icon: Wallet, permission: 'finance.view' },
      { href: '/admin/reports', label: 'Reports', icon: ChartColumn, permission: 'reports.view' },
      { href: '/admin/team', label: 'Team', icon: UsersRound, permission: 'team.view' },
      { href: '/admin/inventory', label: 'Inventory', icon: Boxes, permission: 'inventory.view' },
      { href: '/admin/messages', label: 'Messages', icon: MessageSquareText, permission: ['messages.send', 'templates.manage'] },
    ],
  },
  {
    group: 'Website & settings',
    items: [
      { href: '/admin/website', label: 'Website', icon: Globe, permission: 'content.manage' },
      { href: '/admin/settings', label: 'Settings', icon: Settings, permission: ['settings.manage', 'users.manage'] },
    ],
  },
];

const MOBILE_TABS: NavItem[] = [
  { href: '/admin', label: 'Today', icon: LayoutDashboard, permission: 'dashboard.view' },
  { href: '/admin/calendar', label: 'Calendar', icon: CalendarDays, permission: 'calendar.view' },
  { href: '/admin/leads', label: 'Leads', icon: Inbox, permission: 'leads.view' },
  { href: '/admin/bookings', label: 'Bookings', icon: CalendarCheck, permission: ['bookings.view', 'bookings.view_own'] },
];

function allowed(role: Role, p: Permission | Permission[]) {
  return (Array.isArray(p) ? p : [p]).some((x) => can(role, x));
}

function isActive(pathname: string, href: string) {
  return href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`);
}

export interface ShellNotification {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export function AdminShell({
  user,
  studioName,
  theme,
  notifications,
  unread,
  messageBadge = 0,
  markRead,
  logout,
  children,
}: {
  user: { name: string; email: string; role: Role };
  studioName: string;
  theme: 'light' | 'dark';
  notifications: ShellNotification[];
  unread: number;
  /** Unread WhatsApp conversations plus messages waiting in "Ready to send". */
  messageBadge?: number;
  markRead: () => Promise<unknown>;
  logout: () => Promise<unknown>;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mode, setMode] = React.useState(theme);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [bellOpen, setBellOpen] = React.useState(false);
  const [addOpen, setAddOpen] = React.useState(false);

  // Close menus when the page changes.
  const [shownPath, setShownPath] = React.useState(pathname);
  if (pathname !== shownPath) {
    setShownPath(pathname);
    setMoreOpen(false);
    setBellOpen(false);
    setAddOpen(false);
  }

  const toggleTheme = () => {
    const next = mode === 'dark' ? 'light' : 'dark';
    setMode(next);
    document.cookie = `admin_theme=${next}; path=/admin; max-age=31536000; samesite=lax`;
  };

  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => allowed(user.role, i.permission)) })).filter((g) => g.items.length);
  const quickAdd = [
    can(user.role, 'leads.edit') && { href: '/admin/leads/new', label: 'New lead' },
    can(user.role, 'bookings.edit') && { href: '/admin/bookings/new', label: 'New booking' },
    can(user.role, 'projects.edit') && { href: '/admin/projects/new', label: 'New project' },
    can(user.role, 'payments.record') && { href: '/admin/finance/payments?record=1', label: 'Record payment' },
    can(user.role, 'expenses.manage') && { href: '/admin/finance/expenses?new=1', label: 'Add expense' },
    can(user.role, 'calendar.manage') && { href: '/admin/calendar?block=1', label: 'Block time' },
  ].filter(Boolean) as { href: string; label: string }[];

  const messagesInMore = messageBadge > 0 && !MOBILE_TABS.some((t) => t.href === '/admin/messages');

  const navList = (
    <nav className="space-y-5" aria-label="Admin">
      {groups.map((g) => (
        <div key={g.group || 'main'}>
          {g.group && <div className="mb-1.5 px-3 text-[12px] font-medium tracking-wider text-muted uppercase">{g.group}</div>}
          <ul className="space-y-0.5">
            {g.items.map((item) => {
              const active = isActive(pathname, item.href);
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
                      active ? 'bg-surface-3 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
                    )}
                  >
                    <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
                    <span className="flex-1">{item.label}</span>
                    {item.href === '/admin/messages' && messageBadge > 0 && (
                      <span className="tabular rounded-full bg-ink px-1.5 text-[12px] leading-5 font-semibold text-bg" aria-label={`${messageBadge} need attention`}>
                        {messageBadge > 99 ? '99+' : messageBadge}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    // Dialogs and toasts render inside this element, so they follow the dark theme too.
    <div id="admin-shell" className={cn(mode === 'dark' && 'dark')}>
      <ToastProvider>
        <div className="min-h-dvh bg-bg text-ink lg:flex">
          {/* Sidebar */}
          <aside className="no-print sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-surface-2/50 px-3 py-4 lg:flex">
            <Link href="/admin" className="mb-6 px-3">
              <span className="display block text-[21px] leading-tight">{studioName}</span>
              <span className="text-[12px] tracking-wide text-muted">Studio</span>
            </Link>
            <div className="flex-1 overflow-y-auto">{navList}</div>
            <div className="mt-4 border-t border-line pt-3">
              <Link href="/admin/account" className="flex items-center gap-2.5 rounded-lg px-3 py-2 hover:bg-surface-2">
                <Avatar name={user.name} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{user.name}</span>
                  <span className="block text-[12px] text-muted">{ROLE_LABELS[user.role]}</span>
                </span>
              </Link>
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            {/* Top bar */}
            <header className="no-print sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-line bg-bg/90 px-3 backdrop-blur sm:px-5">
              <button className="rounded-lg p-2 text-ink-2 hover:bg-surface-2 lg:hidden" onClick={() => setMoreOpen(true)} aria-label="Open menu">
                <Menu className="h-5 w-5" />
              </button>
              <Link href="/admin" className="display truncate text-lg lg:hidden">
                {studioName}
              </Link>
              <form action="/admin/search" className="relative ml-auto hidden w-full max-w-xs md:block lg:ml-0">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  name="q"
                  placeholder="Search name, phone or reference"
                  className="h-9 w-full rounded-lg border border-line bg-surface pr-3 pl-9 text-sm placeholder:text-muted/80 focus:border-ink focus:outline-none"
                  aria-label="Search"
                />
              </form>
              <div className="ml-auto flex items-center gap-1">
                <Link href="/admin/search" className="rounded-lg p-2 text-ink-2 hover:bg-surface-2 md:hidden" aria-label="Search">
                  <Search className="h-5 w-5" />
                </Link>
                {quickAdd.length > 0 && (
                  <div className="relative">
                    <button
                      onClick={() => setAddOpen((v) => !v)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3 text-sm font-medium text-bg hover:bg-ink/85"
                      aria-expanded={addOpen}
                      aria-haspopup="menu"
                    >
                      <Plus className="h-4 w-4" /> <span className="hidden sm:inline">New</span>
                    </button>
                    {addOpen && (
                      <Popover onClose={() => setAddOpen(false)} className="w-48">
                        <ul role="menu" className="py-1">
                          {quickAdd.map((a) => (
                            <li key={a.href}>
                              <Link role="menuitem" href={a.href} className="block px-3 py-2 text-sm hover:bg-surface-2">
                                {a.label}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </Popover>
                    )}
                  </div>
                )}
                <div className="relative">
                  <button
                    onClick={() => {
                      setBellOpen((v) => !v);
                      if (!bellOpen && unread > 0) markRead().then(() => router.refresh());
                    }}
                    className="relative rounded-lg p-2 text-ink-2 hover:bg-surface-2"
                    aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`}
                  >
                    <Bell className="h-5 w-5" />
                    {unread > 0 && (
                      <span className="tabular absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-bad px-1 text-[11px] font-semibold text-white">
                        {unread > 9 ? '9+' : unread}
                      </span>
                    )}
                  </button>
                  {bellOpen && (
                    <Popover onClose={() => setBellOpen(false)} className="w-80">
                      <div className="border-b border-line px-4 py-2.5 text-sm font-medium">Notifications</div>
                      {notifications.length === 0 ? (
                        <p className="px-4 py-6 text-center text-sm text-muted">Nothing new.</p>
                      ) : (
                        <ul className="max-h-96 divide-y divide-line overflow-y-auto">
                          {notifications.map((n) => (
                            <li key={n.id}>
                              <Link href={n.link || '/admin'} className={cn('block px-4 py-3 hover:bg-surface-2', !n.readAt && 'bg-accent-soft/40')}>
                                <span className="block text-sm text-ink">{n.title}</span>
                                {n.body && <span className="mt-0.5 block text-[13px] text-muted">{n.body}</span>}
                                <span className="mt-1 block text-[12px] text-muted">{relativeTime(n.createdAt)}</span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Popover>
                  )}
                </div>
                <button onClick={toggleTheme} className="rounded-lg p-2 text-ink-2 hover:bg-surface-2" aria-label="Toggle dark mode">
                  {mode === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
                </button>
                <Link href="/" target="_blank" className="hidden rounded-lg p-2 text-ink-2 hover:bg-surface-2 sm:inline-flex" aria-label="View website">
                  <ExternalLink className="h-5 w-5" />
                </Link>
              </div>
            </header>

            <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pt-5 pb-28 sm:px-6 lg:px-8 lg:pb-12">{children}</main>
          </div>
        </div>

        {/* Mobile bottom tabs */}
        <nav className="no-print fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label="Primary">
          {MOBILE_TABS.filter((t) => allowed(user.role, t.permission)).map((t) => {
            const Icon = t.icon;
            const active = isActive(pathname, t.href);
            return (
              <Link key={t.href} href={t.href} className={cn('flex flex-col items-center gap-0.5 py-2 text-[12px]', active ? 'text-ink' : 'text-muted')} aria-current={active ? 'page' : undefined}>
                <Icon className="h-5 w-5" strokeWidth={active ? 2 : 1.6} />
                {t.label}
              </Link>
            );
          })}
          <button
            onClick={() => setMoreOpen(true)}
            className="relative flex flex-col items-center gap-0.5 py-2 text-[12px] text-muted"
            aria-label={messagesInMore ? `More (${messageBadge} messages need attention)` : undefined}
          >
            <Menu className="h-5 w-5" strokeWidth={1.6} />
            {messagesInMore && (
              <span className="absolute top-1.5 left-1/2 ml-2 h-2 w-2 rounded-full bg-bad" aria-hidden />
            )}
            More
          </button>
        </nav>

        {/* Mobile full menu */}
        {moreOpen && (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
            <div className="absolute inset-0 bg-black/35" onClick={() => setMoreOpen(false)} />
            <div className="animate-fade-up absolute inset-y-0 left-0 flex w-[85%] max-w-xs flex-col bg-surface px-3 py-4 shadow-2xl">
              <div className="mb-5 flex items-center justify-between px-3">
                <span className="display text-xl">{studioName}</span>
                <button onClick={() => setMoreOpen(false)} className="rounded-lg p-1.5 hover:bg-surface-2" aria-label="Close menu">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto">{navList}</div>
              <div className="mt-3 space-y-1 border-t border-line pt-3">
                <Link href="/admin/account" className="flex items-center gap-2.5 rounded-lg px-3 py-2 hover:bg-surface-2">
                  <Avatar name={user.name} />
                  <span className="text-sm">{user.name}</span>
                </Link>
                {/* A full page load after signing out, so no cached admin page survives in the browser. */}
                {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination */}
                <button onClick={() => logout().then(() => window.location.assign('/admin/login'))} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-ink-2 hover:bg-surface-2">
                  <LogOut className="h-4 w-4" /> Sign out
                </button>
              </div>
            </div>
          </div>
        )}
      </ToastProvider>
    </div>
  );
}

function Popover({ children, onClose, className }: { children: React.ReactNode; onClose: () => void; className?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    setTimeout(() => document.addEventListener('mousedown', onDown), 0);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div ref={ref} className={cn('animate-fade-up absolute right-0 z-50 mt-2 overflow-hidden rounded-xl border border-line bg-surface shadow-xl shadow-black/10', className)}>
      {children}
    </div>
  );
}
