/**
 * The participant attendance report: pure calculations, no database access (tested in tests/attendanceReport.test.ts).
 *
 * A participant is *expected* on a day when one of their programs is active that weekday, the day is not
 * closed for that program, it falls inside their own start/end dates, and it is not in the future.
 * The attendance rate counts only marked days (present / (present + absent)); expected days nobody marked
 * are reported apart, as a gap in the records, so they neither raise nor lower anyone's rate.
 */
import { NOTE_CHIPS } from "./model";

export type DayMark = { status: "present" | "absent"; late?: boolean; leftEarly?: boolean; note?: string };

export interface ReportPatient {
  id: string;
  name: string;
  programIds: string[];
  groupIds: string[];
  startDate?: string;
  endDate?: string;
  workerId?: string;
}

export interface ReportInput {
  from: string; // yyyy-MM-dd
  to: string;
  today: string;
  patients: ReportPatient[];
  programs: { id: string; activeDays: number[] }[];
  closures: { date: string; programIds: string[] }[];
  /** Day marks, key `${patientId}_${date}`. */
  days: Map<string, DayMark>;
  /** Workshop session marks in the range. */
  sessions: { patientId: string; date: string; workshopId: string; status: "present" | "absent" }[];
}

/** Absence reasons: the quick chips of the attendance screen, anything else written, or nothing. */
export const REASONS = [...NOTE_CHIPS, "אחר", "ללא סיבה"] as const;
export type Reason = (typeof REASONS)[number];

export type FlagKind = "streak" | "low" | "drop" | "unexcused" | "late" | "early" | "weekday" | "unmarked" | "treatment";
export interface Flag { kind: FlagKind; level: "high" | "mid" | "info"; text: string }

export type DayCell = "present" | "absent" | "unmarked" | "closed" | "off";

export interface PatientRow {
  patient: ReportPatient;
  expected: number;
  present: number;
  absent: number;
  unmarked: number;
  late: number;
  leftEarly: number;
  /** present / (present + absent), 0–100; null when nothing was marked. */
  rate: number | null;
  /** Rate in the second half of the period minus the first half, in points; null when either half is too thin. */
  trend: number | null;
  longestStreak: number;
  /** Absences in a row up to the last marked day of the period. */
  currentStreak: number;
  lastPresent: string | null;
  reasons: Record<Reason, number>;
  /** Absence rate by weekday (0 = Sunday): [absent, marked]. */
  byWeekday: [number, number][];
  sessionsPresent: number;
  sessionsAbsent: number;
  /** One cell per date of the period, for the day strip. */
  cells: { date: string; cell: DayCell; late?: boolean; leftEarly?: boolean; note?: string }[];
  flags: Flag[];
  /** From the start of treatment until today (filled by the screen once the history is loaded). */
  treatment?: TreatmentTrend;
}

export interface Totals { present: number; absent: number; unmarked: number; late: number; leftEarly: number; expected: number; rate: number | null }

export interface Report {
  dates: string[];
  rows: PatientRow[];
  totals: Totals;
  byWeekday: { day: number; present: number; absent: number; rate: number | null }[];
  byReason: Record<Reason, number>;
  byWorkshop: { workshopId: string; present: number; absent: number; participants: number; rate: number | null }[];
}

// ── dates ──────────────────────────────────────────────────────────────────────────────────

const utc = (d: string) => new Date(`${d}T00:00:00Z`);
export const weekdayOf = (d: string) => utc(d).getUTCDay();
export const addDaysISO = (d: string, n: number) => { const x = utc(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 800; d = addDaysISO(d, 1)) out.push(d);
  return out;
}
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);

/** Which reason an absence note gives. */
export function reasonOf(note?: string): Reason {
  const t = note?.trim();
  if (!t) return "ללא סיבה";
  return (NOTE_CHIPS.find(c => t.includes(c)) as Reason | undefined) ?? "אחר";
}

const emptyReasons = () => Object.fromEntries(REASONS.map(r => [r, 0])) as Record<Reason, number>;

// ── the report ─────────────────────────────────────────────────────────────────────────────

