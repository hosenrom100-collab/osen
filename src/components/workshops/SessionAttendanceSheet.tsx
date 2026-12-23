"use client";

import { useEffect, useMemo, useState } from "react";
import { BottomSheet } from "@/app/shopping/components/BottomSheet";
import { AttendanceItem } from "@/components/admin/attendance/AttendanceItem";
import { AttendanceDetailSheet } from "@/components/admin/attendance/AttendanceDetailSheet";
import { useAuth } from "@/context/AuthContext";
import {
  AttendanceEntry, countEntries, dayFillAction, entryFromDoc, Hint, suggestMark, timeInIsrael, todayInIsrael,
} from "@/lib/attendance/model";
import {
  loadDayAttendance, loadSessionDay, saveDayEntry, saveSessionEntry, SessionRecord, StoredDay,
} from "@/lib/attendance/data";
import type { PatientLite } from "@/lib/workshops/data";
import { assignToWorkshop, unassignFromWorkshop } from "@/lib/workshops/transfer";
import type { Session, Workshop } from "@/lib/workshops/types";
import { assignedOn, participantsOf } from "@/lib/workshops/people";

interface Props {
  session: Session;
  /** The session's workshop (its own list and permanent assignments). */
  workshop?: Workshop;
  /** Every active participant: the session's list is worked out from them, and added ones are picked from them. */
  patients: PatientLite[];
  /** Every session of the same day that has participants (for the late / early-leave suggestions). */
  daySessions: Session[];
  onClose: () => void;
  /** Called after a mark was saved, so the calendar can refresh its counts. */
  onChanged?: () => void;
  /** May add someone to the workshop for good (managers: the workshop document is theirs to change). */
  canAssign?: boolean;
  /** Called after someone joined or left the workshop for good, so the calendar reloads its lists. */
  onAssigned?: () => void;
}

const UNSET: AttendanceEntry = entryFromDoc(undefined);

/**
 * Attendance of one workshop session, same rows as the day screen. A present mark fills the
 * participant's day when it is still empty; someone already marked absent for the day shows as
 * absent here; "everyone came" marks whoever is left in one tap.
 */
