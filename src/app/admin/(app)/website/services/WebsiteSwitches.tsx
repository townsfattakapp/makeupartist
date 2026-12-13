'use client';

import type { ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { setShowPackagesAction, setShowPricesAction } from '../actions';
import { Button, FormError, useAction } from '@/components/admin/forms';
import { Badge } from '@/components/admin/primitives';

/**
 * What the public website shows of the studio's prices and packages: one switch each.
 * Quotations always show the price and the package.
 */
export function WebsiteSwitches({ showPrices, showPackages }: { showPrices: boolean; showPackages: boolean }) {
  const prices = useAction(setShowPricesAction, {
    success: () => (showPrices ? 'Prices are now hidden on the website.' : 'Prices are now shown on the website.'),
  });
  const packages = useAction(setShowPackagesAction, {
    success: () => (showPackages ? 'Packages are now hidden on the website.' : 'Packages are now shown on the website.'),
  });
  return (
    <section aria-labelledby="on-the-site" className="mb-5 rounded-[var(--radius-card)] border border-line bg-surface">
      <h2 id="on-the-site" className="border-b border-line px-4 py-3 text-[15px] font-semibold text-ink sm:px-5">
        What the website shows
      </h2>
      <div className="divide-y divide-line">
        <Row
          id="prices-on-site"
          title="Prices"
          badge={<Badge tone={showPrices ? 'info' : 'neutral'}>{showPrices ? 'Shown' : 'On request'}</Badge>}
          text={
            showPrices
              ? 'The website shows the prices set below, on packages and add-ons, as an estimate on the booking form, on academy course fees and on your policy charges.'
              : 'The website says “Price on request” for every service, add-on and course, the booking form shows no estimate, and policy charges are described without amounts. The prices below stay here for your own use.'
          }
          button={
            <Button type="button" className="shrink-0" pending={prices.pending} onClick={() => prices.run({ showPrices: !showPrices })}>
              {showPrices ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} {showPrices ? 'Hide prices' : 'Show prices'}
            </Button>
          }
          error={prices.error}
        />
        <Row
          id="packages-on-site"
          title="Packages"
          badge={<Badge tone={showPackages ? 'info' : 'neutral'}>{showPackages ? 'Shown' : 'Team only'}</Badge>}
          text={
            showPackages
              ? 'Service pages list their packages, and clients choose one in the booking form.'
              : 'The website shows only the services. You create packages on each service below and pick one on enquiries, bookings and quotations; clients see the package in their quotation.'
          }
          button={
            <Button type="button" className="shrink-0" pending={packages.pending} onClick={() => packages.run({ showPackages: !showPackages })}>
              {showPackages ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} {showPackages ? 'Hide packages' : 'Show packages'}
            </Button>
          }
          error={packages.error}
        />
      </div>
      <p className="border-t border-line px-4 py-2.5 text-[13px] text-muted sm:px-5">Quotations you send always show the price and the package.</p>
    </section>
  );
}

function Row({ id, title, badge, text, button, error }: { id: string; title: string; badge: ReactNode; text: string; button: ReactNode; error: string | null }) {
  return (
    <div aria-labelledby={id} role="group" className="px-4 py-4 sm:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 id={id} className="flex flex-wrap items-center gap-2 text-[14px] font-medium text-ink">
            {title} {badge}
          </h3>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">{text}</p>
        </div>
        {button}
      </div>
      {error && <FormError error={error} />}
    </div>
  );
}
