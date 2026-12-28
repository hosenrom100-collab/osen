import { db } from "@/lib/firebase/config";
import { collection, deleteDoc, deleteField, doc, getDocs, query, serverTimestamp, setDoc, where } from "firebase/firestore";
import { FoodDuty, foodDutyId, pruneSwaps } from "./foodDuty";

type Key = Pick<FoodDuty, "groupId" | "programId" | "weekStart">;
const refOf = (k: Key) => doc(db, "food_duties", foodDutyId(k.groupId, k.weekStart));

/** Every week of one group: the week on screen, and the history the rotation is worked out from. */
export async function loadGroupDuties(groupId: string): Promise<FoodDuty[]> {
  const snap = await getDocs(query(collection(db, "food_duties"), where("groupId", "==", groupId)));
  return snap.docs.map(d => d.data() as FoodDuty);
}

/** All groups' duties for the weeks from `fromWeek` up to a date. */
export async function loadDuties(fromWeek: string, to: string): Promise<FoodDuty[]> {
  const snap = await getDocs(query(collection(db, "food_duties"), where("weekStart", ">=", fromWeek), where("weekStart", "<=", to)));
  return snap.docs.map(d => d.data() as FoodDuty);
}

/** Sets who is on duty for the week; nobody picked clears it. */
export async function saveWeek(k: Key, patientIds: string[], swaps: FoodDuty["swaps"], uid?: string) {
  if (!patientIds.length) return deleteDoc(refOf(k));
  return setDoc(refOf(k), { groupId: k.groupId, programId: k.programId, weekStart: k.weekStart, patientIds, swaps: pruneSwaps(swaps, patientIds), updatedAt: serverTimestamp(), updatedBy: uid || null });
}

/** Replaces one person for one day; without `subId`, takes the replacement back. */
export const saveSwap = (k: Key, date: string, outId: string, subId: string | null, uid?: string) =>
  setDoc(refOf(k), { swaps: { [date]: { [outId]: subId ?? deleteField() } }, updatedAt: serverTimestamp(), updatedBy: uid || null }, { merge: true });
