"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { doc, getDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { Dialog, btnPrimary, btnGhost } from "./Dialog";
import { WorkshopForm, WorkshopPatient, loadWorkshopPatients, workshopValid } from "./WorkshopForm";
import { Refs } from "@/lib/workshops/data";
import { ActivityType } from "@/lib/workshops/activityTypes";
import { Workshop } from "@/lib/workshops/types";
import { rememberBack } from "@/lib/workshops/back";

/**
 * Edit the whole workshop without leaving the calendar: the same form as the workshop page, in the side panel.
 * Changes apply to every session of the series; one-session changes stay in the session panel.
 */
export function WorkshopPanel({ id, refs, types, workshops, onClose, onSaved }: {
  id: string; refs: Refs; types: ActivityType[]; workshops: Workshop[]; onClose: () => void; onSaved: () => void;
}) {
  const [saved, setSaved] = useState<Workshop | null>(null);
  const [form, setForm] = useState<Workshop | null>(null);
  const [patients, setPatients] = useState<WorkshopPatient[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    Promise.all([getDoc(doc(db, "workshops", id)), loadWorkshopPatients().catch(() => [])]).then(([snap, pts]) => {
      if (!live) return;
      if (!snap.exists()) { setError("הסדנה לא נמצאה"); return; }
      const w = { id: snap.id, ...snap.data() } as Workshop;
      w.slots ||= []; w.staffIds ||= []; w.participantIds ||= []; w.groupIds ||= [];
      setSaved(w); setForm(w); setPatients(pts);
    }).catch(() => { if (live) setError("הטעינה נכשלה"); });
    return () => { live = false; };
  }, [id]);

  const dirty = !!form && JSON.stringify(form) !== JSON.stringify(saved);
  const close = () => { if (!dirty || confirm("לסגור בלי לשמור את השינויים?")) onClose(); };
  const save = async () => {
    if (!form || !workshopValid(form)) return;
    setSaving(true);
    try {
      const data: Partial<Workshop> = JSON.parse(JSON.stringify(form)); // drops undefined fields, which Firestore rejects
      delete data.id;
      await updateDoc(doc(db, "workshops", id), { ...data, updatedAt: serverTimestamp() });
      onSaved();
    } catch { setError("השמירה נכשלה"); setSaving(false); }
  };

  return (
    <Dialog title={form ? `כל הסדנה: ${form.name}` : "כל הסדנה"} subtitle="שינוי כאן חל על כל המפגשים של הסדנה, בכל השבועות." onClose={close} wide side
      footer={<>
        <button onClick={save} disabled={!form || !dirty || saving || !workshopValid(form)} className={btnPrimary}>{saving ? "שומר…" : "שמור"}</button>
        <button onClick={close} className={btnGhost}>ביטול</button>
        <Link href={`/admin/workshops/${id}`} onClick={rememberBack} className="mr-auto text-sm text-[var(--foreground)]/60 underline">נוכחות וסיכומים ←</Link>
      </>}>
      {error && <p className="text-sm text-rose-600">{error}</p>}
      {!form && !error && <p className="text-sm text-[var(--foreground)]/50 py-8 text-center">טוען…</p>}
      {form && <WorkshopForm form={form} set={patch => setForm(f => (f ? { ...f, ...patch } : f))} refs={refs} types={types} patients={patients} others={workshops.filter(w => w.status === "active")} />}
    </Dialog>
  );
}
