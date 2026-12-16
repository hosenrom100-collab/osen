import type { Session } from "./types";

/** "09:15" → "9:15" */
export const hm = (t: string) => t.replace(/^0/, "");

/** One row of the לוז board: activities that overlap in time share it, side by side. */
export type BoardRow = { start: string; end: string; items: Session[] };

/**
 * A day's items as board rows, in time order.
 * A meal / break / transport (band) always has a row of its own with its own exact times, even when it
 * overlaps an activity: it is never folded into an activity's row (that made "הפסקה 10:15–12:00").
 * Activities that overlap share one row, which runs from the first start to the last end.
 */
export function rowsOf(list: Session[]): BoardRow[] {
  const rows: BoardRow[] = [];
  let open: BoardRow | null = null; // the last row of activities, still open to overlapping ones
  for (const s of [...list].sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end))) {
    if (s.band) { rows.push({ start: s.start, end: s.end, items: [s] }); continue; }
    if (open && s.start < open.end) { open.items.push(s); if (s.end > open.end) open.end = s.end; continue; }
    open = { start: s.start, end: s.end, items: [s] };
    rows.push(open);
  }
  return rows;
}
