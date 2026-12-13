// Pure helpers for drawing the calendar (shared by server rendering and tests).

export interface Span {
  id: string;
  startMin: number;
  endMin: number;
}

export interface Placed extends Span {
  lane: number;
  lanes: number;
}

/**
 * Side-by-side layout for overlapping events: each event gets a lane, and every event in a
 * group of mutually-overlapping events knows how many lanes that group needs.
 */
export function layoutLanes(spans: Span[]): Placed[] {
  const sorted = [...spans].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const out: Placed[] = [];
  let cluster: Placed[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((p) => p.lane + 1));
    for (const p of cluster) p.lanes = lanes;
    out.push(...cluster);
    cluster = [];
  };
  for (const s of sorted) {
    if (cluster.length && s.startMin >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    const used = new Set(cluster.filter((p) => p.endMin > s.startMin).map((p) => p.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    cluster.push({ ...s, lane, lanes: 1 });
    clusterEnd = Math.max(clusterEnd, s.endMin);
  }
  if (cluster.length) flush();
  return out;
}

/** Monday-first grid of dates covering the month of `iso` (5 or 6 weeks). */
export function monthGrid(iso: string): string[] {
  const first = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7; // Monday = 0
  const start = new Date(first);
  start.setUTCDate(first.getUTCDate() - offset);
  const days: string[] = [];
  const month = first.getUTCMonth();
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    // Whole weeks only: a sixth row is added only when the month has not ended by its Monday.
    if (i === 35 && d.getUTCMonth() !== month) break;
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

/** The Monday on or before `iso`. */
export function weekStart(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
