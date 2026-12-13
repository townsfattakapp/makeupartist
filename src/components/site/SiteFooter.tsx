import Link from 'next/link';
import type { StudioSettings } from '@/lib/server/domain/settings';
import { whatsappLink } from '@/lib/format';
import { cn } from '@/lib/cn';
import { FacebookIcon, InstagramIcon, WhatsAppIcon, YouTubeIcon } from './icons';
import { instagramUrl, listSentence, telHref, workingDaysLabel } from './lib';
import { InkBlossom } from './florals';
import * as ui from './styles';

// Footer on deep wine (--band-2, the same in both themes' spirit: light text on a dark ground).
// Every value comes from settings; a column or line with nothing to show is left out rather than
// filled in. Text uses the band tokens: headings --band-muted, body --band-ink-2, links --band-ink.

/** A footer link: a 44px tap target on phones, with the underline drawn under the text only. */
// Top-aligned with fixed padding (10 + 24 + 10 = 44px), so a link that wraps lines up with its neighbours' first line.
const rowLink = 'group inline-flex min-h-11 items-start py-2.5 text-[15px] leading-6 text-band-ink hover:text-band-accent lg:min-h-0 lg:py-1.5';
const underline =
  'bg-[linear-gradient(currentColor,currentColor)] bg-[length:0%_1px] bg-[position:0_100%] bg-no-repeat pb-0.5 transition-[background-size] duration-300 group-hover:bg-[length:100%_1px] group-focus-visible:bg-[length:100%_1px]';
const heading = 'text-[0.8125rem] font-medium tracking-[0.14em] text-band-muted uppercase';
const NEW_TAB = <span className="sr-only"> (opens in a new tab)</span>;

function FooterLink({ href, children, external }: { href: string; children: React.ReactNode; external?: boolean }) {
  const inner = <span className={underline}>{children}</span>;
  if (external || !href.startsWith('/')) {
    return (
      <a href={href} className={rowLink} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
        {inner}
        {external && NEW_TAB}
      </a>
    );
  }
  return (
    <Link href={href} className={rowLink}>
      {inner}
    </Link>
  );
}

function Column({ title, className, children }: { title: string; className?: string; children: React.ReactNode }) {
  return (
    <nav aria-label={title} className={className}>
      <h2 className={heading}>{title}</h2>
      <div className="mt-3 lg:mt-4">{children}</div>
    </nav>
  );
}

