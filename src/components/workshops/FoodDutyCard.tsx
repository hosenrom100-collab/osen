"use client";

import { useCallback, useEffect, useState } from "react";
import { addDays, parseISO } from "date-fns";
import { btnGhost, btnPrimary, fieldCls } from "./Dialog";
import { FoodDutyDialog } from "./FoodDutyDialog";
import { FoodDutyHelp } from "./FoodDutyHelp";
import type { PatientLite } from "@/lib/workshops/data";
import { toISO } from "@/lib/workshops/dates";
import { DutyUnit, FOOD_TEAM, FoodDuty, dutyQueue, foodCandidates, joinNames, onDuty, weekOf } from "@/lib/workshops/foodDuty";
import { loadGroupDuties, saveSwap, saveWeek } from "@/lib/workshops/foodDutyData";
import { firstNames } from "@/lib/workshops/people";

/** Food duty on the attendance screen: approve the next in line, change them, or stand in for someone marked absent. */
export function FoodDutyCard({ unit, date, patients, absentIds, userId }: {
  unit: DutyUnit; date: string; patients: PatientLite[]; absentIds: string[]; userId?: string;
}) {
  const weekStart = weekOf(date);
  const [history, setHistory] = useState<FoodDuty[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [subs, setSubs] = useState<Record<string, string>>({}); // stand-in chosen per person, before saving

  const load = useCallback(() => loadGroupDuties(unit.id).then(l => { setHistory(l); setError(""); })
    .catch(() => setError("תורני האוכל לא נטענו. רעננו את הדף.")), [unit.id]);
  useEffect(() => { load(); }, [load]);

  const key = { groupId: unit.id, programId: unit.programId, weekStart };
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await work(); await load(); } catch { setError("העדכון לא נשמר. נסו שוב."); }
    setBusy(false);
  };

  const nameOf = (id: string) => patients.find(p => p.id === id)?.firstName || "";
  const duty = history?.find(d => d.weekStart === weekStart);
  const week = foodCandidates(unit, patients, weekStart, toISO(addDays(parseISO(weekStart), 6)));
  const serving = onDuty(duty, date).filter(x => patients.some(p => p.id === x.id));
  const names = joinNames(firstNames(patients.filter(p => serving.some(x => x.id === p.id))));
  const proposal = dutyQueue(week, history || [], weekStart).filter(t => !absentIds.includes(t.patient.id)).slice(0, FOOD_TEAM).map(t => t.patient);
  // Who can stand in today: here, and not already on duty this week.
  const standIns = dutyQueue(foodCandidates(unit, patients, date, date), history || [], weekStart)
    .map(t => t.patient).filter(p => !absentIds.includes(p.id) && !serving.some(x => x.id === p.id) && !duty?.patientIds.includes(p.id));
  const missing = serving.filter(x => absentIds.includes(x.id));
  const replaced = serving.filter(x => x.id !== x.baseId);

  if (!history && !error) return <div className="h-20 rounded-xl bg-[var(--foreground)]/[0.04] animate-pulse" aria-hidden />;
  return (
    <section aria-label="תורני אוכל" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2.5 text-sm">
      <FoodDutyHelp>
        {names
          ? <p>🍽️ תורני האוכל השבוע: <b className="text-base">{names}</b></p>
          : <p>🍽️ {history ? <>עוד לא נקבעו תורני אוכל לשבוע הזה.{proposal.length > 0 && <> הבאים בתור: <b className="text-base">{joinNames(firstNames(proposal))}</b></>}</> : "תורני אוכל"}</p>}
      </FoodDutyHelp>

      {history && (
        <div className="flex gap-2">
          {!names && proposal.length > 0 && <button disabled={busy} onClick={() => run(() => saveWeek(key, proposal.map(p => p.id), {}, userId))} className={btnPrimary}>אישור</button>}
          {week.length > 0 && <button disabled={busy} onClick={() => setPicking(true)} className={btnGhost}>{names ? "החלפה" : "בחירה אחרת"}</button>}
        </div>
      )}

      {missing.map((x, i) => {
        const sub = standIns.some(p => p.id === subs[x.baseId]) ? subs[x.baseId] : standIns[i]?.id;
        return (
          <div key={x.baseId} className="border-t border-amber-500/30 pt-2.5 space-y-1.5">
            <p><b>{nameOf(x.id)}</b> סומן/ה כנעדר/ת. {sub ? "מי מחליף היום?" : "אין כרגע מי שיחליף."}</p>
            {sub && (
              <div className="flex gap-2">
                <select aria-label={`מחליף עבור ${nameOf(x.id)}`} value={sub} onChange={e => setSubs(s => ({ ...s, [x.baseId]: e.target.value }))} className={`${fieldCls} flex-1 min-w-0`}>
                  {standIns.map(p => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`.trim()}</option>)}
                </select>
                <button disabled={busy} onClick={() => run(() => saveSwap(key, date, x.baseId, sub, userId))} className={`${btnPrimary} shrink-0`}>החלפה להיום</button>
              </div>
            )}
          </div>
        );
      })}
      {replaced.map(x => (
        <p key={x.baseId} className="text-xs text-[var(--foreground)]/70">
          היום {nameOf(x.id)} במקום {nameOf(x.baseId) || "תורן שעזב"}.{" "}
          <button disabled={busy} onClick={() => run(() => saveSwap(key, date, x.baseId, null, userId))} className="underline p-1">ביטול ההחלפה</button>
        </p>
      ))}
      {error && <p role="alert" className="text-xs font-bold text-[#b42318]">{error}</p>}
      {picking && <FoodDutyDialog unit={unit} weekStart={weekStart} patients={patients} userId={userId} onClose={() => setPicking(false)} onSaved={() => { setPicking(false); load(); }} />}
    </section>
  );
}
