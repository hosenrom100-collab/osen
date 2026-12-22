"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, getDocs, query, where } from "firebase/firestore";
import * as XLSX from "xlsx";
import { AlertTriangle, ChevronDown, ChevronRight, FileSpreadsheet, Loader2, Printer, Search } from "lucide-react";
import { db } from "@/lib/firebase/config";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { loadRefs, Refs } from "@/lib/workshops/data";
import {
  addDaysISO, attentionList, buildReport, DAY_NAME, DayCell, DayMark, Flag, PatientRow, REASONS, Report, ReportPatient,
} from "@/lib/attendance/report";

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

interface Loaded {
  refs: Refs;
  patients: ReportPatient[];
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

  const patients: ReportPatient[] = [];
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
      startDate: x.startDate || undefined, endDate: x.endDate || undefined, workerId: x.assignedWorkerId || undefined,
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

type SortKey = "name" | "rate" | "absent" | "streak" | "late" | "unmarked" | "trend";

export default function AttendanceReportPage() {
  const router = useRouter();
  const [preset, setPreset] = useState("month");
  const [[from, to], setRange] = useState<[string, string]>(PRESETS[1].range());
  const [data, setData] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [programId, setProgramId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [workerId, setWorkerId] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "rate", dir: 1 });
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!from || !to || to < from) return;
    setLoading(true); setError("");
    try { setData(await loadAll(from, to)); }
    catch (e) { console.error(e); setError("טעינת הנתונים נכשלה. ייתכן שאין הרשאה לנתוני הנוכחות."); }
    finally { setLoading(false); }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const refs = data?.refs;
  const groupName = useCallback((id: string) => refs?.groups.find(g => g.id === id)?.name || "", [refs]);
  const progName = useCallback((id: string) => refs?.programs.find(p => p.id === id)?.name || "", [refs]);
  const staffName = useCallback((id?: string) => (id ? refs?.staff.find(s => s.id === id)?.name || "" : ""), [refs]);
  const workers = useMemo(() => [...new Set((data?.patients || []).map(p => p.workerId).filter(Boolean) as string[])]
    .map(id => ({ id, name: staffName(id) || "עובד/ת לא מזוהה" })).sort((a, b) => a.name.localeCompare(b.name, "he")), [data, staffName]);

  const report: Report | null = useMemo(() => {
    if (!data) return null;
    const q = search.trim();
    const patients = data.patients.filter(p => (!programId || p.programIds.includes(programId)) && (!groupId || p.groupIds.includes(groupId))
      && (!workerId || p.workerId === workerId) && (!q || p.name.includes(q)));
    const ids = new Set(patients.map(p => p.id));
    return buildReport({
      from, to, today: todayISO(), patients, programs: data.refs.programs, closures: data.closures, days: data.days,
      sessions: data.sessions.filter(s => ids.has(s.patientId)),
    });
  }, [data, from, to, programId, groupId, workerId, search]);

  const rows = useMemo(() => {
    if (!report) return [];
    const val = (r: PatientRow): number | string => sort.key === "name" ? r.patient.name : sort.key === "rate" ? r.rate ?? 999 : sort.key === "absent" ? r.absent
      : sort.key === "streak" ? r.longestStreak : sort.key === "late" ? r.late + r.leftEarly : sort.key === "unmarked" ? r.unmarked : r.trend ?? 999;
    return [...report.rows].sort((a, b) => {
      const x = val(a), y = val(b);
      return (typeof x === "string" ? x.localeCompare(y as string, "he") : x - (y as number)) * sort.dir;
    });
  }, [report, sort]);
  const attention = useMemo(() => (report ? attentionList(report.rows) : []), [report]);

  const where = (p: ReportPatient) => [p.programIds.map(progName).filter(Boolean).join(", "), p.groupIds.map(groupName).filter(Boolean).join(", ")].filter(Boolean).join(" · ");
  const filterText = [programId && progName(programId), groupId && groupName(groupId), workerId && `מטפל/ת: ${staffName(workerId)}`].filter(Boolean).join(" · ") || "כל המשתתפים";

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
    add("משתתפים", [["שם", "תוכנית · קבוצה", "מטפל/ת", "ימים צפויים", "נוכח", "נעדר", "לא סומן", "אחוז נוכחות", "מגמה", "רצף ארוך", "רצף נוכחי", "איחורים", "יציאות מוקדמות", "נוכחות אחרונה", ...REASONS, "מפגשי סדנה: נוכח", "מפגשי סדנה: נעדר"],
      ...rows.map(r => [r.patient.name, where(r.patient), staffName(r.patient.workerId), r.expected, r.present, r.absent, r.unmarked, r.rate ?? "", r.trend ?? "", r.longestStreak, r.currentStreak,
        r.late, r.leftEarly, r.lastPresent ? fmtFull(r.lastPresent) : "", ...REASONS.map(k => r.reasons[k]), r.sessionsPresent, r.sessionsAbsent])], [20, 26, 16, ...Array(20).fill(11)]);
    const sym: Record<DayCell, string> = { present: "+", absent: "-", unmarked: "?", closed: "סגור", off: "" };
    add("יומן ימים", [["שם", ...report.dates.map(fmt)], ...rows.map(r => [r.patient.name, ...r.cells.map(c => c.cell === "present" ? `+${c.late ? "א" : ""}${c.leftEarly ? "י" : ""}` : c.cell === "absent" && c.note ? `- ${c.note}` : sym[c.cell])]),
      [], ["+ נוכח · א איחור · י יצא מוקדם · - נעדר (והסיבה) · ? יום פעילות ללא סימון"]], [20, ...report.dates.map(() => 6)]);
    if (report.byWorkshop.length) add("לפי סדנה", [["סדנה", "משתתפים", "נוכחויות", "היעדרויות", "אחוז"],
      ...report.byWorkshop.map(w => [data.workshopNames.get(w.workshopId) || "סדנה שנמחקה", w.participants, w.present, w.absent, w.rate ?? ""])], [28, 10, 10, 10, 8]);
    wb.Workbook = { Views: [{ RTL: true }] };
    XLSX.writeFile(wb, `דוח נוכחות ${from} עד ${to}.xlsx`);
  };

  const sortBy = (key: SortKey) => setSort(s => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === "name" || key === "rate" || key === "trend" ? 1 : -1 }));
  const th = (k: SortKey, label: string) => (
    <th key={k} className="px-2 py-2 font-bold whitespace-nowrap"><button onClick={() => sortBy(k)} className="hover:underline">{label}{sort.key === k ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</button></th>
  );

  return (
    <RoleGuard allowedRoles={["admin", "manager", "social_worker", "instructor"]} redirectTo="/">
      <div dir="rtl" className="min-h-screen bg-[var(--background)] text-[var(--foreground)] pb-24 print:pb-0">
        <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--background)]/90 backdrop-blur px-4 md:px-6 py-3 flex items-center gap-3 flex-wrap print:static">
          <button onClick={() => router.back()} aria-label="חזרה" className="w-9 h-9 rounded-xl border border-[var(--border)] flex items-center justify-center print:hidden"><ChevronRight className="w-5 h-5" /></button>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg md:text-xl font-bold">דוח נוכחות משתתפים</h1>
            <p className="text-xs text-[var(--foreground)]/55">{fmtFull(from)} – {fmtFull(to)} · {filterText}</p>
          </div>
          <button onClick={() => window.print()} disabled={!report} className="h-9 px-3 rounded-xl border border-[var(--border)] text-sm font-bold flex items-center gap-1.5 print:hidden"><Printer className="w-4 h-4" />הדפסה</button>
          <button onClick={exportExcel} disabled={!report} className="h-9 px-3 rounded-xl bg-[var(--primary)] text-white text-sm font-bold flex items-center gap-1.5 print:hidden"><FileSpreadsheet className="w-4 h-4" />אקסל</button>
        </header>

        <main className="max-w-7xl mx-auto px-4 md:px-6 py-4 space-y-4">
          {/* Filters */}
          <section className={`${card} p-3 space-y-3 print:hidden`}>
            <div className="flex flex-wrap items-center gap-1.5">
              {PRESETS.map(p => <button key={p.id} onClick={() => { setPreset(p.id); setRange(p.range()); }} className={chip(preset === p.id)}>{p.label}</button>)}
              <span className="flex items-center gap-1 text-xs font-semibold mr-2">
                <input type="date" value={from} onChange={e => { setPreset(""); setRange([e.target.value, to]); }} className={select} />
                עד
                <input type="date" value={to} min={from} onChange={e => { setPreset(""); setRange([from, e.target.value]); }} className={select} />
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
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
              <div className="relative">
                <Search className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--foreground)]/35" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder="חיפוש משתתף/ת" className={`${select} pr-8 w-48`} />
              </div>
            </div>
          </section>

          {error && <p role="alert" className="rounded-xl bg-rose-500/10 text-rose-700 px-4 py-3 text-sm font-semibold">{error}</p>}
          {loading && <div className="py-16 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-[var(--primary)]" /></div>}

          {!loading && report && (
            <>
              {/* Summary */}
              <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {[
                  { label: "אחוז נוכחות", value: report.totals.rate === null ? "—" : `${report.totals.rate}%`, cls: rateColor(report.totals.rate), sub: `${report.totals.present} מתוך ${report.totals.present + report.totals.absent} ימים מסומנים` },
                  { label: "משתתפים", value: report.rows.length, sub: `${report.dates.length} ימים בתקופה` },
                  { label: "ימי היעדרות", value: report.totals.absent, sub: `${report.byReason["ללא סיבה"]} בלי סיבה רשומה` },
                  { label: "איחורים / יציאות", value: `${report.totals.late} / ${report.totals.leftEarly}` },
                  { label: "דורשים תשומת לב", value: attention.length, cls: attention.length ? "text-rose-600" : "", sub: "לפי הממצאים למטה" },
                  { label: "ימים ללא סימון", value: report.totals.unmarked, cls: report.totals.unmarked ? "text-amber-600" : "", sub: "ימי פעילות שלא סומנו" },
                ].map(k => (
                  <div key={k.label} className={`${card} p-3`}>
                    <div className="text-xs font-semibold text-[var(--foreground)]/55">{k.label}</div>
                    <div className={`text-2xl font-extrabold mt-0.5 ${k.cls || ""}`}>{k.value}</div>
                    {k.sub && <div className="text-[11px] text-[var(--foreground)]/45 mt-0.5">{k.sub}</div>}
                  </div>
                ))}
              </section>

              {/* Attention */}
              <section className={`${card} p-4`}>
                <h2 className="font-bold flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-rose-500" />דורש תשומת לב טיפולית</h2>
                <p className="text-xs text-[var(--foreground)]/50 mt-0.5 mb-3">רצף היעדרויות, נוכחות מתחת ל-70%, ירידה בנוכחות, היעדרויות ללא אישור, איחורים חוזרים והיעדרות קבועה ביום מסוים.</p>
                {attention.length === 0 ? <p className="text-sm text-[var(--foreground)]/55">אין ממצאים בתקופה הזו.</p> : (
                  <ul className="divide-y divide-[var(--border)]">
                    {attention.map(r => (
                      <li key={r.patient.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <button onClick={() => { setOpen(r.patient.id); document.getElementById(`row-${r.patient.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }); }} className="font-bold hover:underline">{r.patient.name}</button>
                        <span className="text-xs text-[var(--foreground)]/50">{where(r.patient)}{r.patient.workerId ? ` · ${staffName(r.patient.workerId)}` : ""}</span>
                        <span className={`text-sm font-bold ${rateColor(r.rate)}`}>{r.rate === null ? "" : `${r.rate}%`}</span>
                        <span className="flex flex-wrap gap-1">{r.flags.filter(f => f.kind !== "unmarked").map((f, i) => <span key={i} className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${FLAG_STYLE[f.level]}`}>{f.text}</span>)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Patterns */}
              <section className="grid md:grid-cols-2 gap-4">
                <div className={`${card} p-4`}>
                  <h2 className="font-bold mb-3">נוכחות לפי יום בשבוע</h2>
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
                  <h2 className="font-bold mb-3">סיבות היעדרות</h2>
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
                      <tr>{th("name", "שם")}{th("rate", "נוכחות")}{th("absent", "נעדר")}{th("streak", "רצף")}{th("late", "איחור / יציאה")}{th("trend", "מגמה")}{th("unmarked", "לא סומן")}<th className="px-2 py-2 font-bold">ימים</th></tr>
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
                                <td colSpan={8} className="px-4 py-3">
                                  <PatientDetail r={r} worker={staffName(r.patient.workerId)} />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                      {rows.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-[var(--foreground)]/50">אין משתתפים לפי הסינון.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Workshops */}
              {report.byWorkshop.length > 0 && (
                <section className={`${card} p-4`}>
                  <h2 className="font-bold">נוכחות בסדנאות</h2>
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
      </div>
    </RoleGuard>
  );
}

function PatientDetail({ r, worker }: { r: PatientRow; worker: string }) {
  const absences = r.cells.filter(c => c.cell === "absent");
  const marks = r.cells.filter(c => c.late || c.leftEarly);
  return (
    <div className="grid md:grid-cols-3 gap-4 text-sm">
      <div className="space-y-1">
        <div><b>ימים צפויים:</b> {r.expected} · <b>נוכח:</b> {r.present} · <b>נעדר:</b> {r.absent} · <b>לא סומן:</b> {r.unmarked}</div>
        <div><b>נוכחות אחרונה:</b> {r.lastPresent ? fmtFull(r.lastPresent) : "אין בתקופה"}</div>
        {worker && <div><b>מטפל/ת:</b> {worker}</div>}
        {(r.sessionsPresent + r.sessionsAbsent > 0) && <div><b>מפגשי סדנה:</b> נכח/ה ב-{r.sessionsPresent}, נעדר/ה מ-{r.sessionsAbsent}</div>}
        {r.patient.endDate && <div><b>סיום שהות:</b> {fmtFull(r.patient.endDate)}</div>}
        {r.flags.length > 0 && <div className="flex flex-wrap gap-1 pt-1">{r.flags.map((f, i) => <span key={i} className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${FLAG_STYLE[f.level]}`}>{f.text}</span>)}</div>}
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
    </div>
  );
}
