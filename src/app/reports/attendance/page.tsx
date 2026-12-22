"use client";

import { Fragment, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, getDocs, query, where } from "firebase/firestore";
import * as XLSX from "xlsx";
import { AlertTriangle, ChevronDown, ChevronRight, FileSpreadsheet, Info, Loader2, Printer, Search } from "lucide-react";
import { db } from "@/lib/firebase/config";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { loadRefs, Refs } from "@/lib/workshops/data";
import {
  addDaysISO, attentionList, buildReport, DAY_NAME, DayCell, DayMark, Direction, Flag, FlagKind, PatientRow, REASONS, TreatmentTrend, treatmentTrend, trendFlags, Report, ReportPatient,
} from "@/lib/attendance/report";

type SortKey = "name" | "rate" | "absent" | "streak" | "late" | "unmarked" | "trend" | "treatment";

// ── period ────────────────────────────────────────────────────────────────────────────────

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const todayISO = () => iso(new Date());
const monthStart = (d: Date, delta = 0) => new Date(d.getFullYear(), d.getMonth() + delta, 1);
const PRESETS: { id: string; label: string; range: () => [string, string] }[] = [
  { id: "week", label: "השבוע", range: () => { const t = todayISO(); const s = addDaysISO(t, -new Date().getDay()); return [s, addDaysISO(s, 6)]; } },
  { id: "month", label: "החודש", range: () => [iso(monthStart(new Date())), iso(new Date(monthStart(new Date(), 1).getTime() - 864e5))] },
  { id: "last", label: "חודש קודם", range: () => [iso(monthStart(new Date(), -1)), iso(new Date(monthStart(new Date()).getTime() - 864e5))] },
  { id: "q", label: "3 חודשים", range: () => [iso(monthStart(new Date(), -2)), todayISO()] },
  { id: "year", label: "מתחילת השנה", range: () => [`${new Date().getFullYear()}-01-01`, todayISO()] },
];
const fmt = (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}`;
const fmtFull = (d: string) => `${fmt(d)}.${d.slice(2, 4)}`;

// ── data ──────────────────────────────────────────────────────────────────────────────────

type Patient = ReportPatient & { active: boolean };

interface Loaded {
  refs: Refs;
  patients: Patient[];
  days: Map<string, DayMark>;
  closures: { date: string; programIds: string[] }[];
  sessions: { patientId: string; date: string; workshopId: string; status: "present" | "absent" }[];
  workshopNames: Map<string, string>;
}

async function loadAll(from: string, to: string): Promise<Loaded> {
  const range = (name: string) => getDocs(query(collection(db, name), where("date", ">=", from), where("date", "<=", to)));
  const [refs, patSnap, attSnap, noteSnap, sesSnap, cloSnap, wsSnap] = await Promise.all([
    loadRefs(), getDocs(collection(db, "patients")), range("attendance"), range("attendance_notes").catch(() => null),
    range("session_attendance").catch(() => null), range("closures").catch(() => null), getDocs(collection(db, "workshops")).catch(() => null),
  ]);

  const notes = new Map<string, string>();
  noteSnap?.forEach(d => { const x = d.data(); if (x.kind !== "session" && typeof x.patientId === "string" && typeof x.text === "string") notes.set(`${x.patientId}_${x.date}`, x.text); });

  // One mark per participant and day: older screens may have left more than one document, the newest wins.
  const picked = new Map<string, Record<string, unknown>>();
  attSnap.forEach(d => {
    const x = d.data();
    if (typeof x.patientId !== "string" || typeof x.date !== "string") return;
    const k = `${x.patientId}_${x.date}`, cur = picked.get(k);
    if (!cur || String(x.updatedAt ?? "") > String(cur.updatedAt ?? "")) picked.set(k, x);
  });
  const days = new Map<string, DayMark>();
  for (const [k, x] of picked) {
    if (x.status !== "present" && x.status !== "absent") continue;
    days.set(k, { status: x.status, late: x.status === "present" && !!x.late, leftEarly: x.status === "present" && !!x.leftEarly, note: notes.get(k) });
  }
  const marked = new Set([...days.keys()].map(k => k.slice(0, k.length - 11)));

  const patients: Patient[] = [];
  patSnap.forEach(d => {
    const x = d.data();
    const active = (x.status || "active") === "active";
    const stayedInRange = x.endDate && x.endDate >= from && (!x.startDate || x.startDate <= to);
    if (!active && !stayedInRange && !marked.has(d.id)) return; // left before the period and never marked in it
    if (x.startDate && x.startDate > to) return;
    const parts = String(x.fullName || "").trim().split(/\s+/);
    const name = `${x.firstName || parts[0] || ""} ${x.lastName || parts.slice(1).join(" ") || ""}`.trim() || "ללא שם";
    patients.push({
      id: d.id, name, programIds: x.programIds?.length ? x.programIds : x.programId ? [x.programId] : [],
      groupIds: x.groupIds?.length ? x.groupIds : x.hosenType ? [x.hosenType] : [],
      startDate: x.startDate || undefined, endDate: x.endDate || undefined, workerId: x.assignedWorkerId || undefined, active,
    });
  });

  const sessions: Loaded["sessions"] = [];
  sesSnap?.forEach(d => { const x = d.data(); if ((x.status === "present" || x.status === "absent") && typeof x.patientId === "string") sessions.push({ patientId: x.patientId, date: x.date, workshopId: x.workshopId || "", status: x.status }); });
  const closures: Loaded["closures"] = [];
  cloSnap?.forEach(d => { const x = d.data(); closures.push({ date: x.date, programIds: x.programIds || [] }); });
  const workshopNames = new Map<string, string>();
  wsSnap?.forEach(d => workshopNames.set(d.id, String(d.data().name || "")));

  return { refs, patients: patients.sort((a, b) => a.name.localeCompare(b.name, "he")), days, closures, sessions, workshopNames };
}

// ── explanations (the ⓘ bubbles) ──────────────────────────────────────────────────────────

const EXPLAIN = {
  status: "ברירת המחדל: משתתפים פעילים בלבד. ״כולם״ מוסיף משתתפים שסיימו או הוקפאו, אם היו בשהות בתקופה או סומנו בה.",
  worker: "העובד/ת הסוציאלי/ת או המטפל/ת המשויכים בתיק המשתתף. כך כל מטפל/ת רואה רק את המשתתפים שלו/ה.",
  period: "התקופה שהדוח מחושב עליה. ״החודש״, ״השבוע״ וכו׳ מתעדכנים לבד לפי התאריך של היום. טווח שנבחר ידנית נשאר קבוע.",
  saved: "הסינון נשמר בדפדפן הזה ונשאר עד שמשנים אותו.",
  rate: "אחוז הנוכחות = ימי נוכחות חלקי הימים שסומנו (נוכח + נעדר). ימים שלא סומנו לא נספרים, לא לטובה ולא לרעה.",
  participants: "מספר המשתתפים בדוח לפי הסינון, ומספר הימים בתקופה (כולל ימים שאין בהם פעילות).",
  absentDays: "סך ימי ההיעדרות של כל המשתתפים בתקופה. ״בלי סיבה רשומה״ = היעדרות שלא נכתבה לה הערה במסך הנוכחות.",
  lateEarly: "איחורים / יציאות מוקדמות: ימים שבהם המשתתף סומן נוכח, עם סימון איחור או יציאה לפני הסוף.",
  attention: "משתתפים שיש להם לפחות ממצא אחד שכדאי לבדוק טיפולית: רצף היעדרויות, נוכחות נמוכה, ירידה, היעדרות ללא אישור, איחורים חוזרים או היעדרות ביום קבוע.",
  unmarked: "ימי פעילות שבהם המשתתף היה אמור להגיע, ואף אחד לא סימן נוכחות או היעדרות. זה פער ברישום, לא היעדרות.",
  weekday: "אחוז הנוכחות של כל המשתתפים בכל יום בשבוע. עוזר לזהות יום חלש (למשל ראשון אחרי סוף שבוע).",
  reasons: "פילוח ההיעדרויות לפי ההערה שנרשמה. ״אחר״ = הערה חופשית, ״ללא סיבה״ = לא נרשמה הערה.",
  name: "שם המשתתף, ומתחתיו התוכנית והקבוצה. נקודה אדומה = ממצא ברמה גבוהה. לחיצה על השורה פותחת פירוט.",
  absent: "מספר הימים שהמשתתף סומן נעדר בתקופה.",
  streak: "רצף = הכי הרבה ימי היעדרות ברציפות בתקופה. ״עכשיו״ = כמה ימים ברציפות הוא נעדר נכון ליום האחרון שסומן. יום שלא סומן לא שובר רצף ולא מאריך אותו.",
  lateCol: "מספר האיחורים / מספר היציאות המוקדמות בתקופה.",
  trend: "מגמה = אחוז הנוכחות בחצי השני של התקופה פחות האחוז בחצי הראשון, בנקודות. ▼ ירידה, ▲ עלייה. מופיע רק כשיש לפחות 3 ימים מסומנים בכל חצי.",
  unmarkedCol: "ימי פעילות של המשתתף שלא סומנו בהם נוכחות או היעדרות.",
  days: "ריבוע לכל יום פעילות: ירוק נוכח, אדום נעדר, צהוב לא סומן, אפור סגור. מסגרת חומה = איחור או יציאה מוקדמת. מעבר עם העכבר מראה תאריך והערה.",
  workshops: "נוכחות במפגשי הסדנאות לפי סימון הנוכחות בכל מפגש (לא נוכחות היום). הסדנאות עם הנוכחות הנמוכה ביותר למעלה.",
  expected: "ימים צפויים = ימים שהתוכנית של המשתתף פעילה בהם, בתוך תאריכי השהות שלו, לא סגורים ביומן ולא בעתיד.",
  lastPresent: "היום האחרון בתקופה שבו המשתתף סומן נוכח.",
  sessions: "מפגשי סדנה שבהם המשתתף סומן נוכח או נעדר.",
  treatment: "מגמה לאורך הטיפול, מהיום שהמשתתף התחיל (תאריך תחילת השהות) ועד היום, בלי קשר לתקופה שנבחרה. משווים את החודשיים הראשונים לחודשיים האחרונים. שינוי של 10 נקודות ומעלה = שיפור או החמרה. ״דייקנות״ = איחורים ויציאות מוקדמות מתוך ימי הנוכחות (פחות = שיפור). הפסים: אחוז הנוכחות בכל חודש. ״מוקדם לקבוע״ = פחות משלושה חודשים עם סימונים.",
  treatmentKpi: "כמה משתתפים השתפרו (▲) וכמה החמירו (▼) בנוכחות, מתחילת הטיפול שלהם ועד היום.",
  treatmentDetail: "חודש אחר חודש מתחילת הטיפול: אחוז נוכחות, ואחוז הימים עם איחור או יציאה מוקדמת מתוך ימי הנוכחות. ההשוואה היא בין החודשיים הראשונים שיש בהם סימונים לחודשיים האחרונים.",
  print: "הדפסה מרוכזת: עמוד לכל תוכנית, בטבלה צפופה אחת עם הממצאים, בלי גרפים. מדפיס לפי הסינון הנוכחי.",
};
const FLAG_EXPLAIN: Record<FlagKind, string> = {
  streak: "3 ימי היעדרות ומעלה ברציפות. אדום = הרצף עדיין נמשך ביום האחרון שסומן, כדאי ליצור קשר.",
  low: "נוכחות מתחת ל-70% (מתוך לפחות 4 ימים מסומנים). מתחת ל-50% מסומן באדום.",
  drop: "אחוז הנוכחות בחצי השני של התקופה נמוך ב-20 נקודות ומעלה מהחצי הראשון.",
  unexcused: "שתי היעדרויות ומעלה שנרשמה להן הערה ״ללא אישור״.",
  late: "3 איחורים ומעלה בתקופה.",
  early: "3 יציאות מוקדמות ומעלה בתקופה.",
  weekday: "המשתתף נעדר ב-60% ומעלה מהפעמים באותו יום בשבוע (לפחות 3 פעמים), אף שבשאר הימים הוא מגיע.",
  unmarked: "3 ימי פעילות ומעלה בלי סימון. פער ברישום, לא ממצא טיפולי.",
  treatment: "השוואה בין החודשיים הראשונים של הטיפול לחודשיים האחרונים: נוכחות שירדה ב-10 נקודות ומעלה, או יותר איחורים ויציאות מוקדמות.",
};

/** A ⓘ bubble: hover on a computer, tap on a phone. Fixed position, so a scrolling table never clips it. */
function Tip({ text, children }: { text: string; children?: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(window.innerWidth - 272, r.left + r.width / 2 - 132)) });
  };
  useEffect(() => {
    if (!pos) return;
    const hide = () => setPos(null);
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, [pos]);
  return (
    <span ref={ref} className="inline-flex items-center gap-1 cursor-help" tabIndex={0} aria-label={text}
      onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)}
      onClick={e => { e.stopPropagation(); if (pos) setPos(null); else show(); }}>
      {children}
      <Info className="w-3.5 h-3.5 shrink-0 opacity-40 print:hidden" aria-hidden />
      {pos && (
        // Colours inline: the light theme rewrites bg-slate-900 / text-white classes (globals.css), which left white text on white.
        <span role="tooltip" style={{ top: pos.top, left: pos.left, background: "#1e293b", color: "#ffffff" }}
          className="fixed z-[100] w-64 rounded-xl text-xs font-normal leading-relaxed text-right whitespace-normal p-3 shadow-xl print:hidden">{text}</span>
      )}
    </span>
  );
}

// ── saved filters ─────────────────────────────────────────────────────────────────────────

const STORE = "attendanceReport.filters.v1";
interface Saved { preset: string; from: string; to: string; programId: string; groupId: string; workerId: string; status: "active" | "all"; search: string; sort: { key: SortKey; dir: 1 | -1 } }
function loadSaved(): Saved {
  const def: Saved = { preset: "month", from: "", to: "", programId: "", groupId: "", workerId: "", status: "active", search: "", sort: { key: "rate", dir: 1 } };
  if (typeof window === "undefined") return withRange(def);
  try { return withRange({ ...def, ...JSON.parse(localStorage.getItem(STORE) || "{}") }); } catch { return withRange(def); }
}
/** A preset is recomputed every visit ("this month" stays this month); a custom range is kept as it was. */
function withRange(s: Saved): Saved {
  const p = PRESETS.find(x => x.id === s.preset);
  if (p) { const [from, to] = p.range(); return { ...s, from, to }; }
  if (!s.from || !s.to) { const [from, to] = PRESETS[1].range(); return { ...s, preset: "month", from, to }; }
  return s;
}

// ── history since the start of treatment ─────────────────────────────────────────────────

/** Day marks (no notes) from `from` until today, for the treatment trend. At most two years back. */
async function loadHistory(from: string, to: string): Promise<Map<string, DayMark>> {
  const snap = await getDocs(query(collection(db, "attendance"), where("date", ">=", from), where("date", "<=", to)));
  const picked = new Map<string, Record<string, unknown>>();
  snap.forEach(d => {
    const x = d.data();
    if (typeof x.patientId !== "string" || typeof x.date !== "string") return;
    const k = `${x.patientId}_${x.date}`, cur = picked.get(k);
    if (!cur || String(x.updatedAt ?? "") > String(cur.updatedAt ?? "")) picked.set(k, x);
  });
  const out = new Map<string, DayMark>();
  for (const [k, x] of picked) if (x.status === "present" || x.status === "absent")
    out.set(k, { status: x.status, late: x.status === "present" && !!x.late, leftEarly: x.status === "present" && !!x.leftEarly });
  return out;
}

const DIR: Record<Direction, { label: string; arrow: string; cls: string }> = {
  better: { label: "שיפור", arrow: "▲", cls: "text-emerald-600" }, worse: { label: "החמרה", arrow: "▼", cls: "text-rose-600" },
  steady: { label: "יציב", arrow: "●", cls: "text-[var(--foreground)]/60" }, early: { label: "מוקדם לקבוע", arrow: "", cls: "text-[var(--foreground)]/35" },
};
const monthLabel = (m: string) => `${Number(m.slice(5))}.${m.slice(2, 4)}`;

/** Monthly attendance as small bars (empty months as a dot): the start of treatment on the right, like the month table. */
function Spark({ t }: { t: TreatmentTrend }) {
  const ms = t.months.slice(-18);
  return (
    <span className="inline-flex flex-row-reverse items-end gap-[1.5px] h-5" dir="ltr" aria-hidden>
      {ms.map(m => m.rate === null
        ? <span key={m.month} className="w-[4px] h-[2px] bg-[var(--foreground)]/15 rounded-sm" />
        : <span key={m.month} title={`${monthLabel(m.month)}: ${m.rate}%`} className="w-[4px] rounded-sm" style={{ height: `${Math.max(8, m.rate)}%`, background: m.rate < 50 ? "#ef4444" : m.rate < 70 ? "#f59e0b" : "#22c55e" }} />)}
    </span>
  );
}

function TrendCell({ t }: { t?: TreatmentTrend }) {
  if (!t) return <span className="text-[var(--foreground)]/30">…</span>;
  const a = DIR[t.attendance.dir], q = DIR[t.punctuality.dir];
  return (
    <div className="flex items-center gap-2">
      {t.months.length > 0 && <Spark t={t} />}
      <div className="leading-tight text-xs whitespace-nowrap">
        <div className={`font-bold ${a.cls}`}>{a.arrow} {a.label}{t.attendance.delta !== null && t.attendance.dir !== "steady" ? ` ${Math.abs(t.attendance.delta)}` : ""}</div>
        {t.punctuality.dir !== "early" && <div className={q.cls}>דייקנות: {q.label}</div>}
      </div>
    </div>
  );
}

// ── look ──────────────────────────────────────────────────────────────────────────────────

const CELL: Record<DayCell, { bg: string; label: string }> = {
  present: { bg: "#22c55e", label: "נוכח/ת" }, absent: { bg: "#ef4444", label: "נעדר/ת" },
  unmarked: { bg: "#fbbf24", label: "לא סומן" }, closed: { bg: "#cbd5e1", label: "סגור" }, off: { bg: "transparent", label: "" },
};
const FLAG_STYLE: Record<Flag["level"], string> = {
  high: "bg-rose-500/12 text-rose-700 border-rose-500/30", mid: "bg-amber-500/12 text-amber-800 border-amber-500/30", info: "bg-sky-500/10 text-sky-800 border-sky-500/25",
};
const rateColor = (r: number | null) => (r === null ? "text-[var(--foreground)]/40" : r < 50 ? "text-rose-600" : r < 70 ? "text-amber-600" : "text-emerald-600");
const card = "bg-[var(--surface)] border border-[var(--border)] rounded-2xl";
const chip = (on: boolean) => `h-8 px-3 rounded-full text-xs font-bold border transition ${on ? "bg-[var(--primary)] text-white border-[var(--primary)]" : "border-[var(--border)] text-[var(--foreground)]/70 hover:bg-[var(--foreground)]/5"}`;
const select = "h-9 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-semibold";


export default function AttendanceReportPage() {
  const router = useRouter();
  const [initial] = useState(loadSaved);
  const [preset, setPreset] = useState(initial.preset);
  const [[from, to], setRange] = useState<[string, string]>([initial.from, initial.to]);
  const [data, setData] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [programId, setProgramId] = useState(initial.programId);
  const [groupId, setGroupId] = useState(initial.groupId);
  const [workerId, setWorkerId] = useState(initial.workerId);
  const [status, setStatus] = useState<"active" | "all">(initial.status);
  const [search, setSearch] = useState(initial.search);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>(initial.sort);
  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify({ preset, from, to, programId, groupId, workerId, status, search, sort } satisfies Saved)); } catch { /* private mode */ }
  }, [preset, from, to, programId, groupId, workerId, status, search, sort]);
  const resetFilters = () => { setPreset("month"); setRange(PRESETS[1].range()); setProgramId(""); setGroupId(""); setWorkerId(""); setStatus("active"); setSearch(""); };
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!from || !to || to < from) return;
    setLoading(true); setError("");
    try { setData(await loadAll(from, to)); }
    catch (e) { console.error(e); setError("טעינת הנתונים נכשלה. ייתכן שאין הרשאה לנתוני הנוכחות."); }
    finally { setLoading(false); }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  // The treatment trend needs every mark since the earliest start among the participants (two years at most).
  const [history, setHistory] = useState<Map<string, DayMark> | null>(null);
  const histFrom = useMemo(() => {
    if (!data) return "";
    const now = new Date(), cap = iso(new Date(now.getFullYear() - 2, now.getMonth(), 1));
    const first = data.patients.map(p => p.startDate).filter((d): d is string => !!d).sort()[0];
    return first && first > cap ? first : cap;
  }, [data]);
  useEffect(() => {
    if (!histFrom) return;
    let live = true;
    loadHistory(histFrom, todayISO()).then(h => { if (live) setHistory(h); }).catch(() => { if (live) setHistory(new Map()); });
    return () => { live = false; };
  }, [histFrom]);

  const refs = data?.refs;
  const groupName = useCallback((id: string) => refs?.groups.find(g => g.id === id)?.name || "", [refs]);
  const progName = useCallback((id: string) => refs?.programs.find(p => p.id === id)?.name || "", [refs]);
  const staffName = useCallback((id?: string) => (id ? refs?.staff.find(s => s.id === id)?.name || "" : ""), [refs]);
  const workers = useMemo(() => [...new Set((data?.patients || []).map(p => p.workerId).filter(Boolean) as string[])]
    .map(id => ({ id, name: staffName(id) || "עובד/ת לא מזוהה" })).sort((a, b) => a.name.localeCompare(b.name, "he")), [data, staffName]);

  const report: Report | null = useMemo(() => {
    if (!data) return null;
    const q = search.trim();
    const patients = data.patients.filter(p => (status === "all" || p.active) && (!programId || p.programIds.includes(programId)) && (!groupId || p.groupIds.includes(groupId))
      && (!workerId || p.workerId === workerId) && (!q || p.name.includes(q)));
    const ids = new Set(patients.map(p => p.id));
    const built = buildReport({
      from, to, today: todayISO(), patients, programs: data.refs.programs, closures: data.closures, days: data.days,
      sessions: data.sessions.filter(s => ids.has(s.patientId)),
    });
    if (!history) return built;
    const order = { high: 0, mid: 1, info: 2 };
    return {
      ...built,
      rows: built.rows.map(r => {
        const treatment = treatmentTrend(r.patient.id, r.patient.startDate, history, todayISO());
        return { ...r, treatment, flags: [...r.flags, ...trendFlags(treatment)].sort((a, b) => order[a.level] - order[b.level]) };
      }),
    };
  }, [data, from, to, programId, groupId, workerId, status, search, history]);
  const trendCount = useMemo(() => (report && history ? {
    better: report.rows.filter(r => r.treatment?.attendance.dir === "better").length,
    worse: report.rows.filter(r => r.treatment?.attendance.dir === "worse").length,
  } : null), [report, history]);

  const rows = useMemo(() => {
    if (!report) return [];
    const val = (r: PatientRow): number | string => sort.key === "name" ? r.patient.name : sort.key === "rate" ? r.rate ?? 999 : sort.key === "absent" ? r.absent
      : sort.key === "streak" ? r.longestStreak : sort.key === "late" ? r.late + r.leftEarly : sort.key === "unmarked" ? r.unmarked
      : sort.key === "treatment" ? r.treatment?.attendance.delta ?? 999 : r.trend ?? 999;
    return [...report.rows].sort((a, b) => {
      const x = val(a), y = val(b);
      return (typeof x === "string" ? x.localeCompare(y as string, "he") : x - (y as number)) * sort.dir;
    });
  }, [report, sort]);
  const attention = useMemo(() => (report ? attentionList(report.rows) : []), [report]);

  const where = (p: ReportPatient) => [p.programIds.map(progName).filter(Boolean).join(", "), p.groupIds.map(groupName).filter(Boolean).join(", ")].filter(Boolean).join(" · ");
  const filterText = [status === "active" ? "פעילים" : "כל הסטטוסים", programId && progName(programId), groupId && groupName(groupId), workerId && `מטפל/ת: ${staffName(workerId)}`].filter(Boolean).join(" · ");

  const exportExcel = () => {
    if (!report || !data) return;
    const wb = XLSX.utils.book_new();
    const add = (name: string, aoa: (string | number | null)[][], widths: number[]) => {
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws["!cols"] = widths.map(w => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, ws, name);
    };
    const t = report.totals;
    add("סיכום", [
      ["דוח נוכחות משתתפים"], ["תקופה", `${fmtFull(from)} – ${fmtFull(to)}`], ["סינון", filterText], [],
      ["משתתפים", report.rows.length], ["אחוז נוכחות", t.rate === null ? "—" : `${t.rate}%`], ["ימי נוכחות", t.present], ["ימי היעדרות", t.absent],
      ["איחורים", t.late], ["יציאות מוקדמות", t.leftEarly], ["ימים צפויים ללא סימון", t.unmarked], ["דורשים תשומת לב", attention.length], [],
      ["סיבות היעדרות", "ימים"], ...REASONS.map(r => [r, report.byReason[r]]), [],
      ["יום בשבוע", "נוכחות", "היעדרות", "אחוז"], ...report.byWeekday.map(d => [DAY_NAME[d.day], d.present, d.absent, d.rate === null ? "" : `${d.rate}%`]),
    ], [24, 22, 12, 10]);
    add("דורש תשומת לב", [["שם", "תוכנית · קבוצה", "מטפל/ת", "אחוז נוכחות", "ממצאים"],
      ...attention.map(r => [r.patient.name, where(r.patient), staffName(r.patient.workerId), r.rate ?? "", r.flags.map(f => f.text).join(" | ")])], [20, 26, 16, 12, 70]);
    add("משתתפים", [["שם", "תוכנית · קבוצה", "מטפל/ת", "ימים צפויים", "נוכח", "נעדר", "לא סומן", "אחוז נוכחות", "מגמה", "רצף ארוך", "רצף נוכחי", "איחורים", "יציאות מוקדמות", "נוכחות אחרונה", ...REASONS, "מפגשי סדנה: נוכח", "מפגשי סדנה: נעדר", "תחילת טיפול", "נוכחות בתחילת הטיפול %", "נוכחות לאחרונה %", "מגמת נוכחות", "איחור/יציאה בתחילת הטיפול %", "איחור/יציאה לאחרונה %", "מגמת דייקנות"],
      ...rows.map(r => [r.patient.name, where(r.patient), staffName(r.patient.workerId), r.expected, r.present, r.absent, r.unmarked, r.rate ?? "", r.trend ?? "", r.longestStreak, r.currentStreak,
        r.late, r.leftEarly, r.lastPresent ? fmtFull(r.lastPresent) : "", ...REASONS.map(k => r.reasons[k]), r.sessionsPresent, r.sessionsAbsent,
        r.treatment?.since ? fmtFull(r.treatment.since) : "", r.treatment?.attendance.from ?? "", r.treatment?.attendance.to ?? "", r.treatment ? DIR[r.treatment.attendance.dir].label : "",
        r.treatment?.punctuality.from ?? "", r.treatment?.punctuality.to ?? "", r.treatment ? DIR[r.treatment.punctuality.dir].label : ""])], [20, 26, 16, ...Array(20).fill(11)]);
    const sym: Record<DayCell, string> = { present: "+", absent: "-", unmarked: "?", closed: "סגור", off: "" };
    add("יומן ימים", [["שם", ...report.dates.map(fmt)], ...rows.map(r => [r.patient.name, ...r.cells.map(c => c.cell === "present" ? `+${c.late ? "א" : ""}${c.leftEarly ? "י" : ""}` : c.cell === "absent" && c.note ? `- ${c.note}` : sym[c.cell])]),
      [], ["+ נוכח · א איחור · י יצא מוקדם · - נעדר (והסיבה) · ? יום פעילות ללא סימון"]], [20, ...report.dates.map(() => 6)]);
    if (rows.some(r => r.treatment?.months.length)) {
      const months = [...new Set(rows.flatMap(r => r.treatment?.months.map(m => m.month) || []))].sort();
      const at = (r: PatientRow, k: string, f: (m: NonNullable<PatientRow["treatment"]>["months"][number]) => string | number) => { const m = r.treatment?.months.find(x => x.month === k); return m && m.present + m.absent ? f(m) : ""; };
      add("מגמת טיפול", [
        ["נוכחות % לפי חודש, מתחילת הטיפול"], ["שם", "תחילת טיפול", "מגמת נוכחות", "מגמת דייקנות", ...months.map(monthLabel)],
        ...rows.map(r => [r.patient.name, r.treatment?.since ? fmtFull(r.treatment.since) : "", r.treatment ? DIR[r.treatment.attendance.dir].label : "", r.treatment ? DIR[r.treatment.punctuality.dir].label : "", ...months.map(k => at(r, k, m => m.rate ?? ""))]),
        [], ["איחורים + יציאות מוקדמות לפי חודש"], ["שם", "", "", "", ...months.map(monthLabel)],
        ...rows.map(r => [r.patient.name, "", "", "", ...months.map(k => at(r, k, m => m.late + m.leftEarly))]),
      ], [20, 12, 12, 12, ...months.map(() => 7)]);
    }
    if (report.byWorkshop.length) add("לפי סדנה", [["סדנה", "משתתפים", "נוכחויות", "היעדרויות", "אחוז"],
      ...report.byWorkshop.map(w => [data.workshopNames.get(w.workshopId) || "סדנה שנמחקה", w.participants, w.present, w.absent, w.rate ?? ""])], [28, 10, 10, 10, 8]);
    wb.Workbook = { Views: [{ RTL: true }] };
    XLSX.writeFile(wb, `דוח נוכחות ${from} עד ${to}.xlsx`);
  };

  const sortBy = (key: SortKey) => setSort(s => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === "name" || key === "rate" || key === "trend" ? 1 : -1 }));
  const th = (k: SortKey, label: string, tip: string) => (
    <th key={k} className="px-2 py-2 font-bold whitespace-nowrap"><span className="inline-flex items-center gap-1"><button onClick={() => sortBy(k)} className="hover:underline">{label}{sort.key === k ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</button><Tip text={tip} /></span></th>
  );

  return (
    <RoleGuard allowedRoles={["admin", "manager", "social_worker", "instructor"]} redirectTo="/">
      <div dir="rtl" className="min-h-screen bg-[var(--background)] text-[var(--foreground)] pb-24 print:pb-0">
        <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--background)]/90 backdrop-blur px-4 md:px-6 py-3 flex items-center gap-3 flex-wrap print:hidden">
          <button onClick={() => router.back()} aria-label="חזרה" className="w-9 h-9 rounded-xl border border-[var(--border)] flex items-center justify-center print:hidden"><ChevronRight className="w-5 h-5" /></button>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg md:text-xl font-bold">דוח נוכחות משתתפים</h1>
            <p className="text-xs text-[var(--foreground)]/55">{fmtFull(from)} – {fmtFull(to)} · {filterText}</p>
          </div>
          <button onClick={() => window.print()} disabled={!report} className="h-9 px-3 rounded-xl border border-[var(--border)] text-sm font-bold flex items-center gap-1.5 print:hidden"><Printer className="w-4 h-4" />הדפסה</button>
          <Tip text={EXPLAIN.print} />
          <button onClick={exportExcel} disabled={!report} className="h-9 px-3 rounded-xl bg-[var(--primary)] text-white text-sm font-bold flex items-center gap-1.5 print:hidden"><FileSpreadsheet className="w-4 h-4" />אקסל</button>
        </header>

        <main className="max-w-7xl mx-auto px-4 md:px-6 py-4 space-y-4 print:hidden">
          {/* Filters */}
          <section className={`${card} p-3 space-y-3 print:hidden`}>
            <div className="flex flex-wrap items-center gap-1.5">
              <Tip text={EXPLAIN.period}><span className="text-xs font-bold ml-1">תקופה</span></Tip>
              {PRESETS.map(p => <button key={p.id} onClick={() => { setPreset(p.id); setRange(p.range()); }} className={chip(preset === p.id)}>{p.label}</button>)}
              <span className="flex items-center gap-1 text-xs font-semibold mr-2">
                <input type="date" value={from} onChange={e => { setPreset(""); setRange([e.target.value, to]); }} className={select} />
                עד
                <input type="date" value={to} min={from} onChange={e => { setPreset(""); setRange([from, e.target.value]); }} className={select} />
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <select className={select} value={status} onChange={e => setStatus(e.target.value as "active" | "all")}>
                  <option value="active">פעילים</option>
                  <option value="all">כולם (גם שסיימו)</option>
                </select>
                <Tip text={EXPLAIN.status} />
              </span>
              <select className={select} value={programId} onChange={e => { setProgramId(e.target.value); setGroupId(""); }}>
                <option value="">כל התוכניות</option>
                {refs?.programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <select className={select} value={groupId} onChange={e => setGroupId(e.target.value)}>
                <option value="">כל הקבוצות</option>
                {refs?.groups.filter(g => !programId || g.programId === programId).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
              {workers.length > 0 && (
                <select className={select} value={workerId} onChange={e => setWorkerId(e.target.value)}>
                  <option value="">כל המטפלים</option>
                  {workers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              )}
              {workers.length > 0 && <Tip text={EXPLAIN.worker} />}
              <div className="relative">
                <Search className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--foreground)]/35" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder="חיפוש משתתף/ת" className={`${select} pr-8 w-48`} />
              </div>
              <span className="mr-auto inline-flex items-center gap-2 text-xs">
                <Tip text={EXPLAIN.saved}><span className="text-[var(--foreground)]/50">הסינון נשמר</span></Tip>
                <button onClick={resetFilters} className="font-bold underline text-[var(--foreground)]/65">איפוס</button>
              </span>
            </div>
          </section>

          {error && <p role="alert" className="rounded-xl bg-rose-500/10 text-rose-700 px-4 py-3 text-sm font-semibold">{error}</p>}
          {loading && <div className="py-16 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-[var(--primary)]" /></div>}

          {!loading && report && (
            <>
              {/* Summary */}
              <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                {[
                  { label: "אחוז נוכחות", tip: EXPLAIN.rate, value: report.totals.rate === null ? "—" : `${report.totals.rate}%`, cls: rateColor(report.totals.rate), sub: `${report.totals.present} מתוך ${report.totals.present + report.totals.absent} ימים מסומנים` },
                  { label: "משתתפים", tip: EXPLAIN.participants, value: report.rows.length, sub: `${report.dates.length} ימים בתקופה` },
                  { label: "ימי היעדרות", tip: EXPLAIN.absentDays, value: report.totals.absent, sub: `${report.byReason["ללא סיבה"]} בלי סיבה רשומה` },
                  { label: "איחורים / יציאות", tip: EXPLAIN.lateEarly, value: `${report.totals.late} / ${report.totals.leftEarly}` },
                  { label: "דורשים תשומת לב", tip: EXPLAIN.attention, value: attention.length, cls: attention.length ? "text-rose-600" : "", sub: "לפי הממצאים למטה" },
                  { label: "מגמת טיפול", tip: EXPLAIN.treatmentKpi, value: trendCount ? `${trendCount.better} ▲ · ${trendCount.worse} ▼` : "…", cls: "", sub: "שיפור · החמרה מתחילת הטיפול" },
                  { label: "ימים ללא סימון", tip: EXPLAIN.unmarked, value: report.totals.unmarked, cls: report.totals.unmarked ? "text-amber-600" : "", sub: "ימי פעילות שלא סומנו" },
                ].map(k => (
                  <div key={k.label} className={`${card} p-3`}>
                    <div className="text-xs font-semibold text-[var(--foreground)]/55"><Tip text={k.tip}>{k.label}</Tip></div>
                    <div className={`text-2xl font-extrabold mt-0.5 ${k.cls || ""}`}>{k.value}</div>
                    {k.sub && <div className="text-[11px] text-[var(--foreground)]/45 mt-0.5">{k.sub}</div>}
                  </div>
                ))}
              </section>

              {/* Attention */}
              <section className={`${card} p-4`}>
                <h2 className="font-bold flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-rose-500" /><Tip text={EXPLAIN.attention}>דורש תשומת לב טיפולית</Tip></h2>
                <p className="text-xs text-[var(--foreground)]/50 mt-0.5 mb-3">רצף היעדרויות, נוכחות מתחת ל-70%, ירידה בנוכחות, היעדרויות ללא אישור, איחורים חוזרים והיעדרות קבועה ביום מסוים.</p>
                {attention.length === 0 ? <p className="text-sm text-[var(--foreground)]/55">אין ממצאים בתקופה הזו.</p> : (
                  <ul className="divide-y divide-[var(--border)]">
                    {attention.map(r => (
                      <li key={r.patient.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <button onClick={() => { setOpen(r.patient.id); document.getElementById(`row-${r.patient.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }); }} className="font-bold hover:underline">{r.patient.name}</button>
                        <span className="text-xs text-[var(--foreground)]/50">{where(r.patient)}{r.patient.workerId ? ` · ${staffName(r.patient.workerId)}` : ""}</span>
                        <span className={`text-sm font-bold ${rateColor(r.rate)}`}>{r.rate === null ? "" : `${r.rate}%`}</span>
                        <span className="flex flex-wrap gap-1">{r.flags.filter(f => f.kind !== "unmarked").map((f, i) => <FlagChip key={i} f={f} />)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Patterns */}
              <section className="grid md:grid-cols-2 gap-4">
                <div className={`${card} p-4`}>
                  <h2 className="font-bold mb-3"><Tip text={EXPLAIN.weekday}>נוכחות לפי יום בשבוע</Tip></h2>
                  {report.byWeekday.length === 0 ? <p className="text-sm text-[var(--foreground)]/55">אין סימונים.</p> : report.byWeekday.map(d => (
                    <div key={d.day} className="flex items-center gap-2 text-sm mb-1.5">
                      <span className="w-14 font-semibold">{DAY_NAME[d.day]}</span>
                      <div className="flex-1 h-3 rounded-full bg-rose-500/20 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${d.rate ?? 0}%` }} /></div>
                      <span className={`w-10 text-left font-bold ${rateColor(d.rate)}`}>{d.rate ?? "—"}%</span>
                      <span className="w-20 text-xs text-[var(--foreground)]/50">{d.absent} היעדרויות</span>
                    </div>
                  ))}
                </div>
                <div className={`${card} p-4`}>
                  <h2 className="font-bold mb-3"><Tip text={EXPLAIN.reasons}>סיבות היעדרות</Tip></h2>
                  {report.totals.absent === 0 ? <p className="text-sm text-[var(--foreground)]/55">אין היעדרויות.</p> : REASONS.filter(r => report.byReason[r]).map(r => (
                    <div key={r} className="flex items-center gap-2 text-sm mb-1.5">
                      <span className="w-20 font-semibold">{r}</span>
                      <div className="flex-1 h-3 rounded-full bg-[var(--foreground)]/5 overflow-hidden"><div className={`h-full ${r === "ללא אישור" || r === "ללא סיבה" ? "bg-rose-400" : "bg-sky-400"}`} style={{ width: `${(report.byReason[r] / report.totals.absent) * 100}%` }} /></div>
                      <span className="w-16 text-left font-bold">{report.byReason[r]} ימים</span>
                    </div>
                  ))}
                  {report.byReason["ללא סיבה"] > 0 && <p className="text-[11px] text-[var(--foreground)]/50 mt-2">״ללא סיבה״ = היעדרות בלי הערה. כדאי להשלים סיבה במסך הנוכחות.</p>}
                </div>
              </section>

              {/* Participants */}
              <section className={`${card} overflow-hidden`}>
                <div className="px-4 pt-4 pb-2 flex items-center justify-between flex-wrap gap-2">
                  <h2 className="font-bold">כל המשתתפים</h2>
                  <span className="flex items-center gap-2 text-[11px] text-[var(--foreground)]/60">
                    {(["present", "absent", "unmarked", "closed"] as DayCell[]).map(c => <span key={c} className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: CELL[c].bg }} />{CELL[c].label}</span>)}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-[var(--foreground)]/[0.03] text-xs text-[var(--foreground)]/65 text-right">
                      <tr>{th("name", "שם", EXPLAIN.name)}{th("rate", "נוכחות", EXPLAIN.rate)}{th("absent", "נעדר", EXPLAIN.absent)}{th("streak", "רצף", EXPLAIN.streak)}{th("late", "איחור / יציאה", EXPLAIN.lateCol)}{th("trend", "מגמה", EXPLAIN.trend)}{th("treatment", "מגמת טיפול", EXPLAIN.treatment)}{th("unmarked", "לא סומן", EXPLAIN.unmarkedCol)}<th className="px-2 py-2 font-bold"><Tip text={EXPLAIN.days}>ימים</Tip></th></tr>
                    </thead>
                    <tbody>
                      {rows.map(r => {
                        const isOpen = open === r.patient.id;
                        return (
                          <Fragment key={r.patient.id}>
                            <tr id={`row-${r.patient.id}`} onClick={() => setOpen(isOpen ? null : r.patient.id)} className="border-t border-[var(--border)] cursor-pointer hover:bg-[var(--foreground)]/[0.03] align-middle">
                              <td className="px-2 py-2">
                                <div className="flex items-center gap-1 font-bold"><ChevronDown className={`w-3.5 h-3.5 shrink-0 transition print:hidden ${isOpen ? "" : "-rotate-90"}`} />{r.patient.name}
                                  {r.flags.some(f => f.level === "high") && <span className="w-2 h-2 rounded-full bg-rose-500" title="דורש תשומת לב" />}</div>
                                <div className="text-[11px] text-[var(--foreground)]/45 mr-4">{where(r.patient)}</div>
                              </td>
                              <td className={`px-2 py-2 font-extrabold ${rateColor(r.rate)}`}>{r.rate === null ? "—" : `${r.rate}%`}<span className="block text-[10px] font-normal text-[var(--foreground)]/45">{r.present}/{r.present + r.absent}</span></td>
                              <td className="px-2 py-2">{r.absent}</td>
                              <td className={`px-2 py-2 ${r.currentStreak >= 3 ? "text-rose-600 font-bold" : ""}`}>{r.longestStreak || "—"}{r.currentStreak >= 2 ? <span className="block text-[10px]">עכשיו {r.currentStreak}</span> : null}</td>
                              <td className="px-2 py-2">{r.late} / {r.leftEarly}</td>
                              <td className={`px-2 py-2 font-bold ${r.trend === null ? "text-[var(--foreground)]/30" : r.trend <= -20 ? "text-rose-600" : r.trend >= 10 ? "text-emerald-600" : ""}`}>{r.trend === null ? "—" : `${r.trend > 0 ? "▲" : r.trend < 0 ? "▼" : ""}${Math.abs(r.trend)}`}</td>
                              <td className="px-2 py-2"><TrendCell t={r.treatment} /></td>
                              <td className={`px-2 py-2 ${r.unmarked ? "text-amber-600 font-bold" : "text-[var(--foreground)]/30"}`}>{r.unmarked}</td>
                              <td className="px-2 py-2">
                                <div className="flex gap-[2px] flex-wrap max-w-[420px]">
                                  {r.cells.filter(c => c.cell !== "off").map(c => (
                                    <span key={c.date} title={`${fmt(c.date)} · ${CELL[c.cell].label}${c.late ? " · איחור" : ""}${c.leftEarly ? " · יצא מוקדם" : ""}${c.note ? ` · ${c.note}` : ""}`}
                                      className="w-2.5 h-3.5 rounded-[2px]" style={{ background: CELL[c.cell].bg, outline: c.late || c.leftEarly ? "1.5px solid #9a3412" : undefined }} />
                                  ))}
                                </div>
                              </td>
                            </tr>
                            {isOpen && (
                              <tr className="bg-[var(--foreground)]/[0.02]">
                                <td colSpan={9} className="px-4 py-3">
                                  <PatientDetail r={r} worker={staffName(r.patient.workerId)} />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                      {rows.length === 0 && <tr><td colSpan={9} className="px-4 py-8 text-center text-[var(--foreground)]/50">אין משתתפים לפי הסינון.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Workshops */}
              {report.byWorkshop.length > 0 && (
                <section className={`${card} p-4`}>
                  <h2 className="font-bold"><Tip text={EXPLAIN.workshops}>נוכחות בסדנאות</Tip></h2>
                  <p className="text-xs text-[var(--foreground)]/50 mt-0.5 mb-3">לפי סימוני הנוכחות במפגשים. הנמוכות ביותר למעלה.</p>
                  <div className="grid sm:grid-cols-2 gap-x-6">
                    {report.byWorkshop.map(w => (
                      <div key={w.workshopId} className="flex items-center gap-2 text-sm py-1 border-b border-[var(--border)]">
                        <span className="flex-1 font-semibold truncate">{data?.workshopNames.get(w.workshopId) || "סדנה שנמחקה"}</span>
                        <span className="text-xs text-[var(--foreground)]/50">{w.participants} משתתפים · {w.absent} היעדרויות</span>
                        <span className={`w-10 text-left font-bold ${rateColor(w.rate)}`}>{w.rate ?? "—"}%</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              <p className="text-[11px] text-[var(--foreground)]/45">אחוז הנוכחות מחושב מתוך הימים שסומנו בלבד. ימי פעילות שלא סומנו מוצגים בנפרד, ואינם מורידים או מעלים את האחוז. ימים סגורים ביומן אינם נספרים.</p>
            </>
          )}
        </main>
        {!loading && report && <PrintReport report={report} attention={attention} from={from} to={to} filterText={filterText}
          programOf={p => (programId && p.programIds.includes(programId) ? programId : p.programIds[0] || "")} progName={progName} groupName={groupName} />}
      </div>
    </RoleGuard>
  );
}

function TreatmentBlock({ t }: { t: TreatmentTrend }) {
  const marked = t.months.filter(m => m.present + m.absent > 0);
  const a = t.attendance, q = t.punctuality;
  return (
    <div className="md:col-span-3 border-t border-[var(--border)] pt-3">
      <div className="font-bold mb-1"><Tip text={EXPLAIN.treatmentDetail}>מגמה לאורך הטיפול{t.since ? ` (מ-${fmtFull(t.since)})` : ""}</Tip></div>
      {marked.length === 0 ? <p className="text-[var(--foreground)]/50">אין סימוני נוכחות מתחילת הטיפול.</p> : (
        <>
          <p className="mb-2">
            <b>נוכחות:</b> <span className={DIR[a.dir].cls}>{DIR[a.dir].label}</span>{a.from !== null ? ` · בהתחלה ${a.from}% ← לאחרונה ${a.to}%` : ""}
            {" · "}<b>איחורים ויציאות מוקדמות:</b> <span className={DIR[q.dir].cls}>{DIR[q.dir].label}</span>{q.from !== null ? ` · בהתחלה ${q.from}% מהימים ← לאחרונה ${q.to}%` : ""}
          </p>
          <div className="overflow-x-auto">
            <table className="text-xs border-collapse">
              <tbody>
                {[
                  { label: "חודש", cells: t.months.map(m => monthLabel(m.month)), bold: true },
                  { label: "נוכחות %", cells: t.months.map(m => (m.rate === null ? "" : `${m.rate}`)) },
                  { label: "ימים מסומנים", cells: t.months.map(m => (m.present + m.absent ? `${m.present + m.absent}` : "")) },
                  { label: "איחורים", cells: t.months.map(m => (m.late ? `${m.late}` : m.present ? "0" : "")) },
                  { label: "יציאות מוקדמות", cells: t.months.map(m => (m.leftEarly ? `${m.leftEarly}` : m.present ? "0" : "")) },
                ].map(row => (
                  <tr key={row.label}>
                    <th className="text-right pl-3 py-0.5 font-semibold whitespace-nowrap">{row.label}</th>
                    {row.cells.map((c, i) => <td key={i} className={`px-1.5 py-0.5 text-center border-r border-[var(--border)] ${row.bold ? "font-bold" : ""}`}>{c}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function PatientDetail({ r, worker }: { r: PatientRow; worker: string }) {
  const absences = r.cells.filter(c => c.cell === "absent");
  const marks = r.cells.filter(c => c.late || c.leftEarly);
  return (
    <div className="grid md:grid-cols-3 gap-4 text-sm">
      <div className="space-y-1">
        <div><Tip text={EXPLAIN.expected}><b>ימים צפויים:</b></Tip> {r.expected} · <b>נוכח:</b> {r.present} · <b>נעדר:</b> {r.absent} · <b>לא סומן:</b> {r.unmarked}</div>
        <div><Tip text={EXPLAIN.lastPresent}><b>נוכחות אחרונה:</b></Tip> {r.lastPresent ? fmtFull(r.lastPresent) : "אין בתקופה"}</div>
        {worker && <div><b>מטפל/ת:</b> {worker}</div>}
        {(r.sessionsPresent + r.sessionsAbsent > 0) && <div><Tip text={EXPLAIN.sessions}><b>מפגשי סדנה:</b></Tip> נכח/ה ב-{r.sessionsPresent}, נעדר/ה מ-{r.sessionsAbsent}</div>}
        {r.patient.endDate && <div><b>סיום שהות:</b> {fmtFull(r.patient.endDate)}</div>}
        {r.flags.length > 0 && <div className="flex flex-wrap gap-1 pt-1">{r.flags.map((f, i) => <FlagChip key={i} f={f} />)}</div>}
      </div>
      <div>
        <b>היעדרויות ({absences.length})</b>
        <ul className="mt-1 space-y-0.5 max-h-48 overflow-y-auto">
          {absences.map(c => <li key={c.date}>{DAY_NAME[new Date(`${c.date}T00:00:00Z`).getUTCDay()]} {fmt(c.date)} · <span className={c.note ? "" : "text-[var(--foreground)]/40"}>{c.note || "ללא סיבה"}</span></li>)}
          {!absences.length && <li className="text-[var(--foreground)]/45">אין</li>}
        </ul>
      </div>
      <div>
        <b>איחורים ויציאות מוקדמות ({marks.length})</b>
        <ul className="mt-1 space-y-0.5 max-h-48 overflow-y-auto">
          {marks.map(c => <li key={c.date}>{fmt(c.date)} · {[c.late && "איחור", c.leftEarly && "יצא/ה מוקדם"].filter(Boolean).join(", ")}{c.note ? ` · ${c.note}` : ""}</li>)}
          {!marks.length && <li className="text-[var(--foreground)]/45">אין</li>}
        </ul>
      </div>
      {r.treatment && <TreatmentBlock t={r.treatment} />}
    </div>
  );
}

function FlagChip({ f }: { f: Flag }) {
  return (
    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${FLAG_STYLE[f.level]}`}>
      <Tip text={FLAG_EXPLAIN[f.kind]}>{f.text}</Tip>
    </span>
  );
}

// ── print: one compact table per program, landscape, no charts ───────────────────────────

const REASON_SHORT: Record<string, string> = { "חולה": "חולה", "ועדה": "ועדה", "בדיקה": "בדיקה", "ללא אישור": "ל.אישור", "אחר": "אחר", "ללא סיבה": "ל.סיבה" };
/** "נוכ׳ 62%←85% ▲ · א/י ▼" — the treatment trend in one short cell. */
function printTrend(t?: TreatmentTrend) {
  if (!t || t.attendance.dir === "early") return t ? "מוקדם" : "";
  const a = t.attendance, q = t.punctuality;
  return `${a.from}%←${a.to}% ${DIR[a.dir].arrow}${q.dir === "better" || q.dir === "worse" ? ` · א/י ${DIR[q.dir].arrow}` : ""}`;
}
const DAY_SHORT = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];

function PrintReport({ report, attention, from, to, filterText, programOf, progName, groupName }: {
  report: Report; attention: PatientRow[]; from: string; to: string; filterText: string;
  programOf: (p: ReportPatient) => string; progName: (id: string) => string; groupName: (id: string) => string;
}) {
  const flagged = new Set(attention.map(r => r.patient.id));
  const byProgram = new Map<string, PatientRow[]>();
  for (const r of report.rows) {
    const id = programOf(r.patient);
    byProgram.set(id, [...(byProgram.get(id) || []), r]);
  }
  const programs = [...byProgram].sort((a, b) => (progName(a[0]) || "ת").localeCompare(progName(b[0]) || "ת", "he"));
  const sum = (rows: PatientRow[]) => {
    const t = rows.reduce((a, r) => ({ p: a.p + r.present, a: a.a + r.absent, u: a.u + r.unmarked, l: a.l + r.late, e: a.e + r.leftEarly }), { p: 0, a: 0, u: 0, l: 0, e: 0 });
    const wk = Array.from({ length: 7 }, (_, d) => rows.reduce((a, r) => [a[0] + r.byWeekday[d][0], a[1] + r.byWeekday[d][1]], [0, 0]));
    return { ...t, rate: t.p + t.a ? Math.round((t.p / (t.p + t.a)) * 100) : null, wk };
  };
  const cell = "border border-slate-300 px-1 py-[1px]";
  const all = sum(report.rows);
  return (
    <div dir="rtl" className="hidden print:block text-black text-[8.5pt] leading-tight" style={{ WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>
      <style>{`@media print { @page { size: A4 landscape; margin: 8mm; } }`}</style>
      <div className="flex justify-between items-baseline border-b-2 border-black pb-1 mb-1">
        <div><b className="text-[12pt]">דוח נוכחות משתתפים</b> · {fmtFull(from)} – {fmtFull(to)} · {filterText}</div>
        <div>הופק {fmtFull(todayISO())}</div>
      </div>
      <div className="mb-1">
        <b>סה״כ:</b> נוכחות {all.rate ?? "—"}% · {report.rows.length} משתתפים · {all.a} ימי היעדרות · {all.l} איחורים · {all.e} יציאות מוקדמות · {all.u} ימים לא סומנו · <b>{attention.length} דורשים תשומת לב (●)</b>
      </div>
      <div className="mb-2 text-[7.5pt] text-slate-600">
        % = נוכחות מתוך הימים שסומנו · צפוי = ימי פעילות בתקופה · רצף = הכי הרבה היעדרויות ברציפות (בסוגריים: הרצף הנוכחי) · מגמה = שינוי בנקודות בין חצי התקופה הראשון לשני · מגמת טיפול = נוכחות בחודשיים הראשונים של הטיפול ← בחודשיים האחרונים, ▲ שיפור ▼ החמרה ● יציב, א/י = איחורים ויציאות · ל.סיבה = היעדרות בלי הערה
      </div>
      {programs.map(([pid, rows]) => {
        const t = sum(rows);
        const sorted = [...rows].sort((a, b) => a.patient.name.localeCompare(b.patient.name, "he"));
        return (
          <section key={pid || "none"} className="mb-3" style={{ breakInside: rows.length <= 25 ? "avoid" : "auto" }}>
            <div className="bg-slate-200 px-1.5 py-0.5 flex flex-wrap gap-x-3" style={{ breakAfter: "avoid" }}>
              <b className="text-[10pt]">{progName(pid) || "ללא תוכנית"}</b>
              <span>נוכחות {t.rate ?? "—"}% · {rows.length} משתתפים · {t.a} היעדרויות · {t.l}/{t.e} איחור/יציאה · {t.u} לא סומנו</span>
              <span className="text-slate-600">לפי יום: {t.wk.map(([a, m], d) => (m ? `${DAY_SHORT[d]} ${Math.round(((m - a) / m) * 100)}%` : "")).filter(Boolean).join(" · ")}</span>
            </div>
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-slate-100 text-right">
                  {["שם", "קבוצה", "צפוי", "נוכח", "נעדר", "לא סומן", "%", "רצף", "איחור/יציאה", "מגמה", "מגמת טיפול", "סיבות היעדרות", "ממצאים"].map(h => <th key={h} className={`${cell} font-bold whitespace-nowrap`}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {sorted.map(r => (
                  <tr key={r.patient.id} style={{ breakInside: "avoid" }}>
                    <td className={`${cell} whitespace-nowrap ${flagged.has(r.patient.id) ? "font-bold" : ""}`}>{flagged.has(r.patient.id) ? "● " : ""}{r.patient.name}</td>
                    <td className={`${cell} whitespace-nowrap`}>{r.patient.groupIds.map(groupName).filter(Boolean).join(", ")}</td>
                    <td className={`${cell} text-center`}>{r.expected}</td>
                    <td className={`${cell} text-center`}>{r.present}</td>
                    <td className={`${cell} text-center`}>{r.absent}</td>
                    <td className={`${cell} text-center`}>{r.unmarked || ""}</td>
                    <td className={`${cell} text-center font-bold`}>{r.rate ?? "—"}</td>
                    <td className={`${cell} text-center`}>{r.longestStreak || ""}{r.currentStreak >= 2 ? ` (${r.currentStreak})` : ""}</td>
                    <td className={`${cell} text-center`}>{r.late || r.leftEarly ? `${r.late}/${r.leftEarly}` : ""}</td>
                    <td className={`${cell} text-center`} dir="ltr">{r.trend === null ? "" : `${r.trend > 0 ? "+" : ""}${r.trend}`}</td>
                    <td className={`${cell} whitespace-nowrap`}>{printTrend(r.treatment)}</td>
                    <td className={`${cell} whitespace-nowrap`}>{REASONS.filter(k => r.reasons[k]).map(k => `${REASON_SHORT[k]} ${r.reasons[k]}`).join(" · ")}</td>
                    <td className={cell}>{r.flags.filter(f => f.kind !== "unmarked").map(f => f.text).join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}