export function SessionAttendanceSheet({ session, workshop, patients, daySessions, onClose, onChanged, canAssign = false, onAssigned }: Props) {
  // Worked out here, so the calendar and the home screen open exactly the same sheet.
  const participants = useMemo(() => participantsOf(session, workshop, patients), [session, workshop, patients]);
  const assigned = useMemo(() => Object.fromEntries(Object.entries(workshop?.addedParticipants || {})
    .filter(([pid]) => assignedOn(workshop, pid, session.date))), [workshop, session.date]);
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const sid = session.changeId ?? "";
  const [recs, setRecs] = useState<SessionRecord[]>([]);
  const [dayMap, setDayMap] = useState<Map<string, StoredDay>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detailFor, setDetailFor] = useState<string | null>(null);
  const [hints, setHints] = useState<Record<string, Hint>>({});
  // Adding participants: "once" = this session only (marked present), "always" = the workshop from this session on.
  const [picking, setPicking] = useState(false);
  const [mode, setMode] = useState<"once" | "always">("once");
  const [q, setQ] = useState("");
  const [added, setAdded] = useState<Record<string, "once" | "always">>({});

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [r, d] = await Promise.all([loadSessionDay(session.date), loadDayAttendance(session.date)]);
        if (live) { setRecs(r); setDayMap(d); }
      } catch (e) {
        console.error(e);
        if (live) setError("לא ניתן לטעון את הנוכחות.");
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [session.date]);

  const rows = useMemo(() => {
    const m = new Map<string, SessionRecord>();
    recs.filter(r => r.sessionId === sid).forEach(r => m.set(r.patientId, r));
    return m;
  }, [recs, sid]);

  // What a row shows: its own mark, else "absent" when the whole day was marked absent.
  const shown = (pid: string): AttendanceEntry =>
    rows.get(pid) ?? (dayMap.get(pid)?.status === "absent" ? { status: "absent" } : UNSET);

  // The session's participants, plus program participants added here: those marked in this session are kept on reopening.
  const people = useMemo(() => {
    const have = new Set(participants.map(p => p.id));
    const extra = patients.filter(p => !have.has(p.id) && (!!added[p.id] || recs.some(r => r.sessionId === sid && r.patientId === p.id)));
    return [...participants, ...extra].sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "he"));
  }, [participants, patients, added, recs, sid]);
  const isGuest = (pid: string) => !participants.some(p => p.id === pid) && added[pid] !== "always";
  // Who can be added: the program's participants; while searching, also matching participants of other programs.
  const candidates = useMemo(() => {
    const have = new Set(people.map(p => p.id)), t = q.trim();
    const byName = (a: PatientLite, b: PatientLite) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, "he");
    const match = (p: PatientLite) => !have.has(p.id) && (!t || `${p.firstName} ${p.lastName}`.includes(t));
    const mine = patients.filter(p => p.programIds.includes(session.programId) && match(p)).sort(byName);
    const others = t ? patients.filter(p => !p.programIds.includes(session.programId) && match(p)).sort(byName) : [];
    return { mine, others };
  }, [patients, people, q, session.programId]);
  const counts = countEntries(people.map(p => shown(p.id)));

  const meta = { changeId: sid, workshopId: session.workshopId, slotId: session.slotId, programId: session.programId, date: session.date };
  const slotOf = (s: Session) => ({ id: s.changeId ?? s.id, start: s.start, end: s.end });

  // The day follows the session: fill an empty day, or take back what this session filled.
  const syncDay = async (pid: string, status: AttendanceEntry["status"], current: SessionRecord[]) => {
    const day = dayMap.get(pid);
    const elsewhere = current.find(r => r.patientId === pid && r.sessionId !== sid && r.status === "present");
    const action = dayFillAction(day, sid, status, elsewhere?.sessionId ?? null);
    if (!action) return;
    const entry: AttendanceEntry =
      action.type === "fill" ? { status: "present", source: "session", derivedFrom: sid, note: day?.note }
      : action.type === "clear" ? { status: "unset", note: day?.note }
      : { ...(day as AttendanceEntry), derivedFrom: action.sessionId };
    await saveDayEntry({ patientId: pid, date: session.date, entry, uid, contextId: "session", legacyIds: day?.docIds });
    setDayMap(prev => new Map(prev).set(pid, { ...entry, docIds: [] }));
  };

  const commit = async (p: PatientLite, entry: AttendanceEntry, withHint = false) => {
    const before = recs;
    const record: SessionRecord = { ...entry, patientId: p.id, sessionId: sid };
    const next = [...recs.filter(r => !(r.patientId === p.id && r.sessionId === sid)), ...(entry.status === "unset" ? [] : [record])];
    setRecs(next);
    setError("");
    try {
      await saveSessionEntry({ session: meta, patientId: p.id, entry, uid });
      await syncDay(p.id, entry.status, next);
      if (withHint) {
        const hint = suggestMark({
          newStatus: entry.status,
          session: { ...slotOf(session), date: session.date },
          daySessions: daySessions.map(slotOf),
          others: next.filter(r => r.patientId === p.id && r.sessionId !== sid).map(r => ({ sessionId: r.sessionId, status: r.status })),
          nowTime: timeInIsrael(),
          today: todayInIsrael(),
        });
        setHints(h => { const c = { ...h }; if (hint) c[p.id] = hint; else delete c[p.id]; return c; });
      }
      onChanged?.();
    } catch (e) {
      console.error(e);
      setRecs(before);
      setError("השמירה נכשלה. נסה שוב.");
    }
  };

  const addPerson = async (p: PatientLite) => {
    setAdded(a => ({ ...a, [p.id]: mode }));
    setQ("");
    if (mode === "once") { await commit(p, { status: "present" }, true); return; }
    try {
      await assignToWorkshop(session.workshopId, p.id, session.date, uid);
      onAssigned?.();
    } catch (e) {
      console.error(e);
      setAdded(a => { const c = { ...a }; delete c[p.id]; return c; });
      setError("השיבוץ הקבוע נכשל. נסה שוב.");
    }
  };

  // Ends a permanent assignment from this session on (earlier sessions keep the participant).
  const [unassigned, setUnassigned] = useState<string[]>([]);
  const fromOf = (pid: string) => assigned[pid] || (added[pid] === "always" ? session.date : "");
  const unassign = async (p: PatientLite) => {
    try {
      await unassignFromWorkshop(session.workshopId, p.id, fromOf(p.id), session.date, uid);
      setUnassigned(u => [...u, p.id]);
      setAdded(a => { const c = { ...a }; delete c[p.id]; return c; });
      onAssigned?.();
    } catch (e) {
      console.error(e);
      setError("ביטול השיבוץ נכשל. נסה שוב.");
    }
  };
  const permanent = (pid: string) => !unassigned.includes(pid) && (added[pid] === "always" || !!assigned[pid]);

  const toggle = (p: PatientLite, status: "present" | "absent") => {
    const cur = rows.get(p.id) ?? UNSET;
    const next = cur.status === status ? "unset" : status;
    commit(p, { ...cur, status: next, late: null, leftEarly: null }, next !== "unset");
  };

  const applyHint = async (p: PatientLite, hint: Hint) => {
    const cur = rows.get(p.id) ?? UNSET;
    const mark = { at: hint.at };
    await commit(p, hint.kind === "late" ? { ...cur, late: mark } : { ...cur, leftEarly: mark });
    // The same mark goes on the day when the participant is present for it.
    const day = dayMap.get(p.id);
    if (day?.status === "present") {
      const entry = { ...day, [hint.kind]: mark };
      try {
        await saveDayEntry({ patientId: p.id, date: session.date, entry, uid, contextId: "session", legacyIds: day.docIds });
        setDayMap(prev => new Map(prev).set(p.id, { ...entry, docIds: [] }));
      } catch (e) { console.error(e); }
    }
    setHints(h => { const c = { ...h }; delete c[p.id]; return c; });
  };

  const markEveryone = async () => {
    const rest = people.filter(p => shown(p.id).status === "unset");
    for (const p of rest) await commit(p, { status: "present" });
  };

  const unmarked = people.filter(p => shown(p.id).status === "unset").length;
  const detailPerson = detailFor ? people.find(p => p.id === detailFor) : undefined;

  return (
    <>
      <BottomSheet
        isOpen
        onClose={onClose}
        size="lg"
        zIndex={150}
        title={<span>{session.workshopName}<span className="text-xs font-semibold text-[var(--muted)] me-2"> · {session.start}–{session.end}</span></span>}
        footer={
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={onClose} className="h-12 px-4 rounded-xl text-sm font-semibold bg-[var(--fill)] text-[var(--foreground)] cursor-pointer border-none">סגור</button>
            <button
              type="button"
              disabled={unmarked === 0}
              onClick={markEveryone}
              className="h-12 px-5 rounded-xl text-sm font-bold btn-primary !text-white cursor-pointer border-none disabled:opacity-40"
            >
              {unmarked > 0 ? `כולם הגיעו (${unmarked})` : "כולם סומנו"}
            </button>
          </div>
        }
      >
        {loading ? (
          <p className="py-10 text-center text-sm text-[var(--muted)]">טוען…</p>
        ) : (
          <>
            {patients.length > 0 && (
              <div className="mb-3">
                {!picking ? (
                  <button type="button" onClick={() => setPicking(true)} className="h-10 px-3 rounded-xl text-sm font-bold border border-[var(--border)] bg-[var(--fill)] text-[var(--foreground)] cursor-pointer">+ הוספת משתתף מהתוכנית</button>
                ) : (
                  <div className="rounded-xl border border-[var(--border)] p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="flex rounded-lg overflow-hidden border border-[var(--border)] text-xs font-bold" role="radiogroup" aria-label="סוג השיבוץ">
                        <button type="button" role="radio" aria-checked={mode === "once"} onClick={() => setMode("once")}
                          className={`h-9 px-3 cursor-pointer border-none ${mode === "once" ? "bg-[var(--foreground)] text-[var(--background)]" : "bg-transparent text-[var(--foreground)]"}`}>חד פעמי</button>
                        {canAssign && (
                          <button type="button" role="radio" aria-checked={mode === "always"} onClick={() => setMode("always")}
                            className={`h-9 px-3 cursor-pointer border-none ${mode === "always" ? "bg-[var(--foreground)] text-[var(--background)]" : "bg-transparent text-[var(--foreground)]"}`}>קבוע</button>
                        )}
                      </div>
                      <button type="button" onClick={() => { setPicking(false); setQ(""); }} className="mr-auto text-xs font-semibold text-[var(--muted)] cursor-pointer bg-transparent border-none">סיום</button>
                    </div>
                    <p className="text-[12px] text-[var(--muted)]">
                      {mode === "once" ? "רק למפגש הזה. המשתתף נוסף ומסומן נוכח." : "למפגש הזה ולכל המפגשים הבאים של הפעילות. המשתתף נוסף בלי סימון."}
                    </p>
                    <input value={q} onChange={e => setQ(e.target.value)} placeholder="חיפוש משתתף" autoFocus
                      className="w-full h-10 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm" />
                    <div className="max-h-48 overflow-y-auto -mx-1">
                      {candidates.mine.length + candidates.others.length === 0 ? <p className="text-xs text-[var(--muted)] px-1 py-2">{q ? "לא נמצא משתתף פעיל בשם הזה." : "כל משתתפי התוכנית כבר ברשימה."}</p>
                        : [...candidates.mine, ...candidates.others].map((p, i) => (
                          <div key={p.id}>
                            {i === candidates.mine.length && <div className="text-[11px] font-bold text-[var(--muted)] px-2 pt-2 pb-1">מתוכניות אחרות</div>}
                            <button type="button" onClick={() => addPerson(p)}
                              className="w-full text-right px-2 py-2 rounded-lg text-sm hover:bg-[var(--fill)] cursor-pointer bg-transparent border-none text-[var(--foreground)] flex items-center justify-between">
                              <span>{p.firstName} {p.lastName}</span><span className="text-xs font-bold text-[var(--accent-text,inherit)]">הוסף</span>
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            {people.length === 0 ? <p className="py-10 text-center text-sm text-[var(--muted)]">אין משתתפים במפגש.</p> : (
          <>
            <p className="text-xs font-semibold text-[var(--muted)] mb-2">
              {counts.present} נוכחים · {counts.absent} נעדרים · {counts.unset} לא סומנו
              {(counts.late > 0 || counts.leftEarly > 0) && ` · ${[counts.late > 0 && `${counts.late} איחורים`, counts.leftEarly > 0 && `${counts.leftEarly} יצאו מוקדם`].filter(Boolean).join(", ")}`}
            </p>
            {error && <p className="text-xs font-bold text-rose-500 mb-2" role="alert">{error}</p>}
            <div className="divide-y divide-[var(--border)] -mx-4">
              {people.map(p => {
                const entry = shown(p.id);
                const hint = hints[p.id];
                const dayAbsent = dayMap.get(p.id)?.status === "absent" && entry.status === "present";
                return (
                  <div key={p.id}>
                    <AttendanceItem
                      patient={{ id: p.id, firstName: p.firstName, lastName: p.lastName }}
                      entry={entry}
                      onToggle={s => toggle(p, s)}
                      onSaveNote={text => commit(p, { ...(rows.get(p.id) ?? UNSET), note: text || undefined })}
                      onOpenDetails={() => setDetailFor(p.id)}
                    />
                    {permanent(p.id) ? (
                      <div className="px-4 pb-1.5 -mt-1 flex items-center gap-2 text-[11px] font-semibold text-[var(--muted)]">
                        <span>שובץ קבוע לפעילות{fromOf(p.id) === session.date ? " מהמפגש הזה" : ` מ-${Number(fromOf(p.id).slice(8))}.${Number(fromOf(p.id).slice(5, 7))}`}</span>
                        {canAssign && <button type="button" onClick={() => unassign(p)} className="h-7 px-2 rounded-lg border border-[var(--border)] bg-transparent text-[11px] font-bold text-rose-600 cursor-pointer">בטל שיבוץ קבוע</button>}
                      </div>
                    ) : (isGuest(p.id) || unassigned.includes(p.id)) && (
                      <div className="px-4 pb-1.5 -mt-1 text-[11px] font-semibold text-[var(--muted)]">
                        {unassigned.includes(p.id) ? "השיבוץ הקבוע בוטל מהמפגש הזה" : "נוסף למפגש הזה בלבד"}
                      </div>
                    )}
                    {hint && (
                      <div className="px-4 pb-2 -mt-1 flex items-center gap-2 text-[12px] font-semibold text-[var(--muted)]">
                        <span className="min-w-0 truncate">{hint.text}</span>
                        <button type="button" onClick={() => applyHint(p, hint)} className="shrink-0 h-8 px-3 rounded-lg bg-[var(--foreground)] text-[var(--background)] text-xs font-bold cursor-pointer">סמן</button>
                        <button type="button" onClick={() => setHints(h => { const c = { ...h }; delete c[p.id]; return c; })} className="shrink-0 h-8 px-2 rounded-lg text-xs cursor-pointer text-[var(--muted)]">התעלם</button>
                      </div>
                    )}
                    {dayAbsent && (
                      <div className="px-4 pb-2 -mt-1 flex items-center gap-2 text-[12px] font-semibold text-amber-700">
                        <span className="min-w-0 truncate">סומן נעדר ביום, אבל נוכח במפגש.</span>
                        <button
                          type="button"
                          className="shrink-0 h-8 px-3 rounded-lg border border-amber-500/40 text-xs font-bold cursor-pointer"
                          onClick={async () => {
                            const day = dayMap.get(p.id)!;
                            const entry: AttendanceEntry = { ...day, status: "present", source: "manual", derivedFrom: null };
                            try {
                              await saveDayEntry({ patientId: p.id, date: session.date, entry, uid, contextId: "session", legacyIds: day.docIds });
                              setDayMap(prev => new Map(prev).set(p.id, { ...entry, docIds: [] }));
                            } catch (e) { console.error(e); setError("השמירה נכשלה. נסה שוב."); }
                          }}
                        >
                          עדכן ליום נוכח
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
            )}
          </>
        )}
      </BottomSheet>

      {detailPerson && (
        <AttendanceDetailSheet
          isOpen
          scope="session"
          onClose={() => setDetailFor(null)}
          name={`${detailPerson.firstName} ${detailPerson.lastName}`}
          entry={shown(detailPerson.id)}
          onSave={entry => commit(detailPerson, entry, false)}
        />
      )}
    </>
  );
}
