// Server-safe chart constants. Kept out of charts.tsx ('use client') because plain objects
// exported from a client module reach Server Components as client references, not values.

export type Slot = 1 | 2 | 3;
export interface SeriesDef {
  key: string;
  name: string;
  slot: Slot;
}

/**
 * Validated palette (dataviz validator, admin card surfaces #fffdf9 / #1b1815, all pairs pass):
 *   slot 1 blue   #3a6ea5 / #4f8bd0  → Cash received
 *   slot 2 bronze #b07c35 / #c28a3e  → Expenses
 *   slot 3 berry  #a04f6b / #bb6283  → Booked value
 */
export const VIZ_VARS =
  '[--viz-1:#3a6ea5] [--viz-2:#b07c35] [--viz-3:#a04f6b] dark:[--viz-1:#4f8bd0] dark:[--viz-2:#c28a3e] dark:[--viz-3:#bb6283]';

/** Colour follows the entity: use these presets wherever these three measures appear. */
export const SERIES = {
  cash: { key: 'cashIn', name: 'Cash received', slot: 1 },
  expenses: { key: 'expenses', name: 'Expenses', slot: 2 },
  booked: { key: 'booked', name: 'Booked value', slot: 3 },
} as const satisfies Record<string, SeriesDef>;
