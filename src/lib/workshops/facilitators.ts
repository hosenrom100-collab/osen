import { db } from "@/lib/firebase/config";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { Person } from "./types";
import { Facilitator, facilitatorAsPerson, newFacilitatorId } from "./facilitatorsCore";

export * from "./facilitatorsCore";

/** Quick add from any picker: a name is enough, the rest can be filled later in the facilitators screen. */
export async function createFacilitator(name: string, extra: Partial<Omit<Facilitator, "id" | "name">> = {}): Promise<Person> {
  const id = newFacilitatorId();
  const clean = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined && v !== ""));
  await setDoc(doc(db, "facilitators", id), { name: name.trim(), active: true, ...clean, createdAt: serverTimestamp() });
  return facilitatorAsPerson({ id, name: name.trim(), programIds: extra.programIds });
}
