import { Session } from "./types";
import { toMin as mins } from "./dates";

/**
 * Google-calendar style rows: one row every 5 minutes, so height is proportional to time and an hour is
 * the same height everywhere. An empty week shows 08:00–17:00 (a grid to click on); otherwise the day runs from 08:00
 * (or earlier) to half an hour past the last activity, in whole hours.
 */
export const LINEAR_STEP = 5;
export function linearRows(all: Session[], from = 8 * 60, to = 17 * 60) {
  let lo = from, hi = to;
  if (all.length) {
    // Show the day that is there: from 08:00 (or earlier) to half an hour after the last activity, rounded to the hour,
    // but at least 6 hours, so short days do not leave the bottom of the screen empty.
    lo = Math.min(from, ...all.map(s => Math.floor(mins(s.start) / 60) * 60));
    hi = Math.max(lo + 6 * 60, ...all.map(s => Math.ceil((mins(s.end) + 30) / 60) * 60));
  }
  hi = Math.min(hi, 24 * 60);
  const times: number[] = [];
  for (let t = lo; t <= hi; t += LINEAR_STEP) times.push(t);
  const covered = times.slice(0, -1).map(() => true);
  const last = times.length - 1;
  const rowOf = (t: string) => Math.min(last, Math.max(0, Math.round((mins(t) - lo) / LINEAR_STEP)));
  return { times, covered, rowOf };
}

export interface Packed { col: number; cols: number; span: number }

/**
 * Google Calendar's layout for one day column. Events that run into each other form a cluster; inside a cluster
 * each event takes the first column free at its start time, so back-to-back events reuse a column. All events of a
 * cluster share its column count, and an event stretches over the columns to its side that stay free for its
 * whole time. Events that overlap nothing take the full width.
 */
export function packDay(list: Session[], rank: (s: Session) => number = () => 0): Map<string, Packed> {
  const out = new Map<string, Packed>();
  // Same start: lower rank first (e.g. a group's place), so a group keeps its side from hour to hour; then longer first.
  const sorted = [...list].sort((a, b) => mins(a.start) - mins(b.start) || rank(a) - rank(b) || mins(b.end) - mins(a.end) || a.id.localeCompare(b.id));
  const flush = (cluster: { s: Session; col: number }[], columns: Session[][]) => {
    const n = columns.length;
    for (const { s, col } of cluster) {
      let span = 1;
      for (let j = col + 1; j < n; j++) {
        if (columns[j].some(o => mins(o.start) < mins(s.end) && mins(s.start) < mins(o.end))) break;
        span++;
      }
      out.set(s.id, { col, cols: n, span });
    }
  };
  let cluster: { s: Session; col: number }[] = [];
  let columns: Session[][] = [];
  let clusterEnd = -1;
  for (const s of sorted) {
    const st = mins(s.start), en = Math.max(mins(s.end), st + 1);
    if (cluster.length && st >= clusterEnd) { flush(cluster, columns); cluster = []; columns = []; clusterEnd = -1; }
    let col = columns.findIndex(c => mins(c[c.length - 1].end) <= st);
    if (col < 0) { columns.push([]); col = columns.length - 1; }
    columns[col].push(s);
    cluster.push({ s, col });
    clusterEnd = Math.max(clusterEnd, en);
  }
  if (cluster.length) flush(cluster, columns);
  return out;
}