export const THRESHOLDS = { lowRate: 70, veryLowRate: 50, minMarked: 4, streak: 3, drop: 20, repeated: 3, weekdayRate: 60, unmarked: 3 };

export function buildReport(input: ReportInput): Report {
  const { from, to, today, patients, programs, closures, days, sessions } = input;
  const dates = datesBetween(from, to);
  const progById = new Map(programs.map(p => [p.id, p]));
  const closed = (programId: string, date: string) => closures.some(c => c.date === date && (!c.programIds.length || c.programIds.includes(programId)));
  const mid = dates[Math.floor(dates.length / 2)] ?? from;

  const sessionsBy = new Map<string, { present: number; absent: number }>();
  for (const s of sessions) {
    const c = sessionsBy.get(s.patientId) ?? { present: 0, absent: 0 };
    c[s.status]++;
    sessionsBy.set(s.patientId, c);
  }

  const rows: PatientRow[] = patients.map(p => {
    const progs = p.programIds.map(id => progById.get(id)).filter(Boolean) as { id: string; activeDays: number[] }[];
    const row: PatientRow = {
      patient: p, expected: 0, present: 0, absent: 0, unmarked: 0, late: 0, leftEarly: 0, rate: null, trend: null,
      longestStreak: 0, currentStreak: 0, lastPresent: null, reasons: emptyReasons(),
      byWeekday: Array.from({ length: 7 }, () => [0, 0] as [number, number]),
      sessionsPresent: sessionsBy.get(p.id)?.present ?? 0, sessionsAbsent: sessionsBy.get(p.id)?.absent ?? 0,
      cells: [], flags: [],
    };
    const half = [{ p: 0, m: 0 }, { p: 0, m: 0 }];
    let streak = 0;
    for (const date of dates) {
      const wd = weekdayOf(date);
      const inStay = (!p.startDate || date >= p.startDate) && (!p.endDate || date <= p.endDate);
      const activeProgs = progs.filter(g => g.activeDays.includes(wd));
      const isClosed = activeProgs.length > 0 && activeProgs.every(g => closed(g.id, date));
      const expected = inStay && date <= today && activeProgs.length > 0 && !isClosed;
      const m = days.get(`${p.id}_${date}`);
      if (expected) row.expected++;
      if (!m) {
        row.cells.push({ date, cell: expected ? "unmarked" : isClosed && inStay ? "closed" : "off" });
        if (expected) row.unmarked++;
        continue; // an unmarked day neither breaks nor extends an absence streak
      }
      row.cells.push({ date, cell: m.status, late: m.late, leftEarly: m.leftEarly, note: m.note });
      row.byWeekday[wd][1]++;
      half[date < mid ? 0 : 1].m++;
      if (m.status === "present") {
        row.present++; half[date < mid ? 0 : 1].p++;
        if (m.late) row.late++;
        if (m.leftEarly) row.leftEarly++;
        row.lastPresent = date;
        streak = 0;
      } else {
        row.absent++;
        row.byWeekday[wd][0]++;
        row.reasons[reasonOf(m.note)]++;
        streak++;
        row.longestStreak = Math.max(row.longestStreak, streak);
      }
    }
    row.currentStreak = streak;
    row.rate = pct(row.present, row.present + row.absent);
    if (half[0].m >= 3 && half[1].m >= 3) row.trend = pct(half[1].p, half[1].m)! - pct(half[0].p, half[0].m)!;
    row.flags = flagsOf(row);
    return row;
  });

  const totals: Totals = { present: 0, absent: 0, unmarked: 0, late: 0, leftEarly: 0, expected: 0, rate: null };
  const byReason = emptyReasons();
  const wk = Array.from({ length: 7 }, () => ({ present: 0, absent: 0 }));
  for (const r of rows) {
    totals.present += r.present; totals.absent += r.absent; totals.unmarked += r.unmarked;
    totals.late += r.late; totals.leftEarly += r.leftEarly; totals.expected += r.expected;
    for (const k of REASONS) byReason[k] += r.reasons[k];
    r.byWeekday.forEach(([a, m], d) => { wk[d].absent += a; wk[d].present += m - a; });
  }
  totals.rate = pct(totals.present, totals.present + totals.absent);

  const ws = new Map<string, { present: number; absent: number; people: Set<string> }>();
  for (const s of sessions) {
    const c = ws.get(s.workshopId) ?? { present: 0, absent: 0, people: new Set<string>() };
    c[s.status]++; c.people.add(s.patientId);
    ws.set(s.workshopId, c);
  }

  return {
    dates, rows, totals, byReason,
    byWeekday: wk.map((c, day) => ({ day, ...c, rate: pct(c.present, c.present + c.absent) })).filter(d => d.present + d.absent > 0),
    byWorkshop: [...ws].map(([workshopId, c]) => ({ workshopId, present: c.present, absent: c.absent, participants: c.people.size, rate: pct(c.present, c.present + c.absent) }))
      .sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101)),
  };
}