export function SiteFooter({ settings: s, academy = false }: { settings: StudioSettings; academy?: boolean }) {
  const wa = whatsappLink(s.whatsapp, s.publicWhatsappMessage ?? undefined);
  const ig = instagramUrl(s.instagramHandle);
  const tel = telHref(s.phone);
  const place = [s.address, s.city].filter(Boolean).join(', ');
  const days = workingDaysLabel(s.workingDays);
  const areas = s.serviceAreas.map((a) => a.trim()).filter(Boolean);
  const social = [
    ig && { href: ig, label: 'Instagram', icon: <InstagramIcon className="h-5 w-5" /> },
    s.facebookUrl && { href: s.facebookUrl, label: 'Facebook', icon: <FacebookIcon className="h-5 w-5" /> },
    s.youtubeUrl && { href: s.youtubeUrl, label: 'YouTube', icon: <YouTubeIcon className="h-5 w-5" /> },
  ].filter(Boolean) as { href: string; label: string; icon: React.ReactNode }[];
  const year = new Date().getFullYear();

  const explore = [
    ['/services', 'Services'],
    ['/portfolio', 'Portfolio'],
    academy && ['/academy', 'Academy'],
    ['/about', 'About'],
    ['/contact', 'Contact'],
  ].filter(Boolean) as [string, string][];
  const legal: [string, string][] = [
    ['/policies', 'Booking & cancellation policy'],
    ['/terms', 'Terms'],
    ['/privacy', 'Privacy'],
  ];
  const hasContact = !!(tel || wa || s.contactEmail || place || s.mapUrl);
  const hasBookings = !!(days || areas.length);
  const columnCount = 2 + (hasContact ? 1 : 0) + (hasBookings ? 1 : 0);

  return (
    <footer className="relative overflow-hidden bg-band-2 text-band-ink-2">
      <InkBlossom
        id="footer-blossom"
        wash={false}
        className="pointer-events-none absolute -top-16 -right-24 hidden h-[420px] w-[420px] opacity-30 [--floral-line:var(--band-accent)] [--petal-tint:transparent] md:block lg:hidden"
      />
      <div className={cn(ui.container, 'relative grid gap-12 pt-16 pb-12 lg:grid-cols-12 lg:gap-10 lg:pt-20 lg:pb-16')}>
        {/* Brand */}
        <div className="lg:col-span-4 lg:pr-6">
          <p className="display text-[2.5rem] leading-[1.05] text-band-ink md:text-5xl">{s.studioName}</p>
          {s.tagline && <p className="mt-3 max-w-sm text-[15px] leading-relaxed text-band-ink-2">{s.tagline}</p>}
          {s.responseTimeHours > 0 && (
            <p className="mt-2 max-w-sm text-[14px] leading-relaxed text-band-muted">Booking requests are answered within {s.responseTimeHours} hours.</p>
          )}
          <Link href="/book" className={cn(ui.btnOnBand, 'mt-7')}>
            Check your date
          </Link>
          {social.length > 0 && (
            <ul className="mt-6 -ml-3 flex items-center gap-1" aria-label="Social media">
              {social.map((x) => (
                <li key={x.label}>
                  <a
                    href={x.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-11 w-11 items-center justify-center rounded-full text-band-ink transition-colors hover:bg-band-line hover:text-band-accent"
                    aria-label={`${x.label} (opens in a new tab)`}
                  >
                    {x.icon}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Columns. On phones: Explore and Legal side by side, then Contact and Bookings full width. */}
        <div
          className={cn(
            'grid grid-cols-2 gap-x-6 gap-y-10 sm:gap-x-10 lg:col-span-8 lg:gap-x-8',
            columnCount === 4 ? 'lg:grid-cols-[0.8fr_1.25fr_1.1fr_1fr]' : columnCount === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2',
          )}
        >
          <Column title="Explore" className="order-1 lg:order-none">
            <ul>
              {explore.map(([href, label]) => (
                <li key={href}>
                  <FooterLink href={href}>{label}</FooterLink>
                </li>
              ))}
            </ul>
          </Column>

          {hasContact && (
            <Column title="Contact" className="order-3 col-span-2 sm:col-span-1 lg:order-none">
              <ul>
                {tel && (
                  <li>
                    <FooterLink href={tel}>
                      <span className="tabular">{s.phone}</span>
                    </FooterLink>
                  </li>
                )}
                {wa && (
                  <li>
                    <a href={wa} target="_blank" rel="noopener noreferrer" className={cn(rowLink, 'gap-2')}>
                      <WhatsAppIcon className="h-4 w-4 shrink-0" />
                      <span className={underline}>WhatsApp</span>
                      {NEW_TAB}
                    </a>
                  </li>
                )}
                {s.contactEmail && (
                  <li>
                    <FooterLink href={`mailto:${s.contactEmail}`}>
                      <span className="[overflow-wrap:anywhere]">{s.contactEmail}</span>
                    </FooterLink>
                  </li>
                )}
              </ul>
              {place && <address className="mt-3 lg:mt-1.5 text-[15px] leading-relaxed text-band-ink-2 not-italic">{place}</address>}
              {s.mapUrl && (
                <FooterLink href={s.mapUrl} external>
                  Get directions
                </FooterLink>
              )}
            </Column>
          )}

          {hasBookings && (
            <Column title="Bookings" className="order-4 col-span-2 sm:col-span-1 lg:order-none">
              <dl className="space-y-4 text-[15px] leading-relaxed lg:pt-1.5">
                {days && (
                  <div>
                    <dt className="text-[14px] text-band-muted">Booking days</dt>
                    <dd className="mt-0.5 text-band-ink">{days}</dd>
                  </div>
                )}
                {areas.length > 0 && (
                  <div>
                    <dt className="text-[14px] text-band-muted">We travel to</dt>
                    <dd className="mt-0.5 text-band-ink">{listSentence(areas)}</dd>
                  </div>
                )}
              </dl>
            </Column>
          )}

          <Column title="Legal" className="order-2 lg:order-none">
            <ul>
              {legal.map(([href, label]) => (
                <li key={href}>
                  <FooterLink href={href}>{label}</FooterLink>
                </li>
              ))}
              <li className="mt-2 lg:mt-3">
                <Link href="/admin/login" rel="nofollow" className={cn(rowLink, 'text-[14px] text-band-muted hover:text-band-ink')}>
                  <span className={underline}>Staff login</span>
                </Link>
              </li>
            </ul>
          </Column>
        </div>
      </div>

      {/* With a floating WhatsApp button on the page, extra room at the bottom keeps it off the last line. */}
      <div className="relative border-t border-band-line">
        <div
          className={cn(
            ui.container,
            'flex flex-col gap-3 pt-6 text-[14px] leading-relaxed text-band-muted lg:flex-row lg:items-baseline lg:justify-between lg:gap-8',
            wa ? 'pb-[5.5rem] min-[1360px]:pb-7' : 'pb-7',
          )}
        >
          <p>
            © {year} {s.studioName}. All rights reserved.
          </p>
          {/* Phones: the company name, then the website on its own line. Wider screens: one line, wrapping if it must. */}
          <p className="lg:text-right">
            Designed &amp; Developed By Evolw Digital Private Limited<span className="hidden lg:inline"> |</span>{' '}
            <a
              href="https://www.evolw.in"
              target="_blank"
              rel="noopener"
              className="group mt-1 flex min-h-11 w-fit items-center text-band-ink hover:text-band-accent lg:mt-0 lg:inline lg:min-h-0"
            >
              <span className={underline}>www.evolw.in</span>
              {NEW_TAB}
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
