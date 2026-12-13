// What the public website may show of the studio's prices.
//
// The studio can keep every price off the website (Website → Services → "Show prices on the
// website"). Then the public loaders pass the pages copies with the amounts removed, so the
// existing "Price on request" wording applies everywhere and no amount reaches the browser,
// search engines or the booking estimate. Prices stay in the admin and on each client's own
// quotation. Packages have their own switch ("Packages on the website"): off, the website lists
// only the services, and each service's own price. Pure functions, shared by the loaders and
// the tests.

import { policiesOf, type PolicySource, type StudioPolicies } from './policies';
import type { PriceType } from './constants';

interface Priced {
  priceFrom: number | null;
  priceType: PriceType;
  storedPriceFrom?: number | null;
  storedPriceType?: PriceType;
  packages: { price: number | null }[];
  addons: { price: number | null }[];
}

/** A service as the website shows it when prices are hidden: everything on request. */
export function withoutServicePrices<T extends Priced>(s: T): T {
  return {
    ...s,
    priceFrom: null,
    priceType: 'ON_REQUEST',
    ...('storedPriceFrom' in s ? { storedPriceFrom: null, storedPriceType: 'ON_REQUEST' as PriceType } : {}),
    packages: s.packages.map((p) => ({ ...p, price: null })),
    addons: s.addons.map((a) => ({ ...a, price: null })),
  };
}

/**
 * A service as the website shows it when packages are for the team only: no packages, and its
 * own price (the admin's "from" price otherwise follows the cheapest package).
 */
export function withoutPackages<T extends Priced>(s: T): T {
  return {
    ...s,
    ...('storedPriceFrom' in s ? { priceFrom: s.storedPriceFrom ?? null, priceType: s.storedPriceType ?? s.priceType } : {}),
    packages: [],
  };
}

/** The services as the website may show them, given the two website switches. */
export function publicCatalog<T extends Priced>(services: T[], show: { showPrices: boolean; showPackages: boolean }): T[] {
  return services.map((s) => {
    const listed = show.showPackages ? s : withoutPackages(s);
    return show.showPrices ? listed : withoutServicePrices(listed);
  });
}

/** A course with its batches, as the website shows it when prices are hidden. */
export function withoutCourseFees<T extends { fee: number | null; batches: { fee: number | null }[] }>(c: T): T {
  return { ...c, fee: null, batches: c.batches.map((b) => ({ ...b, fee: null })) };
}

/**
 * The policies as the public pages describe them. With prices hidden, the charge amounts are
 * left out, and the wording falls back to "agreed in your quotation". A charge of 0 ("no charge
 * for changing your date") is a promise, not a price, so it stays.
 */
export function publicPolicies(s: PolicySource & { showPrices: boolean }): StudioPolicies {
  const p = policiesOf(s);
  if (s.showPrices) return p;
  const hide = (v: number | null) => (v !== null && v > 0 ? null : v);
  return { ...p, overtimeRate: hide(p.overtimeRate), earlyStartFee: hide(p.earlyStartFee), rescheduleFee: hide(p.rescheduleFee) };
}
