'use client';

import { Eye, EyeOff } from 'lucide-react';
import { setShowPricesAction } from '../actions';
import { Button, FormError, useAction } from '@/components/admin/forms';
import { Badge } from '@/components/admin/primitives';

/** One switch for every price on the public website. Quotations always show the price. */
export function PricesSwitch({ showPrices }: { showPrices: boolean }) {
  const save = useAction(setShowPricesAction, {
    success: (/* null */) => (showPrices ? 'Prices are now hidden on the website.' : 'Prices are now shown on the website.'),
  });
  return (
    <section aria-labelledby="prices-on-site" className="mb-5 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-4 sm:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 id="prices-on-site" className="flex flex-wrap items-center gap-2 text-[15px] font-medium text-ink">
            Prices on the website
            <Badge tone={showPrices ? 'info' : 'neutral'}>{showPrices ? 'Shown' : 'On request'}</Badge>
          </h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
            {showPrices
              ? 'The website shows the prices set below, on packages and add-ons, as an estimate on the booking form, on academy course fees and on your policy charges.'
              : 'The website says “Price on request” for every service, package, add-on and course, the booking form shows no estimate, and policy charges are described without amounts. The prices below stay here for your own use.'}{' '}
            Quotations you send always show the price.
          </p>
        </div>
        <Button type="button" className="shrink-0" pending={save.pending} onClick={() => save.run({ showPrices: !showPrices })}>
          {showPrices ? (
            <>
              <EyeOff className="h-4 w-4" /> Hide prices
            </>
          ) : (
            <>
              <Eye className="h-4 w-4" /> Show prices
            </>
          )}
        </Button>
      </div>
      {save.error && <FormError error={save.error} />}
    </section>
  );
}
