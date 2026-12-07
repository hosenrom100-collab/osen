"use client";

import { useState } from "react";
import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { fieldCls } from "./Dialog";

const NEW = "__new__";

/**
 * The one space (מרחב) picker. Its last option adds a space on the spot — a name is enough —
 * so nobody has to leave the form for the spaces screen. Type, capacity and notes can be filled there later.
 */
export function SpaceSelect({ value, onChange, locations, className = fieldCls, canAdd = true, label = "מרחב" }: {
  value: string; onChange: (id: string) => void; locations: { id: string; name: string }[];
  className?: string; canAdd?: boolean; label?: string;
}) {
  const [added, setAdded] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const all = [...locations, ...added.filter(a => !locations.some(l => l.id === a.id))];

  const save = async () => {
    const n = (name || "").trim();
    if (!n || saving) return;
    const same = all.find(l => l.name.trim() === n);
    if (same) { onChange(same.id); setName(null); return; }
    setSaving(true);
    try {
      const ref = await addDoc(collection(db, "locations"), { name: n, type: "", capacity: null, notes: "", active: true, createdAt: serverTimestamp() });
      setAdded(a => [...a, { id: ref.id, name: n }]);
      onChange(ref.id);
      setName(null);
    } catch { alert("שמירת המרחב נכשלה"); } finally { setSaving(false); }
  };

  if (name !== null) return (
    <span className="flex items-center gap-1.5">
      <input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="שם המרחב החדש" aria-label="שם מרחב חדש"
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); save(); } else if (e.key === "Escape") setName(null); }}
        className={`${className} !w-auto flex-1 min-w-[8rem]`} />
      <button type="button" onClick={save} disabled={!name.trim() || saving} className="h-9 px-3 rounded-lg text-sm font-semibold bg-[var(--btn)] text-[var(--btn-text)] disabled:opacity-50 shrink-0">{saving ? "…" : "הוספה"}</button>
      <button type="button" onClick={() => setName(null)} aria-label="ביטול" className="h-9 px-2 rounded-lg text-sm hover:bg-[var(--foreground)]/5 shrink-0">✕</button>
    </span>
  );
  return (
    <select aria-label={label} className={className} value={value} onChange={e => (e.target.value === NEW ? setName("") : onChange(e.target.value))}>
      <option value="">ללא מרחב</option>
      {all.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
      {value && !all.some(l => l.id === value) && <option value={value}>(מרחב בארכיון)</option>}
      {canAdd && <option value={NEW}>+ מרחב חדש…</option>}
    </select>
  );
}
