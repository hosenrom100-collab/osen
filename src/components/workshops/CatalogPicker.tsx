"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Dialog, btnGhost, btnPrimary } from "./Dialog";
import { Refs } from "@/lib/workshops/data";
import { ActivityType, pastel, typeById } from "@/lib/workshops/activityTypes";
import { Workshop } from "@/lib/workshops/types";
import { toMin } from "@/lib/workshops/dates";

const short = (d: string) => (d && d < "9999" ? `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.${d.slice(2, 4)}` : "");

/**
 * The calendar's "+" opens here: the catalog of activities that already exist (the same list as
 * "סדנאות ופעילויות"). Picking one goes on to its date and time; "פעילות חדשה" starts from a blank form.
 */
export function CatalogPicker({ refs, types, library, loading, programId: initialProgram, onPick, onBlank, onClose }: {
  refs: Refs; types: ActivityType[]; library: Workshop[]; loading: boolean; programId?: string;
  onPick: (w: Workshop) => void; onBlank: () => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [programId, setProgramId] = useState(initialProgram || "");
  const [kind, setKind] = useState("");
  const staffName = (id: string) => (refs.staff.find(s => s.id === id)?.name || "").split(" ")[0];
  const progName = (id: string) => refs.programs.find(p => p.id === id)?.name || "";
  const groupNames = (ids?: string[]) => (ids || []).map(id => refs.groups.find(g => g.id === id)?.name).filter(Boolean).join(", ");

  const kinds = useMemo(() => [...new Set(library.map(w => w.kind || "workshop"))].map(id => typeById(types, id)).sort((a, b) => a.order - b.order), [library, types]);
  const list = useMemo(() => {
    const t = q.trim();
    return library
      .filter(w => (!programId || w.programId === programId) && (!kind || (w.kind || "workshop") === kind) && (!t || w.name.includes(t)))
      .sort((a, b) => a.name.localeCompare(b.name, "he"));
  }, [library, q, programId, kind]);

  const pill = (on: boolean) => `h-7 px-3 rounded-full text-[13px] font-medium ${on ? "bg-[var(--btn)] text-[var(--btn-text)]" : "bg-[var(--btn-soft)] text-[var(--btn-soft-text)]"}`;
  return (
    <Dialog title="הוספה מהקטלוג" subtitle="בחרו פעילות קיימת, ואז תאריך ושעה. הכול ממולא ממנה: סוג, קבוצות, מעבירים, מרחב ומשך." onClose={onClose} wide
      footer={<>
        <button onClick={onBlank} className={btnPrimary}>+ פעילות חדשה (לא מהקטלוג)</button>
        <button onClick={onClose} className={btnGhost}>ביטול</button>
      </>}>
      <div className="relative">
        <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 opacity-40" />
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="חיפוש בקטלוג"
          className="w-full h-10 rounded-lg border border-[var(--border)] bg-[var(--surface)] pr-9 pl-3 text-sm" />
      </div>
      {refs.programs.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setProgramId("")} className={pill(!programId)}>כל התוכניות</button>
          {refs.programs.map(p => <button key={p.id} type="button" onClick={() => setProgramId(p.id)} className={pill(programId === p.id)}>{p.name}</button>)}
        </div>
      )}
      {kinds.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setKind("")} className={pill(!kind)}>כל הסוגים</button>
          {kinds.map(t => <button key={t.id} type="button" onClick={() => setKind(t.id)} className={pill(kind === t.id)}>{t.label}</button>)}
        </div>
      )}

      {loading ? <p className="text-sm opacity-60 py-6 text-center">טוען את הקטלוג…</p>
        : list.length === 0 ? <p className="text-sm opacity-60 py-6 text-center">{library.length ? "אין פעילות שמתאימה לחיפוש." : "הקטלוג ריק. אפשר ליצור פעילות חדשה."}</p>
        : (
          <ul className="max-h-[52vh] overflow-y-auto -mx-1 divide-y divide-[var(--border)]">
            {list.map(w => {
              const c = pastel(typeById(types, w.kind).hue);
              const slot = w.slots?.[0];
              const mins = slot && slot.end > slot.start ? toMin(slot.end) - toMin(slot.start) : 0;
              const room = slot?.locationId ? refs.locations.find(l => l.id === slot.locationId)?.name : "";
              const staff = (w.staffIds || []).map(staffName).filter(Boolean).join(" + ");
              return (
                <li key={w.id}>
                  <button type="button" onClick={() => onPick(w)} className="w-full text-right px-2 py-2 rounded-lg hover:bg-[var(--foreground)]/5 flex items-start gap-2">
                    <span className="mt-1 w-1.5 self-stretch rounded-full shrink-0" style={{ background: c.bar }} />
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-2 flex-wrap">
                        <b className="text-[15px]">{w.name.trim()}</b>
                        <span className="text-[11px] px-2 rounded-full" style={{ background: c.fill, color: c.ink }}>{typeById(types, w.kind).label}</span>
                      </span>
                      <span className="block text-xs opacity-65 mt-0.5">
                        {[refs.programs.length > 1 && progName(w.programId), groupNames(w.groupIds) || "כל התוכנית", staff, room, mins ? `${mins} דק׳` : "", short(w.startDate) && `אחרונה ${short(w.startDate)}`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
    </Dialog>
  );
}
