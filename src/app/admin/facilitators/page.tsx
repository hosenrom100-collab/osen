"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { db } from "@/lib/firebase/config";
import { collection, doc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { Archive, ArchiveRestore, CalendarPlus, Pencil, Plus } from "lucide-react";
import { newIcsToken } from "@/lib/workshops/icsToken";
import { Dialog, fieldCls, labelCls, btnPrimary, btnGhost } from "@/components/workshops/Dialog";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { Segmented, WHITE_VARS, selectCls } from "@/components/workshops/ListKit";
import { usePersisted } from "@/lib/usePersisted";
import { Facilitator, newFacilitatorId } from "@/lib/workshops/facilitators";
import { Program, Workshop } from "@/lib/workshops/types";

type Status = "active" | "archived" | "all";

/** Facilitators who are not app users: guest artists, outside therapists. They can lead sessions like any staff member. */
export default function FacilitatorsPage() {
  const [list, setList] = useState<(Facilitator & { icsToken?: string })[]>([]);
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [programs, setPrograms] = useState<Pick<Program, "id" | "name">[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Partial<Facilitator> | null>(null);
  const [status, setStatus] = usePersisted<Status>("facilitators.status", "active");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    try {
      const [fSnap, wSnap, pSnap] = await Promise.all([getDocs(collection(db, "facilitators")), getDocs(collection(db, "workshops")), getDocs(collection(db, "programs"))]);
      setList(fSnap.docs.map(d => {
        const x = d.data();
        return { id: d.id, name: x.name || "", phone: x.phone || "", email: x.email || "", notes: x.notes || "", programIds: x.programIds || [], active: x.active !== false, icsToken: x.icsToken || "" };
      }).sort((a, b) => a.name.localeCompare(b.name, "he")));
      setWorkshops(wSnap.docs.map(d => ({ id: d.id, ...d.data() } as Workshop)));
      setPrograms(pSnap.docs.filter(d => (d.data().status || "active") === "active").map(d => ({ id: d.id, name: d.data().name })).sort((a, b) => a.name.localeCompare(b.name, "he")));
    } catch { setError("טעינת המנחים נכשלה"); }
    setLoading(false);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads external data once; nothing to derive during render
  useEffect(() => { load(); }, [load]);

  const usage = (id: string) => workshops.filter(w => w.status !== "cancelled" && (w.staffIds || []).includes(id));
  const visible = useMemo(() => list.filter(f =>
    (status === "all" || (status === "active") === f.active) && (!search || f.name.includes(search) || (f.phone || "").includes(search))), [list, status, search]);

  const save = async () => {
    if (!editing?.name?.trim()) return;
    const data = {
      name: editing.name.trim(), phone: (editing.phone || "").trim(), email: (editing.email || "").trim(),
      notes: (editing.notes || "").trim(), programIds: editing.programIds || [], active: editing.active !== false,
    };
    try {
      if (editing.id) await updateDoc(doc(db, "facilitators", editing.id), data);
      else await setDoc(doc(db, "facilitators", newFacilitatorId()), { ...data, createdAt: serverTimestamp() });
      setEditing(null); load();
    } catch { setError("השמירה נכשלה"); }
  };
  // A personal, always-current calendar link (Google Calendar / iPhone) the facilitator can subscribe to.
  const [linkFor, setLinkFor] = useState<(Facilitator & { icsToken?: string }) | null>(null);
  const openLink = async (f: Facilitator & { icsToken?: string }) => {
    let token = f.icsToken;
    if (!token) { token = newIcsToken(); await updateDoc(doc(db, "facilitators", f.id), { icsToken: token }); setList(l => l.map(x => (x.id === f.id ? { ...x, icsToken: token } : x))); }
    setLinkFor({ ...f, icsToken: token });
  };
  const renewLink = async (f: Facilitator) => { const token = newIcsToken(); await updateDoc(doc(db, "facilitators", f.id), { icsToken: token }); setList(l => l.map(x => (x.id === f.id ? { ...x, icsToken: token } : x))); setLinkFor({ ...f, icsToken: token }); };
  const toggleArchive = async (f: Facilitator) => { await updateDoc(doc(db, "facilitators", f.id), { active: !f.active }); load(); };

  if (loading) return <PageSkeleton />;
  const programName = (id: string) => programs.find(p => p.id === id)?.name;

  return (
    <RoleGuard allowedRoles={["admin", "manager"]} redirectTo="/">
      <div dir="rtl" style={WHITE_VARS} className="min-h-screen bg-white text-[var(--foreground)]">
        <header className="border-b border-[var(--border)] px-4 md:px-6 h-14 flex items-center gap-3">
          <h1 className="text-lg font-bold">מנחים חיצוניים</h1>
          <span className="text-sm text-[var(--foreground)]/45 tabular-nums">{visible.length}</span>
          <span className="flex-1" />
          <Link href="/schedule" className={btnGhost}>ליומן</Link>
          <button onClick={() => setEditing({ active: true, programIds: [] })} className={`${btnPrimary} flex items-center gap-1.5`}><Plus className="w-4 h-4" /> מנחה חדש</button>
        </header>
        <div className="px-4 md:px-6 py-4 space-y-3 max-w-4xl">
          <p className="text-sm text-[var(--foreground)]/60">
            מנחים שאינם משתמשים באפליקציה (אמן אורח, מטפל מבחוץ). אפשר לשבץ אותם לסדנאות ולמפגשים כמו כל איש צוות, והיומן יתריע אם הם משובצים פעמיים באותה שעה.
            הם לא מקבלים התראות. אפשר להוסיף מנחה גם ישירות מתוך חלון המפגש או הסדנה.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented label="סטטוס" value={status} onChange={setStatus} options={[["active", "פעילים"], ["archived", "ארכיון"], ["all", "הכול"]]} />
            <input className={`${selectCls} w-44`} placeholder="חיפוש לפי שם או טלפון" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          {error && <p className="text-sm text-rose-500">{error}</p>}
          {visible.length === 0 ? (
            <p className="text-sm text-[var(--foreground)]/50 py-14 text-center border border-[var(--border)] rounded-xl">{list.length === 0 ? "עדיין לא נוספו מנחים חיצוניים." : "אין מנחים שמתאימים לסינון."}</p>
          ) : (
            <ul className="border border-[var(--border)] rounded-xl divide-y divide-[var(--border-subtle)]">
              {visible.map(f => {
                const use = usage(f.id);
                return (
                  <li key={f.id} className={`flex items-start gap-3 px-4 py-3 ${f.active ? "" : "opacity-55"}`}>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold">{f.name}{!f.active && <span className="text-xs font-normal text-[var(--foreground)]/50"> · בארכיון</span>}</div>
                      <div className="text-xs text-[var(--foreground)]/60 flex flex-wrap gap-x-3">
                        {f.phone && <a href={`tel:${f.phone}`} dir="ltr" className="hover:underline">{f.phone}</a>}
                        {f.email && <a href={`mailto:${f.email}`} dir="ltr" className="hover:underline">{f.email}</a>}
                        {(f.programIds || []).map(programName).filter(Boolean).join(", ")}
                      </div>
                      <div className="text-xs text-[var(--foreground)]/50 truncate mt-0.5">
                        {use.length ? <>מעביר/ה: {use.map(w => <Link key={w.id} href={`/admin/workshops/${w.id}`} className="underline me-1.5">{w.name}</Link>)}</> : "לא משובץ/ת לסדנה קבועה"}
                      </div>
                      {f.notes && <div className="text-xs text-[var(--foreground)]/55 mt-0.5">{f.notes}</div>}
                    </div>
                    {f.active && <button onClick={() => openLink(f)} aria-label="קישור ללו״ז" title="קישור ללו״ז של המנחה ביומן הטלפון" className="p-2 text-[var(--foreground)]/55 hover:text-[var(--foreground)]"><CalendarPlus className="w-4 h-4" /></button>}
                    <button onClick={() => setEditing(f)} aria-label="עריכה" className="p-2 text-[var(--foreground)]/55 hover:text-[var(--foreground)]"><Pencil className="w-4 h-4" /></button>
                    <button onClick={() => toggleArchive(f)} aria-label={f.active ? "העברה לארכיון" : "החזרה מהארכיון"} title={f.active ? "העברה לארכיון" : "החזרה מהארכיון"} className="p-2 text-[var(--foreground)]/55 hover:text-[var(--foreground)]">
                      {f.active ? <Archive className="w-4 h-4" /> : <ArchiveRestore className="w-4 h-4" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {linkFor && (() => {
          const url = `${window.location.origin}/api/ics/${linkFor.icsToken}`;
          const msg = `שלום ${linkFor.name}, זה קישור ללו״ז שלך בחוות רום. הוא מתעדכן לבד. ב-Google Calendar: הוספת יומן ← מכתובת URL. באייפון: הגדרות ← יומן ← חשבונות ← הוספת חשבון ← מנוי.\n${url}`;
          const phone = (linkFor.phone || "").replace(/\D/g, "").replace(/^0/, "972");
          return (
            <Dialog title={`הלו״ז של ${linkFor.name}`} subtitle="קישור אישי שמציג ביומן הטלפון של המנחה את המפגשים שלו בלבד, ומתעדכן לבד." onClose={() => setLinkFor(null)}
              footer={<button className={btnGhost} onClick={() => setLinkFor(null)}>סגור</button>}>
              <input readOnly dir="ltr" value={url} onFocus={e => e.currentTarget.select()} className={fieldCls} />
              <div className="flex flex-wrap gap-2">
                <button className={btnPrimary} onClick={() => navigator.clipboard.writeText(msg).catch(() => {})}>העתק הודעה עם הקישור</button>
                <a className={btnGhost} target="_blank" rel="noopener noreferrer" href={`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`}>שליחה בוואטסאפ</a>
                <button className="text-sm text-rose-600 underline" onClick={() => renewLink(linkFor)}>קישור חדש (מבטל את הישן)</button>
              </div>
              <p className="text-xs text-[var(--foreground)]/55">כל מי שמחזיק בקישור רואה את המפגשים של המנחה. אם הקישור הגיע למי שלא צריך, צרו קישור חדש.</p>
            </Dialog>
          );
        })()}
        {editing && (
          <Dialog title={editing.id ? "עריכת מנחה" : "מנחה חדש"} onClose={() => setEditing(null)}
            footer={<><button className={btnGhost} onClick={() => setEditing(null)}>ביטול</button><button className={btnPrimary} onClick={save} disabled={!editing.name?.trim()}>שמירה</button></>}>
            <div><label className={labelCls}>שם</label><input autoFocus className={fieldCls} value={editing.name || ""} onChange={e => setEditing({ ...editing, name: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>טלפון</label><input dir="ltr" type="tel" className={fieldCls} value={editing.phone || ""} onChange={e => setEditing({ ...editing, phone: e.target.value })} /></div>
              <div><label className={labelCls}>אימייל</label><input dir="ltr" type="email" className={fieldCls} value={editing.email || ""} onChange={e => setEditing({ ...editing, email: e.target.value })} /></div>
            </div>
            {programs.length > 0 && (
              <div>
                <label className={labelCls}>תוכניות (כדי שיופיע/תופיע תחת &quot;כל צוות התוכנית&quot;)</label>
                <div className="flex flex-wrap gap-1.5">
                  {programs.map(p => {
                    const on = (editing.programIds || []).includes(p.id);
                    return <button key={p.id} type="button" aria-pressed={on} onClick={() => setEditing({ ...editing, programIds: on ? (editing.programIds || []).filter(x => x !== p.id) : [...(editing.programIds || []), p.id] })}
                      className={`h-7 px-3 rounded-full text-[13px] font-medium ${on ? "bg-[var(--btn)] text-[var(--btn-text)]" : "bg-[var(--btn-soft)] text-[var(--btn-soft-text)]"}`}>{p.name}</button>;
                  })}
                </div>
              </div>
            )}
            <div><label className={labelCls}>הערות</label><textarea rows={2} className={fieldCls} value={editing.notes || ""} onChange={e => setEditing({ ...editing, notes: e.target.value })} /></div>
          </Dialog>
        )}
      </div>
    </RoleGuard>
  );
}
