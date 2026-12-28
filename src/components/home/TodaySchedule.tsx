"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { addDays } from "date-fns";
import { Calendar, ChevronLeft, Settings2 } from "lucide-react";
import { db } from "@/lib/firebase/config";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { useAuth } from "@/context/AuthContext";
import { shortDate, toISO } from "@/lib/workshops/dates";
import { participantsOf } from "@/lib/workshops/people";
import { DAY_FULL, Session, STAFF_ROLES, canMarkSessionAttendance } from "@/lib/workshops/types";
import { SessionAttendanceSheet } from "@/components/workshops/SessionAttendanceSheet";
import { useScheduleData } from "@/lib/workshops/useScheduleData";
import { instructorsLine } from "@/lib/workshops/duties";
import { dutyUnits, foodLines, weekOf } from "@/lib/workshops/foodDuty";
import { FoodDutyDialog } from "@/components/workshops/FoodDutyDialog";
import { dayOf } from "@/lib/workshops/dates";
import { useAbsenceMarks } from "@/lib/attendance/useAbsenceMarks";
import { opensAttendance } from "@/lib/workshops/attendanceEntry";
import { ScheduleBoard } from "@/components/workshops/ScheduleBoard";

interface Pref { programId: string; groupId: string; mine: boolean }
const EMPTY: Pref = { programId: "", groupId: "", mine: false };
const KEY = "home.schedulePref";

const readLocal = (): Pref => { try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return EMPTY; } };

