"use client";

import { useEffect, useMemo, useState } from "react";
import { addDays, addMonths, format, parseISO } from "date-fns";
import { db } from "@/lib/firebase/config";
import { addDoc, collection, getDocs, serverTimestamp } from "firebase/firestore";
import { Dialog, fieldCls, labelCls, btnPrimary, btnGhost } from "./Dialog";
import { StaffPicker } from "./StaffPicker";
import { SpaceSelect } from "./SpaceSelect";
import { Refs } from "@/lib/workshops/data";
import { ActivityType, pastel, typeById } from "@/lib/workshops/activityTypes";
import { DAY_FULL, Session, Workshop } from "@/lib/workshops/types";
import { OPEN_END, addMinutes, dayOf, toISO, toMin } from "@/lib/workshops/dates";

const REPEATS: [number, string][] = [[0, "לא חוזר"], [1, "כל שבוע"], [2, "כל שבועיים"], [3, "כל 3 שבועות"], [4, "כל 4 שבועות"]];

/**
 * A new event — a team meeting, a workshop, anything — optionally repeating every N weeks.
 * It is created as its own activity, so it can be edited later for all of its dates at once.
 */
export interface EventPrefill { name: string; kind: string; groupIds: string[]; start: string; end: string; locationId?: string; staffIds: string[] }

/**
 * The library (מאגר): every activity ever made, one entry per name and program (the latest one),
 * so a new event can start from it with its type, groups, staff, room and length already filled in.
 */
function libraryOf(list: Workshop[], bandTypes: Set<string>): Workshop[] {
  const latest = new Map<string, Workshop>();
  for (const w of list) {
    if (w.status === "cancelled" || !w.name?.trim() || bandTypes.has(w.kind || "workshop")) continue;
    const key = `${w.programId}|${w.name.trim()}`;
    const had = latest.get(key);
    if (!had || w.startDate > had.startDate) latest.set(key, w);
  }
  return [...latest.values()].sort((a, b) => b.startDate.localeCompare(a.startDate));
}

