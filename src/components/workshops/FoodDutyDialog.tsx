"use client";

import { useEffect, useState } from "react";
import { addDays, parseISO } from "date-fns";
import { Dialog, btnGhost, btnPrimary, labelCls } from "./Dialog";
import { FoodDutyHelp } from "./FoodDutyHelp";
import type { PatientLite } from "@/lib/workshops/data";
import { shortDate, toISO } from "@/lib/workshops/dates";
import { DutyUnit, FOOD_TEAM, FoodDuty, dutyQueue, foodCandidates, outOfTurn, turnText } from "@/lib/workshops/foodDuty";
import { loadGroupDuties, saveWeek } from "@/lib/workshops/foodDutyData";

/** Picks a group's food duty for one week, with the line and each person's last turn. Open to all staff. */
export function FoodDutyDialog({ unit, weekStart, patients, userId, onClose, onSaved }: {
  unit: DutyUnit; weekStart: string; patients: PatientLite[]; userId?: string; onClose: () => void; onSaved: () => void;
}) {
  const weekEnd = toISO(addDays(parseISO(weekStart), 6));
  const [history, setHistory] = useState<FoodDuty[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const people = foodCandidates(unit, patients, weekStart, weekEnd);
  const saved = history?.find(d => d.weekStart === weekStart);

  useEffect(() => {
    let on = true;
    loadGroupDuties(unit.id).then(list => {
      if (!on) return;
      const now = list.find(d => d.weekStart === weekStart);
      // Only people still in the group: someone who left cannot be unticked, so they must not be kept silently.
      const kept = now?.patientIds.filter(id => people.some(p => p.id === id));
      setPicked(kept?.length ? kept : dutyQueue(people, list, weekStart).slice(0, FOOD_TEAM).map(t => t.patient.id));
      setHistory(list);
    }).catch(() => { if (on) setError("הטעינה נכשלה. סגרו ונסו שוב."); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loaded once per open; the list of people does not change meanwhile
  }, [unit.id, weekStart]);

  const queue = history ? dutyQueue(people, history, weekStart) : [];
  const toggle = (id: string) => setPicked(l => (l.includes(id) ? l.filter(x => x !== id) : [...l, id]));
  const save = async () => {
    setSaving(true); setError("");
    try { await saveWeek({ groupId: unit.id, programId: unit.programId, weekStart }, picked, saved?.swaps, userId); onSaved(); }
    catch { setError("השמירה נכשלה. נסו שוב."); setSaving(false); }
  };

  return (
    <Dialog title="תורני אוכל" subtitle={`${unit.name} · שבוע ${shortDate(weekStart)}–${shortDate(weekEnd)}`} onClose={onClose}
      footer={<>
        <button onClick={save} disabled={saving || !history || (!picked.length && !saved)} className={btnPrimary}>{saving ? "שומר…" : picked.length || !saved ? "שמירה" : "ניקוי התורנות"}</button>
        <button onClick={onClose} className={btnGhost}>ביטול</button>
      </>}>
      <div>
        <FoodDutyHelp><p className={`${labelCls} !mb-0`}>לפי התור, הבא בתור ראשון (נבחרו {picked.length})</p></FoodDutyHelp>
        {!history && !error && <p className="text-sm text-[var(--foreground)]/60 py-3">טוען…</p>}
        {history && queue.length === 0 && <p className="text-sm text-[var(--foreground)]/60 py-3">אין משתתפים פעילים בקבוצה בשבוע הזה.</p>}
        <ul className="mt-1">
          {queue.map(t => (
            <li key={t.patient.id}>
              <label className="flex items-center gap-2.5 px-2 py-2.5 rounded-md text-sm cursor-pointer hover:bg-[var(--foreground)]/5">
                <input type="checkbox" checked={picked.includes(t.patient.id)} onChange={() => toggle(t.patient.id)} />
                <span className="flex-1 min-w-0 font-semibold">{`${t.patient.firstName} ${t.patient.lastName}`.trim()}</span>
                <span className="text-xs text-[var(--foreground)]/60">{turnText(t, weekStart)}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
      <div aria-live="polite" className="space-y-2">
        {outOfTurn(picked, queue).map(({ turn, next }) => (
          <p key={turn.patient.id} className="text-sm rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2">
            <b>{turn.patient.firstName}</b> כבר בסבב: {turnText(turn, weekStart)}. הבא בתור: <b>{next.patient.firstName} {next.patient.lastName}</b>.
          </p>
        ))}
        {history && picked.length > 0 && picked.length !== FOOD_TEAM && queue.length >= FOOD_TEAM && (
          <p className="text-xs text-[var(--foreground)]/60">בדרך כלל בוחרים {FOOD_TEAM} תורנים לשבוע.</p>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-[#b42318]">{error}</p>}
    </Dialog>
  );
}
