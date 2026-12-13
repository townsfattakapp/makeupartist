import Link from 'next/link';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { getSettings } from '@/lib/server/domain/settings';
import { getCategories, listFaqs, listInstagramPosts, listLooks, listServices, listTestimonials } from '@/lib/server/domain/content';
import { listMediaFiles } from '@/lib/server/domain/files';
import { Panel } from '@/components/admin/primitives';
import { contentEditor } from './guard';

const isPlaceholder = (u: string | null | undefined) => !!u && u.startsWith('/assets/');

export default async function WebsiteOverviewPage() {
  if (!(await contentEditor())) return null;
  const [settings, services, looks, categories, reviews, faqs, posts, media] = await Promise.all([
    getSettings(),
    listServices({ includeInactive: true }),
    listLooks({ status: 'ALL' }),
    getCategories(),
    listTestimonials(),
    listFaqs(),
    listInstagramPosts(),
    listMediaFiles(),
  ]);

  const activeServices = services.filter((s) => s.isActive);
  const published = looks.filter((l) => l.status === 'PUBLISHED');
  const liveReviews = reviews.filter((r) => r.isPublished && r.consentObtained);
  const livePosts = posts.filter((p) => p.isFeatured && p.consentObtained);
  const placeholderLooks = published.filter((l) => [l.primaryImageUrl, ...l.galleryUrls, l.beforeImageUrl, l.afterImageUrl].some(isPlaceholder));
  const placeholderServices = activeServices.filter((s) => [s.imageUrl, ...s.galleryUrls].some(isPlaceholder));
  const phoneDigits = settings.phone.replace(/\D/g, '');
  const waDigits = settings.whatsapp.replace(/\D/g, '');
  const looksLikeDemoNumber = (d: string) => /9876543210$/.test(d) || /^(\d)\1+$/.test(d.slice(-10));

  const checks: { ok: boolean; text: string; href: string }[] = [
    { ok: !!settings.contactEmail, text: settings.contactEmail ? `Contact email: ${settings.contactEmail}` : 'Add a contact email', href: '/admin/website/profile' },
    {
      ok: phoneDigits.length >= 10 && !looksLikeDemoNumber(phoneDigits),
      text: !phoneDigits ? 'Add a phone number' : looksLikeDemoNumber(phoneDigits) ? `Phone number ${settings.phone} looks like a placeholder` : `Phone: ${settings.phone}`,
      href: '/admin/website/profile',
    },
    {
      ok: waDigits.length >= 10 && !looksLikeDemoNumber(waDigits),
      text: !waDigits ? 'Add a WhatsApp number' : looksLikeDemoNumber(waDigits) ? `WhatsApp number ${settings.whatsapp} looks like a placeholder` : `WhatsApp: ${settings.whatsapp}`,
      href: '/admin/website/profile',
    },
    { ok: !isPlaceholder(settings.heroImageUrl) && !!settings.heroImageUrl, text: settings.heroImageUrl ? (isPlaceholder(settings.heroImageUrl) ? 'Home page image is a placeholder' : 'Home page image set') : 'Choose a home page image', href: '/admin/website/profile' },
    { ok: placeholderServices.length === 0, text: placeholderServices.length ? `${placeholderServices.length} service${placeholderServices.length === 1 ? ' uses' : 's use'} placeholder images` : 'Service images are your own', href: '/admin/website/services' },
    { ok: placeholderLooks.length === 0 && published.length > 0, text: published.length === 0 ? 'No portfolio looks are published' : placeholderLooks.length ? `${placeholderLooks.length} published look${placeholderLooks.length === 1 ? ' uses' : 's use'} placeholder images` : 'Portfolio images are your own', href: '/admin/website/portfolio' },
    { ok: liveReviews.length > 0, text: liveReviews.length ? `${liveReviews.length} review${liveReviews.length === 1 ? '' : 's'} published with consent` : 'No reviews published yet. The reviews section stays hidden until you add one.', href: '/admin/website/reviews' },
  ];

  const sections = [
    { href: '/admin/website/services', title: 'Services', meta: `${activeServices.length} live · ${services.length - activeServices.length} hidden` },
    { href: '/admin/website/portfolio', title: 'Portfolio', meta: `${published.length} published · ${looks.length - published.length} drafts or archived · ${categories.length} categories` },
    { href: '/admin/website/reviews', title: 'Reviews', meta: `${liveReviews.length} published · ${reviews.length - liveReviews.length} not shown` },
    { href: '/admin/website/faqs', title: 'FAQs', meta: `${faqs.filter((f) => f.isPublished).length} published of ${faqs.length}` },
    { href: '/admin/website/instagram', title: 'Instagram', meta: `${livePosts.length} on the home page` },
    { href: '/admin/website/media', title: 'Media library', meta: `${media.length} file${media.length === 1 ? '' : 's'}` },
  ];

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,380px)]">
      <div className="grid content-start gap-3 sm:grid-cols-2">
        {sections.map((s) => (
          <Link key={s.href} href={s.href} className="rounded-[var(--radius-card)] border border-line bg-surface px-4 py-4 transition-colors hover:border-line-strong">
            <p className="text-[15px] font-medium text-ink">{s.title}</p>
            <p className="mt-1 text-[13px] text-muted">{s.meta}</p>
          </Link>
        ))}
      </div>
      <Panel title="Before you share the site" description="Things a visitor would notice.">
        <ul className="space-y-3">
          {checks.map((c) => (
            <li key={c.text}>
              <Link href={c.href} className="flex items-start gap-2.5 text-sm hover:underline">
                {c.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />}
                <span className={c.ok ? 'text-ink-2' : 'text-ink'}>{c.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
