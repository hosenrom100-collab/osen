"use client";

import { WorkshopForm, WorkshopPatient, loadWorkshopPatients, workshopValid } from "@/components/workshops/WorkshopForm";
import { SessionsOverview } from "@/components/workshops/SessionsOverview";
import { useEffect, useMemo, useState, useCallback } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { db } from "@/lib/firebase/config";
import { collection, deleteDoc, doc, getDoc, getDocs, query, updateDoc, where, serverTimestamp } from "firebase/firestore";
import { ChevronRight } from "lucide-react";
import { btnPrimary, btnGhost } from "@/components/workshops/Dialog";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { loadRefs, Refs } from "@/lib/workshops/data";
import { buildSessions } from "@/lib/workshops/buildWeek";
import { rangeDates, effectiveRange, toISO, shortDate, dayOf } from "@/lib/workshops/dates";
import { Closure, DAY_SHORT, SessionChange, Workshop } from "@/lib/workshops/types";
import { readBack } from "@/lib/workshops/back";
import { ActivityType, DEFAULT_TYPES, loadActivityTypes } from "@/lib/workshops/activityTypes";


export default function WorkshopDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [refs, setRefs] = useState<Refs | null>(null);
  const [types, setTypes] = useState<ActivityType[]>(DEFAULT_TYPES);
  useEffect(() => { loadActivityTypes().then(setTypes); }, []);
  const [saved, setSaved] = useState<Workshop | null>(null);
  const [form, setForm] = useState<Workshop | null>(null);
  const [others, setOthers] = useState<Workshop[]>([]);
  const [patients, setPatients] = useState<WorkshopPatient[]>([]);
  const [changes, setChanges] = useState<SessionChange[]>([]);
  const [closures, setClosures] = useState<Closure[]>([]);
  const [loading, setLoading] = useState(true);
  // Attendance marks of this workshop's sessions, for the attendance summary.
  const [marks, setMarks] = useState<{ sessionId: string; patientId: string; status: string; late: boolean; leftEarly: boolean }[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    getDocs(query(collection(db, "session_attendance"), where("workshopId", "==", id)))
      .then(snap => {
        if (!live) return;
        setMarks(snap.docs.map(d => { const x = d.data(); return { sessionId: String(x.sessionId), patientId: String(x.patientId), status: String(x.status), late: !!x.late, leftEarly: !!x.leftEarly }; }));
      })
      .catch(() => {});
    return () => { live = false; };
  }, [id]);

  const load = useCallback(async () => {
    const [r, wSnap, allW, pSnap, cSnap] = await Promise.all([
      loadRefs(),
      getDoc(doc(db, "workshops", id)),
      getDocs(collection(db, "workshops")),
      loadWorkshopPatients(),
      getDocs(query(collection(db, "session_changes"), where("workshopId", "==", id))),
    ]);
    if (!wSnap.exists()) { setLoading(false); return; }
    const w = { id: wSnap.id, ...wSnap.data() } as Workshop;
    w.slots ||= []; w.staffIds ||= []; w.participantIds ||= []; w.groupIds ||= [];
    const [rf, rt] = effectiveRange(w.startDate, w.endDate);
    const clSnap = await getDocs(query(collection(db, "closures"), where("date", ">=", rf), where("date", "<=", rt)));
    setRefs(r); setSaved(w); setForm(w);
    setOthers(allW.docs.map(d => ({ id: d.id, ...d.data() } as Workshop)).filter(x => x.id !== id && x.status === "active"));
    setPatients(pSnap);
    setChanges(cSnap.docs.map(d => ({ id: d.id, ...d.data() } as SessionChange)));
    setClosures(clSnap.docs.map(d => ({ id: d.id, ...d.data() } as Closure)));
    setLoading(false);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(form), [saved, form]);

  const sessions = useMemo(() => {
    if (!saved || !refs || saved.status !== "active") return [];
    const [rf, rt] = effectiveRange(saved.startDate, saved.endDate);
    return buildSessions(rangeDates(rf, rt), [saved], refs.programs, changes, closures);
  }, [saved, refs, changes, closures]);

  if (loading) return <PageSkeleton />;
  if (!form || !saved || !refs) return <div dir="rtl" className="p-8 text-sm">הסדנה לא נמצאה. <Link href="/admin/workshops" className="underline">חזרה לרשימה</Link></div>;

  const set = (patch: Partial<Workshop>) => setForm({ ...form, ...patch });
  const nameOf = (uid: string) => refs.staff.find(s => s.id === uid)?.name || "—";
  const roomName = (lid?: string) => refs.locations.find(l => l.id === lid)?.name;

  const save = async () => {
    setSaving(true);
    // JSON round-trip drops undefined fields, which Firestore rejects.
    const data: Partial<Workshop> = JSON.parse(JSON.stringify(form));
    delete data.id;
    await updateDoc(doc(db, "workshops", id), { ...data, updatedAt: serverTimestamp() });
    setSaved(form);
    // Window changed? Reload closures for the new range.
    const [rf, rt] = effectiveRange(form.startDate, form.endDate);
    const clSnap = await getDocs(query(collection(db, "closures"), where("date", ">=", rf), where("date", "<=", rt)));
    setClosures(clSnap.docs.map(d => ({ id: d.id, ...d.data() } as Closure)));
    setSaving(false);
  };

  const remove = async () => {
    if (!confirm(`למחוק את הסדנה "${form.name}" לצמיתות? אפשר גם לסמן אותה כמבוטלת.`)) return;
    const chSnap = await getDocs(query(collection(db, "session_changes"), where("workshopId", "==", id)));
    await Promise.all(chSnap.docs.map(d => deleteDoc(d.ref)));
    await deleteDoc(doc(db, "workshops", id));
    router.push("/admin/workshops");
  };

  return (
    <RoleGuard allowedRoles={["admin", "manager"]} redirectTo="/">
      <div dir="rtl" className="min-h-screen bg-[var(--background)] text-[var(--foreground)] pb-24">
        <header className="border-b border-[var(--border)] px-4 md:px-6 h-14 flex items-center gap-2">
          <Link href="/admin/workshops" className="flex items-center text-sm text-[var(--foreground)]/60 hover:text-[var(--foreground)]">
            סדנאות <ChevronRight className="w-4 h-4 rotate-180" />
          </Link>
          <h1 className="text-base font-bold flex-1 truncate">{form.name || "סדנה"}</h1>
          <Link href={readBack(form.programId)} className={`${btnGhost} flex items-center gap-1`}>חזרה ליומן <ChevronRight className="w-4 h-4 rotate-180" /></Link>
        </header>

        <div className="px-4 md:px-6 max-w-3xl divide-y divide-[var(--border)]">
          <WorkshopForm form={form} set={set} refs={refs} types={types} patients={patients} others={others} />

          {/* Sessions: a summary, what is next and what changed; the full list folds by month. */}
          <section className="py-5 space-y-2">
            <h2 className="text-sm font-bold">מפגשים</h2>
            <SessionsOverview sessions={sessions} today={toISO(new Date())} nameOf={nameOf} roomName={roomName}
              note={dirty ? <p className="text-xs text-amber-600">הרשימה מתעדכנת לאחר שמירה.</p> : undefined} />
          </section>

          {marks.length > 0 && (() => {
            const sessionMarks = new Map<string, { present: number; absent: number }>();
            const personMarks = new Map<string, { present: number; absent: number; late: number; leftEarly: number }>();
            for (const m of marks) {
              const sm = sessionMarks.get(m.sessionId) ?? { present: 0, absent: 0 };
              const pm = personMarks.get(m.patientId) ?? { present: 0, absent: 0, late: 0, leftEarly: 0 };
              if (m.status === "present") { sm.present++; pm.present++; if (m.late) pm.late++; if (m.leftEarly) pm.leftEarly++; }
              else if (m.status === "absent") { sm.absent++; pm.absent++; }
              sessionMarks.set(m.sessionId, sm); personMarks.set(m.patientId, pm);
            }
            const markedSessions = sessions.filter(s => s.changeId && sessionMarks.has(s.changeId));
            const people = [...personMarks.entries()]
              .map(([pid, v]) => ({ pid, name: patients.find(p => p.id === pid)?.name || "משתתף", ...v }))
              .sort((a, b) => a.name.localeCompare(b.name, "he"));
            return (
              <section className="py-5 border-b border-[var(--border)]">
                <h2 className="text-sm font-bold mb-3">נוכחות במפגשים</h2>
                <ul className="text-sm divide-y divide-[var(--border)] mb-5">
                  {markedSessions.map(s => {
                    const m = sessionMarks.get(s.changeId!)!;
                    const total = m.present + m.absent;
                    return (
                      <li key={s.id} className="py-1.5 flex gap-3 tabular-nums">
                        <span className="w-24">יום {DAY_SHORT[dayOf(s.date)]} {shortDate(s.date)}</span>
                        <span className="flex-1">{m.present}/{total} נוכחים</span>
                        <span className="text-xs text-[var(--foreground)]/55">{total ? Math.round((m.present / total) * 100) : 0}%</span>
                      </li>
                    );
                  })}
                </ul>
                <ul className="text-sm divide-y divide-[var(--border)]">
                  {people.map(p => (
                    <li key={p.pid} className="py-1.5 flex gap-3">
                      <span className="flex-1 truncate">{p.name}</span>
                      <span className="text-xs text-[var(--foreground)]/60 tabular-nums">
                        {p.present}/{p.present + p.absent} מפגשים
                        {(p.late > 0 || p.leftEarly > 0) && ` · ${[p.late > 0 && `${p.late} איחורים`, p.leftEarly > 0 && `${p.leftEarly} יצא מוקדם`].filter(Boolean).join(", ")}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })()}

          <section className="py-5">
            <button onClick={remove} className="text-sm text-rose-500 hover:underline">מחק סדנה</button>
          </section>
        </div>

        {dirty && (
          <div className="fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border)] bg-[var(--card-bg)] px-4 py-3 flex items-center gap-3 justify-center md:pr-64" dir="rtl">
            <span className="text-sm text-[var(--foreground)]/70">יש שינויים שלא נשמרו</span>
            <button onClick={save} disabled={saving || !workshopValid(form)} className={btnPrimary}>שמור שינויים</button>
            <button onClick={() => setForm(saved)} className={btnGhost}>בטל</button>
          </div>
        )}
      </div>
    </RoleGuard>
  );
}
