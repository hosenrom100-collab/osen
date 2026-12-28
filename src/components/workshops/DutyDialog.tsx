"use client";

import { useState } from "react";
import { db } from "@/lib/firebase/config";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { Dialog, btnPrimary, btnGhost, fieldCls, labelCls } from "./Dialog";
import { DailyDuty, dutyIdFor, instructorCandidates } from "@/lib/workshops/duties";
import { DAY_FULL, Person } from "@/lib/workshops/types";
import { dayOf, shortDate } from "@/lib/workshops/dates";

/** Sets a program's duty instructor for one day; opened from the calendar menu. */
export function DutyDialog({ programId, date, programName, accent, staff, duties, userId, onClose, onSaved, onSettings }: {
  programId: string; date: string; programName: string; accent?: number;
  staff: Person[]; duties: DailyDuty[]; userId?: string;
  onClose: () => void; onSaved: () => void; onSettings: () => void;
}) {
  const id = dutyIdFor(programId, date);
  const saved = duties.find(d => d.id === id);
  const [instructorId, setInstructorId] = useState(() => saved?.instructorId || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const instructors = instructorCandidates(staff);

  const save = async () => {
    setSaving(true); setError("");
    try {
      // Merge: older documents also hold that day's breakfast duty, which is kept as a record.
      if (saved || instructorId) await setDoc(doc(db, "daily_duties", id), { programId, date, instructorId: instructorId || null, updatedAt: serverTimestamp(), updatedBy: userId || null }, { merge: true });
      onSaved();
    } catch { setError("השמירה נכשלה. נסה שוב."); setSaving(false); }
  };

  return (
    <Dialog title="מדריך תורן ליום" subtitle={`${programName} · יום ${DAY_FULL[dayOf(date)]} ${shortDate(date)}`} accent={accent} onClose={onClose}
      footer={<>
        <button onClick={save} disabled={saving} className={btnPrimary}>{saving ? "שומר…" : "שמירה"}</button>
        <button onClick={onClose} className={btnGhost}>ביטול</button>
        <button onClick={onSettings} className="mr-auto text-xs underline text-[var(--foreground)]/60">הגדרות לוז</button>
      </>}>
      <div>
        <label className={labelCls} htmlFor="duty-instructor">מדריך תורן</label>
        <select id="duty-instructor" className={fieldCls} value={instructorId} onChange={e => setInstructorId(e.target.value)}>
          <option value="">ללא</option>
          {instructors.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          {instructorId && !instructors.some(p => p.id === instructorId) && <option value={instructorId}>(לא ברשימת המדריכים)</option>}
        </select>
        {instructors.length === 0 && <p className="text-xs text-[var(--foreground)]/55 mt-1">אין אנשי צוות בתפקיד מדריך/ה.</p>}
      </div>
      <p className="text-xs text-[var(--foreground)]/55">המדריך התורן יופיע ביומן, בלוז של מסך הבית ובלוז לשיתוף.</p>
      {error && <p role="alert" className="text-sm text-[#b42318]">{error}</p>}
    </Dialog>
  );
}