/** Home-screen schedule: one day, for the program/group each person picks for themselves. */
export function TodaySchedule() {
  const { user, isManager, role, roles } = useAuth();
  const canMark = canMarkSessionAttendance(role, roles);
  const [attending, setAttending] = useState<Session | null>(null);
  const [foodFor, setFoodFor] = useState<string | null>(null); // the group whose food duty is being set
  const [offset, setOffset] = useState(0);
  const date = toISO(addDays(new Date(), offset));
  const dates = useMemo(() => [date], [date]);
  const { refs, workshops, closures, absences, patients, duties, foodDuties, sessions: built, loading, reload } = useScheduleData(dates);
  // Participants marked away (in the session or for the whole day), same as the full calendar.
  const { reload: reloadAbsent } = useAbsenceMarks(dates, !!user && canMark);
  const [pref, setPref] = useState<Pref>(EMPTY);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restores saved choices / loads external data once; nothing to derive during render
    setPref(readLocal());
    if (!user) return;
    getDoc(doc(db, "users", user.uid)).then(s => {
      const p = s.data()?.schedulePref;
      if (p) { setPref({ ...EMPTY, ...p }); try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ } }
    }).catch(() => {});
  }, [user]);

  const change = (p: Pref) => {
    setPref(p);
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignore */ }
    if (user) setDoc(doc(db, "users", user.uid), { schedulePref: p }, { merge: true }).catch(() => {});
  };

  const sessions = useMemo(() => {
    if (!refs) return [];
    let list = built.filter(s => s.kind !== "moved-away");
    if (pref.programId) list = list.filter(s => s.programId === pref.programId);
    if (pref.groupId) list = list.filter(s => s.groupIds.length === 0 || s.groupIds.includes(pref.groupId));
    if (pref.mine && user) list = list.filter(s => s.fixedBlock || s.staffIds.includes(user.uid));
    return list;
  }, [refs, built, pref, user]);

  if (loading || !refs) return <div className="h-40 animate-pulse bg-[var(--foreground)]/[0.04] rounded-lg" aria-hidden />;

  const program = refs.programs.find(p => p.id === pref.programId);
  const groups = refs.groups.filter(g => g.programId === pref.programId);
  const instructors = instructorsLine(program ? [program] : refs.programs, date, duties, refs.staff);
  const units = dutyUnits(program ? [program] : refs.programs, refs.groups, pref.groupId ? [pref.groupId] : []);
  const foodUnit = units.find(u => u.id === foodFor);
  const closure = closures.find(c => c.date === date && (c.programIds.length === 0 || !pref.programId || c.programIds.includes(pref.programId)));
  const wById = new Map(workshops.map(w => [w.id, w]));
  const away = new Set(absences.filter(a => a.date === date).map(a => a.userId));
  // Staff of the day on an approved absence: named in the day's footer.
  const awayNames = [...new Set(sessions.flatMap(s => s.staffIds).filter(id => away.has(id)))].map(id => (refs.staff.find(p => p.id === id)?.name || "").split(" ")[0]).filter(Boolean);
  const label = [program?.name || "כל התוכניות", groups.find(g => g.id === pref.groupId)?.name].filter(Boolean).join(" · ");
  const dayLabel = offset === 0 ? "היום" : offset === 1 ? "מחר" : `יום ${DAY_FULL[dayOf(date)]}`;
  const sel = "text-sm bg-transparent border border-[var(--border)] rounded-md px-2 py-1.5 outline-none focus:border-[var(--primary)]";

  return (
    <section aria-label="הלוז" className="border border-[var(--border)] rounded-lg overflow-hidden bg-[var(--card-bg,var(--surface))]">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--border)]">
        <Calendar className="w-4 h-4 text-[var(--foreground)]/50" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold leading-tight">לוז {dayLabel} <span className="font-normal text-[var(--foreground)]/50 tabular-nums">{shortDate(date)}</span></h2>
          <p className="text-xs text-[var(--foreground)]/55 truncate">{label}{pref.mine ? " · המפגשים שלי" : ""}</p>
        </div>
        <div className="flex border border-[var(--border)] rounded-md overflow-hidden text-xs" role="group" aria-label="יום">
          {[0, 1].map(o => <button key={o} onClick={() => setOffset(o)} aria-pressed={offset === o} className={`px-2.5 py-1 ${offset === o ? "bg-[var(--primary)] text-white font-bold" : "text-[var(--foreground)]/65"}`}>{o === 0 ? "היום" : "מחר"}</button>)}
        </div>
        <button onClick={() => setEditing(e => !e)} aria-label="בחירת מה להציג" aria-expanded={editing} className="p-1.5 rounded-md text-[var(--foreground)]/50 hover:bg-[var(--foreground)]/5"><Settings2 className="w-4 h-4" /></button>
      </div>

      {editing && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-[var(--border)] bg-[var(--foreground)]/[0.03]">
          <select className={sel} value={pref.programId} aria-label="תוכנית" onChange={e => change({ ...pref, programId: e.target.value, groupId: "" })}>
            <option value="">כל התוכניות</option>
            {refs.programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {groups.length > 1 && (
            <select className={sel} value={pref.groupId} aria-label="קבוצה" onChange={e => change({ ...pref, groupId: e.target.value })}>
              <option value="">כל הקבוצות</option>
              {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          )}
          <label className="flex items-center gap-1.5 text-sm cursor-pointer"><input type="checkbox" checked={pref.mine} onChange={e => change({ ...pref, mine: e.target.checked })} /> רק המפגשים שלי</label>
          <span className="text-xs text-[var(--foreground)]/45 mr-auto">הבחירה נשמרת לחשבון שלך</span>
        </div>
      )}

      <div className="p-3">
        {/* The same לוז board as the calendar; an activity with an attendance check opens it. */}
        <ScheduleBoard today={offset === 0 ? date : undefined} staff={refs.staff} locations={refs.locations} groupOrder={groups.map(g => g.id)}
          days={[{ date, sessions, closure: closure || null, notes: closure ? [] : [instructors || "", awayNames.length ? `בהיעדרות: ${awayNames.join(", ")}` : ""],
            food: foodLines(units, date, foodDuties, patients, closures, built, canMark && !!program) }]}
          onFood={canMark ? setFoodFor : undefined}
          onOpen={s => setAttending(s)}
          canOpen={s => opensAttendance(s, s.fixedBlock || !s.hasParticipants ? 0 : participantsOf(s, wById.get(s.workshopId), patients).length, canMark)} />
      </div>

      <div className="flex items-center justify-between px-4 py-2.5 border-t border-[var(--border)] text-xs font-bold">
        <Link href={`/schedule?${pref.programId ? `program=${pref.programId}&` : ""}${pref.groupId ? `group=${pref.groupId}&` : ""}view=day`} className="text-[var(--primary)] flex items-center gap-0.5 hover:underline">ליומן המלא <ChevronLeft className="w-3 h-3" /></Link>
        {isManager && <Link href={`/schedule/day?date=${date}${pref.programId ? `&program=${pref.programId}` : ""}${pref.groupId ? `&group=${pref.groupId}` : ""}`} className="text-[var(--foreground)]/60 hover:underline">שיתוף לוז היום</Link>}
      </div>
      {foodUnit && <FoodDutyDialog unit={foodUnit} weekStart={weekOf(date)} patients={patients} userId={user?.uid} onClose={() => setFoodFor(null)} onSaved={() => { setFoodFor(null); reload(); }} />}
      {attending && (
        <SessionAttendanceSheet
          key={attending.changeId}
          session={sessions.find(x => x.id === attending.id) ?? attending}
          workshop={wById.get(attending.workshopId)}
          patients={patients}
          daySessions={sessions.filter(x => x.hasParticipants && !x.fixedBlock && x.kind !== "cancelled" && !!x.changeId)}
          onClose={() => setAttending(null)}
          onChanged={reloadAbsent}
          canAssign={isManager && !!wById.get(attending.workshopId)}
          onAssigned={reload}
        />
      )}
    </section>
  );
}
