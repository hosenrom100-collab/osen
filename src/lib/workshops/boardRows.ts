import type { Session } from "./types";

/** "09:15" → "9:15" */
export const hm = (t: string) => t.replace(/^0/, "");

/** One row of the לוז board: items that overlap in time share it, side by side. */
export type BoardRow = { start: string; end: string; items: Session[] };

/** A day's items as board rows, in time order; a row runs from its first start to its last end. */
export function rowsOf(list: Session[]): BoardRow[] {
  const rows: BoardRow[] = [];
  for (const s of [...list].sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end))) {
    const last = rows[rows.length - 1];
    if (last && s.start < last.end) { last.items.push(s); if (s.end > last.end) last.end = s.end; }
    else rows.push({ start: s.start, end: s.end, items: [s] });
  }
  return rows;
}