const DAY_NAME = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

/** What a therapist should look at, most urgent first. */
export function flagsOf(r: PatientRow): Flag[] {
  const T = THRESHOLDS, f: Flag[] = [];
  const marked = r.present + r.absent;
  if (r.currentStreak >= T.streak) f.push({ kind: "streak", level: "high", text: `${r.currentStreak} היעדרויות ברצף, עד היום האחרון שסומן` });
  else if (r.longestStreak >= T.streak) f.push({ kind: "streak", level: "mid", text: `רצף של ${r.longestStreak} היעדרויות בתקופה` });
  if (r.rate !== null && marked >= T.minMarked && r.rate < T.lowRate)
    f.push({ kind: "low", level: r.rate < T.veryLowRate ? "high" : "mid", text: `נוכחות ${r.rate}% (${r.present} מתוך ${marked})` });
  if (r.trend !== null && r.trend <= -T.drop) f.push({ kind: "drop", level: "mid", text: `ירידה של ${-r.trend} נקודות בחצי השני של התקופה` });
  if (r.reasons["ללא אישור"] >= 2) f.push({ kind: "unexcused", level: "mid", text: `${r.reasons["ללא אישור"]} היעדרויות ללא אישור` });
  if (r.late >= T.repeated) f.push({ kind: "late", level: "info", text: `${r.late} איחורים` });
  if (r.leftEarly >= T.repeated) f.push({ kind: "early", level: "info", text: `${r.leftEarly} יציאות מוקדמות` });
  r.byWeekday.forEach(([a, m], d) => {
    if (m >= 3 && pct(a, m)! >= T.weekdayRate && (r.rate ?? 0) >= T.lowRate - 10) f.push({ kind: "weekday", level: "info", text: `נעדר/ת בדרך כלל ביום ${DAY_NAME[d]} (${a} מתוך ${m})` });
  });
  if (r.unmarked >= T.unmarked) f.push({ kind: "unmarked", level: "info", text: `${r.unmarked} ימים בלי סימון נוכחות` });
  const order = { high: 0, mid: 1, info: 2 };
  return f.sort((a, b) => order[a.level] - order[b.level]);
}

/** Rows that need attention (not counting a records gap alone), most urgent first. */
export function attentionList(rows: PatientRow[]): PatientRow[] {
  const score = (r: PatientRow) => r.flags.reduce((s, f) => s + (f.kind === "unmarked" ? 0 : f.level === "high" ? 100 : f.level === "mid" ? 10 : 1), 0);
  return rows.filter(r => score(r) > 0).sort((a, b) => score(b) - score(a) || (a.rate ?? 101) - (b.rate ?? 101));
}

export { DAY_NAME };

// ── trend over the whole treatment ─────────────────────────────────────────────────────────

export interface MonthStat { month: string; present: number; absent: number; late: number; leftEarly: number; rate: number | null; issues: number | null }
export type Direction = "better" | "worse" | "steady" | "early";
export interface TreatmentTrend {
  since: string | null;          // start of treatment (start date, or the first mark)
  months: MonthStat[];           // every month from the start to today, empty ones included
  /** Attendance: the first two months with marks against the last two. */
  attendance: { dir: Direction; from: number | null; to: number | null; delta: number | null };
  /** Late arrivals + early leaves per present day, in %: lower is better. */
  punctuality: { dir: Direction; from: number | null; to: number | null; delta: number | null };
}

