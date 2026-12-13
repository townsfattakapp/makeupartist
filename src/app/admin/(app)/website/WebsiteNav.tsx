'use client';

import { usePathname } from 'next/navigation';
import { Tabs } from '@/components/admin/primitives';

const TABS = [
  { key: 'overview', href: '/admin/website', label: 'Overview' },
  { key: 'profile', href: '/admin/website/profile', label: 'Studio profile' },
  { key: 'services', href: '/admin/website/services', label: 'Services' },
  { key: 'portfolio', href: '/admin/website/portfolio', label: 'Portfolio' },
  { key: 'reviews', href: '/admin/website/reviews', label: 'Reviews' },
  { key: 'faqs', href: '/admin/website/faqs', label: 'FAQs' },
  { key: 'instagram', href: '/admin/website/instagram', label: 'Instagram' },
  { key: 'media', href: '/admin/website/media', label: 'Media library' },
];

export function WebsiteNav() {
  const pathname = usePathname();
  const active = TABS.slice(1).find((t) => pathname === t.href || pathname.startsWith(`${t.href}/`))?.key ?? 'overview';
  return <Tabs items={TABS} active={active} />;
}