export function NewEventDialog({ refs, types, initial, existing = [], busyFor, roomBusy, userId, onClose, onSaved }: {
  refs: Refs; types: ActivityType[]; existing?: Session[];
  initial: { date: string; programId?: string; start?: string; end?: string; prefill?: EventPrefill; recurring?: boolean }; // recurring: start as a weekly series (the workshops screen)
  busyFor?: (staffId: string, date: string, start: string, end: string) => string | undefined; roomBusy?: (locationId: string, date: string, start: string, end: string) => string | undefined;
  userId?: string; onClose: () => void; onSaved: (id: string) => void;
}) {
  const pickable = types.filter(t => !t.band && !t.archived);
  const pf = initial.prefill;
  const [name, setName] = useState(pf ? `${pf.name} (עותק)` : "");
  const [kind, setKind] = useState(pf?.kind || (initial.recurring ? pickable.find(t => t.id === "workshop")?.id : pickable.find(t => t.id === "staff_meeting")?.id) || pickable[0]?.id || "workshop");
  const [programId, setProgramId] = useState(initial.programId || refs.programs[0]?.id || "");
  const [groupIds, setGroupIds] = useState<string[]>(pf?.groupIds || []);
  const [date, setDate] = useState(initial.date);
  const [start, setStart] = useState(pf?.start || initial.start || "09:00");
  const [end, setEnd] = useState(pf?.end || initial.end || (initial.start ? addMinutes(initial.start, 60) : "10:00"));
  const [locationId, setLocationId] = useState(pf?.locationId || "");
  const [staffIds, setStaffIds] = useState<string[]>(pf?.staffIds || []);
  const [every, setEvery] = useState(initial.recurring ? 1 : 0);
  const [until, setUntil] = useState(toISO(addMonths(parseISO(initial.date), 3)));
  const [noEnd, setNoEnd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [library, setLibrary] = useState<Workshop[]>([]);
  const [fromLibrary, setFromLibrary] = useState<string | null>(null);

  useEffect(() => {
    const bands = new Set(types.filter(t => t.band).map(t => t.id));
    getDocs(collection(db, "workshops"))
      .then(snap => setLibrary(libraryOf(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Workshop), bands)))
      .catch(() => setLibrary([]));
  }, [types]);

  const progName = (id: string) => refs.programs.find(p => p.id === id)?.name || "";
  const q = name.trim();
  const suggestions = fromLibrary ? [] : library.filter(w => !q || w.name.includes(q)).filter(w => w.name.trim() !== q || w.programId !== programId).slice(0, 8);
  // Start from an activity in the library: everything but the date and the start time comes from it.
  const pickFromLibrary = (w: Workshop) => {
    const slot = w.slots?.[0];
    setName(w.name.trim());
    setKind(w.kind || "workshop");
    setProgramId(w.programId);
    setGroupIds(w.groupIds || []);
    setStaffIds(w.staffIds || []);
    setLocationId(slot?.locationId || "");
    if (slot && slot.end > slot.start) setEnd(addMinutes(start, toMin(slot.end) - toMin(slot.start)));
    setFromLibrary(w.id);
  };

  const type = types.find(t => t.id === kind);
  const staffOnly = type?.audience === "staff";
  const progGroups = useMemo(() => refs.groups.filter(g => g.programId === programId), [refs, programId]);
  const toggleGroup = (id: string) => setGroupIds(g => (g.includes(id) ? g.filter(x => x !== id) : [...g, id]));

  const occurrences = useMemo(() => {
    if (!every || (!noEnd && until < date)) return 1;
    const stop = noEnd ? toISO(addMonths(parseISO(date), 6)) : until; // an open-ended series is previewed for 6 months
    let n = 0;
    for (let d = parseISO(date); toISO(d) <= stop && n < 200; d = addDays(d, 7 * every)) n++;
    return n;
  }, [every, date, until, noEnd]);

  // The same thing already on that day (same name, same program, overlapping time): probably a double entry.
  const twin = existing.find(s => !s.fixedBlock && s.kind !== "cancelled" && s.kind !== "moved-away" && s.date === date && s.programId === programId
    && s.workshopName.trim() === name.trim() && s.start < end && start < s.end);
  const valid = !!name.trim() && !!programId && !!date && end > start && (!every || noEnd || until >= date);
  const save = async () => {
    if (!valid) return;
    setSaving(true);
    try {
      const ref = await addDoc(collection(db, "workshops"), {
        name: name.trim(), kind, programId, groupIds, startDate: date, endDate: every ? (noEnd ? OPEN_END : until) : date, oneOff: !every,
        slots: [{ id: Math.random().toString(36).slice(2, 9), day: dayOf(date), start, end, ...(locationId ? { locationId } : {}), ...(every > 1 ? { every, anchorDate: date } : {}) }],
        staffIds, participantIds: [], notes: "", status: "active",
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: userId || null,
      });
      onSaved(ref.id);
    } finally { setSaving(false); }
  };

  return (
    <Dialog title={initial.recurring ? "פעילות חדשה" : "אירוע חדש"} subtitle="סדנה, ישיבת צוות או כל פעילות אחרת, חד-פעמית או חוזרת" onClose={onClose} wide
      footer={<>
        <button onClick={save} disabled={saving || !valid} className={btnPrimary}>{every ? (noEnd ? "צור אירוע חוזר" : `צור ${occurrences} מפגשים`) : "צור אירוע"}</button>
        <button onClick={onClose} className={btnGhost}>ביטול</button>
      </>}>
      <div>
        <label className={labelCls}>שם הפעילות</label>
        <input autoFocus className={fieldCls} value={name} placeholder="הקלידו שם, או בחרו מהמאגר למטה" onChange={e => { setName(e.target.value); setFromLibrary(null); }} />
        {fromLibrary && <p className="text-xs text-[var(--foreground)]/55 mt-1.5">מולא מהמאגר: סוג, קבוצות, מעבירים, מרחב ומשך. נשאר לבחור תאריך ושעה.</p>}
        {suggestions.length > 0 && (
          <div className="mt-2">
            <div className="text-xs font-semibold text-[var(--foreground)]/55 mb-1">{q ? "מהמאגר" : "מהמאגר · אחרונות"}</div>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map(w => {
                const c = pastel(typeById(types, w.kind).hue);
                return (
                  <button key={w.id} type="button" onClick={() => pickFromLibrary(w)}
                    className="px-2.5 py-1 rounded-full text-[13px] font-medium border border-s-[3px] hover:font-bold"
                    style={{ backgroundColor: c.fill, color: c.ink, borderColor: c.soft, borderInlineStartColor: c.bar }}>
                    {w.name.trim()}{refs.programs.length > 1 ? <span className="opacity-60"> · {progName(w.programId)}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div>
        <label className={labelCls}>סוג</label>
        <div className="flex flex-wrap gap-1.5">
          {pickable.map(t => {
            const on = t.id === kind, c = pastel(t.hue);
            return <button key={t.id} type="button" onClick={() => setKind(t.id)} aria-pressed={on}
              className={`px-2.5 py-1 rounded-full text-[13px] font-medium border border-s-[3px] ${on ? "font-bold" : "opacity-70 hover:opacity-100"}`}
              style={{ backgroundColor: c.fill, color: c.ink, borderColor: on ? c.bar : c.soft, borderInlineStartColor: c.bar }}>{t.label}{t.audience === "staff" ? " · צוות" : ""}</button>;
          })}
        </div>
        {staffOnly && <p className="text-xs text-[var(--foreground)]/55 mt-1.5">אירוע לצוות בלבד: המשובצים הם הנוכחים, והוא לא יופיע בלוז שנשלח למשתתפים.</p>}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>תוכנית</label>
          <select className={fieldCls} value={programId} onChange={e => { setProgramId(e.target.value); setGroupIds([]); }}>
            {refs.programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls}>מרחב</label>
          <SpaceSelect value={locationId} onChange={setLocationId} locations={refs.locations} />
        </div>
      </div>

      {progGroups.length > 0 && (
        <div>
          <label className={labelCls}>{staffOnly ? "לצוות של" : "קבוצות"}</label>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setGroupIds([])} aria-pressed={groupIds.length === 0}
              className={`h-7 px-3 rounded-full text-[13px] font-medium ${groupIds.length === 0 ? "bg-[var(--btn)] text-[var(--btn-text)]" : "bg-[var(--btn-soft)] text-[var(--btn-soft-text)]"}`}>כל התוכנית</button>
            {progGroups.map(g => (
              <button key={g.id} type="button" onClick={() => toggleGroup(g.id)} aria-pressed={groupIds.includes(g.id)}
                className={`h-7 px-3 rounded-full text-[13px] font-medium ${groupIds.includes(g.id) ? "bg-[var(--btn)] text-[var(--btn-text)]" : "bg-[var(--btn-soft)] text-[var(--btn-soft-text)]"}`}>{g.name}</button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-1"><label className={labelCls}>תאריך (המפגש הראשון)</label><input type="date" className={fieldCls} value={date} onChange={e => setDate(e.target.value)} /></div>
        <div><label className={labelCls}>התחלה</label><input type="time" step={900} className={fieldCls} value={start} onChange={e => setStart(e.target.value)} /></div>
        <div><label className={labelCls}>סיום</label><input type="time" step={900} className={fieldCls} value={end} onChange={e => setEnd(e.target.value)} /></div>
      </div>
      {twin && <p role="alert" className="rounded-lg bg-[#fff6dc] text-[#8a5a00] text-[13px] px-3 py-2">כבר קיים ביומן: {twin.workshopName}, {twin.start}–{twin.end}. אם זה לא מכוון, אפשר לבטל ולפתוח אותו.</p>}
      {date && <p className="text-xs text-[var(--foreground)]/55 -mt-3">יום {DAY_FULL[dayOf(date)]}{end <= start ? " · שעת הסיום מוקדמת מההתחלה" : ""}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>חזרה</label>
          <select className={fieldCls} value={every} onChange={e => setEvery(Number(e.target.value))}>
            {REPEATS.map(([n, l]) => <option key={n} value={n}>{l}</option>)}
          </select>
        </div>
        {every > 0 && (
          <div>
            <label className={labelCls}>עד תאריך</label>
            <input type="date" className={fieldCls} value={until} min={date} disabled={noEnd} onChange={e => setUntil(e.target.value)} />
            <label className="flex items-center gap-1.5 mt-1.5 text-xs text-[var(--foreground)]/65 cursor-pointer"><input type="checkbox" checked={noEnd} onChange={e => setNoEnd(e.target.checked)} />ללא תאריך סיום</label>
          </div>
        )}
      </div>
      {every > 0 && <p className="text-xs text-[var(--foreground)]/55 -mt-3">{noEnd ? `ללא סיום (הצגה מקדימה: ${occurrences} מפגשים ב-6 החודשים הקרובים)` : `${occurrences} מפגשים`}, בכל {every === 1 ? "שבוע" : `${every} שבועות`} ביום {DAY_FULL[dayOf(date)]}. ימים סגורים ביומן מדולגים.</p>}

      {locationId && date && end > start && roomBusy?.(locationId, date, start, end) && <p role="alert" className="rounded-lg bg-[#fde8e5] text-[#9b1c12] text-[13px] px-3 py-2">{roomBusy(locationId, date, start, end)}</p>}
      <StaffPicker label={staffOnly ? "נוכחים" : "מעבירים"} staff={refs.staff} selected={staffIds} onChange={setStaffIds} programId={programId} groupIds={groupIds}
        busyOf={id => (date && end > start ? busyFor?.(id, date, start, end) : undefined)} />
    </Dialog>
  );
}
