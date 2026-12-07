"use client";

import { useState } from "react";
import { Copy, Plus } from "lucide-react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { SlotRow } from "./SlotRow";
import { StaffPicker } from "./StaffPicker";
import { fieldCls, labelCls, btnGhost } from "./Dialog";
import { Refs } from "@/lib/workshops/data";
import { ActivityType } from "@/lib/workshops/activityTypes";
import { DAY_SHORT, Slot, Workshop } from "@/lib/workshops/types";
import { OPEN_START, OPEN_END, isOpenStart, isOpenEnd, overlaps, toISO } from "@/lib/workshops/dates";

export interface WorkshopPatient { id: string; name: string; programIds: string[]; groupIds: string[] }

/** Active participants, by name, for picking a workshop's participants. */
export async function loadWorkshopPatients(): Promise<WorkshopPatient[]> {
  const snap = await getDocs(query(collection(db, "patients"), where("status", "==", "active")));
  return snap.docs.map(d => {
    const p = d.data();
    return { id: d.id, name: `${p.firstName || ""} ${p.lastName || ""}`.trim(), programIds: p.programIds || (p.programId ? [p.programId] : []), groupIds: p.groupIds || (p.hosenType ? [p.hosenType] : []) };
  }).sort((a, b) => a.name.localeCompare(b.name, "he"));
}

/** Whether a form can be saved as it stands. */
export const workshopValid = (f: Workshop) => !!f.name.trim() && !!f.programId && f.endDate >= f.startDate && !f.slots.some(s => s.end <= s.start);

export const newSlot = (day: number): Slot => ({ id: Math.random().toString(36).slice(2, 9), day, start: "09:00", end: "10:30" });

/**
 * The whole of a workshop in one form: details, weekly meetings, staff and participants.
 * One component for the workshop page and for the calendar's "edit the whole workshop" panel.
 */