export const TREND = { minMonths: 3, windowMonths: 2, minMarked: 4, points: 10 };

const monthOf = (d: string) => d.slice(0, 7);
function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  const end = to.slice(0, 7);
  for (let i = 0; i < 240; i++) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    if (k > end) break;
    out.push(k);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/** How a participant's attendance and punctuality moved from the start of treatment until today. */
export function treatmentTrend(patientId: string, startDate: string | undefined, days: Map<string, DayMark>, today: string): TreatmentTrend {
  const mine: [string, DayMark][] = [];
  const prefix = `${patientId}_`;
  for (const [k, m] of days) if (k.startsWith(prefix) && k.length === prefix.length + 10) {
    const d = k.slice(prefix.length);
    if (d <= today && (!startDate || d >= startDate)) mine.push([d, m]);
  }
  mine.sort((a, b) => a[0].localeCompare(b[0]));
  const since = startDate || mine[0]?.[0] || null;
  const empty = { dir: "early" as Direction, from: null, to: null, delta: null };
  if (!since) return { since, months: [], attendance: empty, punctuality: empty };

  const byMonth = new Map(monthsBetween(since, today).map(k => [k, { month: k, present: 0, absent: 0, late: 0, leftEarly: 0 }]));
  for (const [d, m] of mine) {
    const b = byMonth.get(monthOf(d));
    if (!b) continue;
    if (m.status === "present") { b.present++; if (m.late) b.late++; if (m.leftEarly) b.leftEarly++; } else b.absent++;
  }
  const months: MonthStat[] = [...byMonth.values()].map(b => ({ ...b, rate: pct(b.present, b.present + b.absent), issues: pct(b.late + b.leftEarly, b.present) }));

  // The opening and the latest stretch: two months each, among months that have marks.
  const marked = months.filter(m => m.present + m.absent > 0);
  if (marked.length < TREND.minMonths) return { since, months, attendance: empty, punctuality: empty };
  const w = Math.min(TREND.windowMonths, Math.floor(marked.length / 2));
  const head = marked.slice(0, w), tail = marked.slice(-w);
  const agg = (ms: MonthStat[]) => ms.reduce((a, m) => ({ p: a.p + m.present, a: a.a + m.absent, i: a.i + m.late + m.leftEarly }), { p: 0, a: 0, i: 0 });
  const h = agg(head), t = agg(tail);
  const compare = (from: number | null, to: number | null, lowerIsBetter: boolean) => {
    if (from === null || to === null) return empty;
    const delta = to - from;
    const dir: Direction = Math.abs(delta) < TREND.points ? "steady" : (delta > 0) !== lowerIsBetter ? "better" : "worse";
    return { dir, from, to, delta };
  };
  const enough = h.p + h.a >= TREND.minMarked && t.p + t.a >= TREND.minMarked;
  return {
    since, months,
    attendance: enough ? compare(pct(h.p, h.p + h.a), pct(t.p, t.p + t.a), false) : empty,
    punctuality: enough && h.p >= TREND.minMarked && t.p >= TREND.minMarked ? compare(pct(h.i, h.p), pct(t.i, t.p), true) : empty,
  };
}

/** Findings from the treatment trend, to join the period's flags. */
export function trendFlags(t: TreatmentTrend): Flag[] {
  const f: Flag[] = [];
  if (t.attendance.dir === "worse") f.push({ kind: "treatment", level: "mid", text: `החמרה בנוכחות מתחילת הטיפול: ${t.attendance.from}% ← ${t.attendance.to}%` });
  if (t.punctuality.dir === "worse") f.push({ kind: "treatment", level: "info", text: `יותר איחורים/יציאות מתחילת הטיפול: ${t.punctuality.from}% ← ${t.punctuality.to}% מהימים` });
  return f;
}
