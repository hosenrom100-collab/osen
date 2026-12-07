import { db } from "@/lib/firebase/config";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { Person } from "./types";
import { Facilitator, FACILITATORS_DOC, facilitatorAsPerson, newFacilitatorId } from "./facilitatorsCore";

export * from "./facilitatorsCore";

/**
 * External facilitators are a short list, kept in one settings document (settings/facilitators, field `list`:
 * id → details). The existing rules already let managers write settings and every staff member read them,
 * so no new database rule is needed.
 */
const ref = () => doc(db, "settings", FACILITATORS_DOC);

export type StoredFacilitator = Facilitator & { phone?: string; email?: string; notes?: string; icsToken?: string };

export async function loadFacilitators(): Promise<StoredFacilitator[]> {
  const snap = await getDoc(ref());
  const list = (snap.data()?.list || {}) as Record<string, Partial<StoredFacilitator>>;
  return Object.entries(list).map(([id, x]) => ({
    id, name: x.name || "ללא שם", phone: x.phone || "", email: x.email || "", notes: x.notes || "",
    programIds: x.programIds || [], active: x.active !== false, icsToken: x.icsToken || "",
  })).sort((a, b) => a.name.localeCompare(b.name, "he"));
}

/** Creates or updates one facilitator; only the fields given change. */
export async function saveFacilitator(id: string, patch: Partial<Omit<StoredFacilitator, "id">>, isNew = false) {
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  await setDoc(ref(), { list: { [id]: { ...clean, ...(isNew ? { createdAt: serverTimestamp() } : {}) } } }, { merge: true });
}

/** Quick add from any picker: a name is enough, the rest can be filled later in the facilitators screen. */
export async function createFacilitator(name: string, extra: Partial<Omit<Facilitator, "id" | "name">> = {}): Promise<Person> {
  const id = newFacilitatorId();
  const clean = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined && v !== ""));
  await saveFacilitator(id, { name: name.trim(), active: true, ...clean }, true);
  return facilitatorAsPerson({ id, name: name.trim(), programIds: extra.programIds });
}