export function WorkshopForm({ form, set, refs, types, patients, others }: {
  form: Workshop; set: (patch: Partial<Workshop>) => void; refs: Refs; types: ActivityType[];
  patients: WorkshopPatient[]; others: Workshop[]; // other active workshops, for staff clash hints
}) {
  const [search, setSearch] = useState("");
  const [allPrograms, setAllPrograms] = useState(false);
  const program = refs.programs.find(p => p.id === form.programId);

  // Flag staff already teaching another workshop at an overlapping time.
  const clashFor = (staffId: string) => {
    for (const o of others) {
      if (o.id === form.id || !o.staffIds?.includes(staffId)) continue;
      if (o.endDate < form.startDate || o.startDate > form.endDate) continue;
      for (const a of form.slots) for (const b of o.slots || []) {
        if (a.day === b.day && overlaps(a.start, a.end, b.start, b.end)) return `${o.name}, ${DAY_SHORT[b.day]} ${b.start}`;
      }
    }
    return null;
  };
  const toggle = (key: "staffIds" | "participantIds", val: string) =>
    set({ [key]: form[key].includes(val) ? form[key].filter(x => x !== val) : [...form[key], val] } as Partial<Workshop>);
  const days = program?.activeDays.length ? program.activeDays : [0, 1, 2, 3, 4];
  const setSlot = (sid: string, patch: Partial<Slot>) => set({ slots: form.slots.map(s => (s.id === sid ? { ...s, ...patch } : s)) });
  // A copy right after the original (same day, hours, room, rhythm, groups), e.g. to change only the day of a second meeting.
  const duplicateSlot = (s: Slot) => {
    const clone: Slot = { ...s, id: newSlot(s.day).id, ...(s.groupIds ? { groupIds: [...s.groupIds] } : {}) };
    const next = [...form.slots];
    next.splice(form.slots.findIndex(x => x.id === s.id) + 1, 0, clone);
    set({ slots: next });
  };
  const progGroups = refs.groups.filter(g => g.programId === form.programId);
  const inSelectedGroups = (p: WorkshopPatient) => !form.groupIds?.length || p.groupIds.some(g => form.groupIds!.includes(g));
  const eligible = patients.filter(p =>
    (allPrograms || (p.programIds.includes(form.programId) && inSelectedGroups(p)) || form.participantIds.includes(p.id)) && (!search || p.name.includes(search)));
  const addGroup = (gid: string) => {
    const ids = patients.filter(p => p.groupIds.includes(gid)).map(p => p.id);
    set({ participantIds: [...new Set([...form.participantIds, ...ids])] });
  };

  return (
    <div className="divide-y divide-[var(--border)]">
          {/* Details */}
          <section className="py-5 space-y-4">
            <h2 className="text-sm font-bold">פרטים</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <div><label className={labelCls}>שם הסדנה</label>
                <input className={fieldCls} value={form.name} onChange={e => set({ name: e.target.value })} /></div>
              <div><label className={labelCls}>תוכנית</label>
                <select className={fieldCls} value={form.programId} onChange={e => set({ programId: e.target.value, groupIds: [] })}>
                  {refs.programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select></div>
              <div><label className={labelCls}>תאריך התחלה</label>
                <input type="date" className={fieldCls} value={isOpenStart(form.startDate) ? "" : form.startDate} disabled={isOpenStart(form.startDate)} onChange={e => set({ startDate: e.target.value })} />
                <label className="flex items-center gap-1.5 mt-1.5 text-xs text-[var(--foreground)]/65 cursor-pointer"><input type="checkbox" checked={isOpenStart(form.startDate)} onChange={e => set({ startDate: e.target.checked ? OPEN_START : toISO(new Date()) })} />ללא תאריך התחלה</label></div>
              <div><label className={labelCls}>תאריך סיום</label>
                <input type="date" className={fieldCls} value={isOpenEnd(form.endDate) ? "" : form.endDate} min={isOpenStart(form.startDate) ? undefined : form.startDate} disabled={isOpenEnd(form.endDate)} onChange={e => set({ endDate: e.target.value })} />
                <label className="flex items-center gap-1.5 mt-1.5 text-xs text-[var(--foreground)]/65 cursor-pointer"><input type="checkbox" checked={isOpenEnd(form.endDate)} onChange={e => set({ endDate: e.target.checked ? OPEN_END : toISO(new Date(Date.now() + 90 * 864e5)) })} />ללא תאריך סיום</label></div>
              <div><label className={labelCls}>סוג פעילות</label>
                <select className={fieldCls} value={form.kind || "workshop"} onChange={e => set({ kind: e.target.value })}>
                  {types.filter(t => !t.band && (!t.archived || t.id === (form.kind || "workshop"))).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select></div>
              <div><label className={labelCls}>סטטוס</label>
                <select className={fieldCls} value={form.status} onChange={e => set({ status: e.target.value as Workshop["status"] })}>
                  <option value="active">פעילה</option><option value="draft">טיוטה (לא מופיעה ביומן)</option><option value="cancelled">מבוטלת</option>
                </select></div>
              <div><label className={labelCls}>הערות</label>
                <input className={fieldCls} value={form.notes || ""} onChange={e => set({ notes: e.target.value })} /></div>
            </div>
            <div>
              <label className={labelCls}>קבוצות בתוכנית</label>
              {progGroups.length === 0 ? (
                <p className="text-sm text-[var(--foreground)]/50">לתוכנית אין קבוצות — הסדנה מיועדת לכל התוכנית.</p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-x-4">
                    {progGroups.map(g => (
                      <label key={g.id} className="flex items-center gap-2 py-1.5 text-sm cursor-pointer">
                        <input type="checkbox" checked={!!form.groupIds?.includes(g.id)}
                          onChange={() => set({ groupIds: form.groupIds?.includes(g.id) ? form.groupIds.filter(x => x !== g.id) : [...(form.groupIds || []), g.id] })} />
                        {g.name}
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-[var(--foreground)]/50">
                    {form.groupIds?.length ? "הסדנה תופיע ביומן בשורה של כל קבוצה שנבחרה." : "לא נבחרה קבוצה — הסדנה מיועדת לכל התוכנית. כל קבוצה עם לוז שונה צריכה סדנה משלה."}
                  </p>
                </>
              )}
            </div>
          </section>

          {/* Weekly meetings */}
          <section className="py-5 space-y-3">
            <h2 className="text-sm font-bold">מפגשים שבועיים</h2>
            {form.slots.length === 0 && <p className="text-sm text-[var(--foreground)]/50">לא הוגדרו מפגשים — הסדנה לא תופיע ביומן.</p>}
            {form.slots.map(s => (
              <SlotRow key={s.id} slot={s} days={days} locations={refs.locations} workshopStart={form.startDate}
                onChange={patch => setSlot(s.id, patch)} onRemove={() => set({ slots: form.slots.filter(x => x.id !== s.id) })}>
                <button type="button" onClick={() => duplicateSlot(s)} aria-label="שכפל משבצת" title="שכפל משבצת (למשל כדי לשנות רק יום)"
                  className="p-2 text-[var(--foreground)]/50 hover:text-[var(--accent)] hover:bg-[var(--foreground)]/5 rounded-md transition-colors"><Copy className="w-4 h-4" /></button>
                {(form.groupIds?.length ?? 0) > 1 && (
                  <div className="w-full flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-[var(--foreground)]/50">לקבוצות:</span>
                    {form.groupIds!.map(gid => {
                      const on = !s.groupIds?.length || s.groupIds.includes(gid);
                      return (
                        <button key={gid} type="button"
                          onClick={() => {
                            const cur = s.groupIds?.length ? s.groupIds : form.groupIds!;
                            const next = cur.includes(gid) ? cur.filter(x => x !== gid) : [...cur, gid];
                            setSlot(s.id, { groupIds: next.length === 0 || next.length === form.groupIds!.length ? undefined : next });
                          }}
                          className={`px-2 py-0.5 rounded-md border ${on ? "border-[var(--accent)] text-[var(--accent)] font-bold" : "border-[var(--border)] text-[var(--foreground)]/50"}`}>
                          {refs.groups.find(g => g.id === gid)?.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </SlotRow>
            ))}
            <div className="flex items-center gap-3">
              <button onClick={() => set({ slots: [...form.slots, newSlot(days[0])] })} className={`${btnGhost} flex items-center gap-1.5`}>
                <Plus className="w-4 h-4" /> הוסף מפגש
              </button>
            </div>
          </section>

          {/* Staff (app users and external facilitators) */}
          <section className="py-5">
            <StaffPicker label="מעבירים" staff={refs.staff} selected={form.staffIds} onChange={ids => set({ staffIds: ids })}
              programId={form.programId} groupIds={form.groupIds} busyOf={id => { const c = clashFor(id); return c ? `משובץ/ת גם ב${c}` : undefined; }} />
          </section>

          {/* Participants */}
          <section className="py-5 space-y-3">
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-sm font-bold">משתתפים <span className="font-normal text-[var(--foreground)]/50">({form.participantIds.length})</span></h2>
              <input className={`${fieldCls} !w-44`} placeholder="חיפוש" value={search} onChange={e => setSearch(e.target.value)} />
              <label className="flex items-center gap-1.5 text-xs text-[var(--foreground)]/60">
                <input type="checkbox" checked={allPrograms} onChange={e => setAllPrograms(e.target.checked)} /> כל התוכניות
              </label>
              {form.participantIds.length > 0 && (
                <button onClick={() => set({ participantIds: [] })} className="text-xs underline text-[var(--foreground)]/60">נקה הכול</button>
              )}
            </div>
            {progGroups.length > 0 && (
              <div className="flex flex-wrap gap-1.5 items-center">
                <span className="text-xs text-[var(--foreground)]/50">הוסף קבוצה:</span>
                {progGroups.map(g => (
                  <button key={g.id} onClick={() => addGroup(g.id)} className="px-2.5 py-1 text-xs border border-[var(--border)] rounded-md hover:bg-[var(--foreground)]/5">{g.name}</button>
                ))}
              </div>
            )}
            <ul className="grid sm:grid-cols-2 gap-x-4 max-h-96 overflow-y-auto">
              {eligible.map(p => (
                <li key={p.id}>
                  <label className="flex items-center gap-2 py-1.5 text-sm cursor-pointer">
                    <input type="checkbox" checked={form.participantIds.includes(p.id)} onChange={() => toggle("participantIds", p.id)} />
                    <span className={form.participantIds.includes(p.id) ? "font-bold" : ""}>{p.name}</span>
                  </label>
                </li>
              ))}
              {eligible.length === 0 && <li className="text-sm text-[var(--foreground)]/50 py-2">לא נמצאו משתתפים פעילים.</li>}
            </ul>
          </section>

    </div>
  );
}
