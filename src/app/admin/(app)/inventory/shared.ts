// Labels shared by the inventory server code and its client forms.
export const MOVEMENT_KINDS = {
  PURCHASE: 'Purchase / received',
  USED: 'Used on a booking',
  WASTAGE: 'Wastage / expired / damaged',
  COUNT: 'Stock count (set the total)',
} as const;
export type MovementKind = keyof typeof MOVEMENT_KINDS;

export const UNIT_SUGGESTIONS = ['pcs', 'ml', 'g', 'bottles', 'tubes', 'palettes', 'sets', 'packs'];

/** Show 2.50 as "2.5" and 3.00 as "3". */
export function formatQty(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}
