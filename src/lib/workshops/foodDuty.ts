import type { PatientLite } from "./data";
import { dayOf, toISO, weekStartOf } from "./dates";
import { firstNames } from "./people";
import type { Closure, Group, Program, Session } from "./types";
import { parseISO } from "date-fns";

/** How many people are on food duty in a group each week. */
export const FOOD_TEAM = 2;

/**
 * Food duty of one group for one week. Doc id = `${groupId}_${weekStart}` in `food_duties`.
 * A program without groups is its own group: groupId holds the program id.
 */
export interface FoodDuty {
  groupId: string;
  programId: string;
  weekStart: string; // the Sunday
  patientIds: string[];
  /** Single-day replacements: date → (who is out → who stands in). */
  swaps?: Record<string, Record<string, string>>;
}

/** Whoever shares a duty rota: a group, or a whole program that has no groups. */
export interface DutyUnit { id: string; programId: string; isGroup: boolean; name: string; label: string; activeDays: number[] }

export const weekOf = (date: string) => toISO(weekStartOf(parseISO(date)));
export const foodDutyId = (groupId: string, weekStart: string) => `${groupId}_${weekStart}`;

/** The rotas of the programs shown. `label` tells them apart, and is empty when there is only one. */
export function dutyUnits(programs: Program[], groups: Group[], groupIds: string[] = []): DutyUnit[] {
  const all = programs.flatMap((p): Omit<DutyUnit, "label">[] => {
    const own = groups.filter(g => g.programId === p.id);
    const activeDays = p.activeDays.map(Number);
    if (!own.length) return [{ id: p.id, programId: p.id, isGroup: false, name: p.name, activeDays }];
    return own.filter(g => !groupIds.length || groupIds.includes(g.id))
      .map(g => ({ id: g.id, programId: p.id, isGroup: true, name: `${p.name} · ${g.name}`, activeDays }));
  });
  return all.map(u => ({
    ...u,
    label: all.length === 1 ? "" : programs.length === 1 ? groups.find(g => g.id === u.id)?.name || u.name : u.name,
  }));
}

/**
 * Who can be on duty: the unit's active participants whose stay touches the given dates. An end date that has already
 * passed is ignored: whoever is still active has stayed on, and the date just was not extended yet.
 */
export const foodCandidates = (unit: Pick<DutyUnit, "id" | "isGroup">, patients: PatientLite[], from: string, to: string, today = toISO(new Date())) =>
  patients.filter(p => (unit.isGroup ? p.groupIds : p.programIds).includes(unit.id) &&
    (!p.startDate || p.startDate <= to) && (!p.endDate || p.endDate >= from || p.endDate < today));

/** Who is on duty on a date: `baseId` was picked for the week, `id` actually serves (differs when replaced that day). */
export const onDuty = (duty: FoodDuty | undefined, date: string) =>
  (duty?.patientIds || []).map(baseId => ({ baseId, id: duty?.swaps?.[date]?.[baseId] || baseId }));

/** Whose turn a week counts for: a stand-in gets the credit, and whoever was replaced keeps their place in line. */
export function servedIn(duty: FoodDuty): string[] {
  const swaps = Object.values(duty.swaps || {});
  const out = new Set(swaps.flatMap(s => Object.keys(s)));
  return [...new Set([...duty.patientIds.filter(id => !out.has(id)), ...swaps.flatMap(s => Object.values(s))])];
}

export interface Turn { patient: PatientLite; times: number; last?: string }

const fullName = (p: PatientLite) => `${p.firstName} ${p.lastName}`.trim();

/**
 * The line, next first: whoever never served, then whoever served longest ago. Ordering by "longest ago"
 * rather than by the total keeps a newcomer from being picked week after week until they catch up.
 */
export function dutyQueue(candidates: PatientLite[], history: FoodDuty[], weekStart: string): Turn[] {
  const past = history.filter(d => d.weekStart < weekStart);
  return candidates.map(patient => {
    const weeks = past.filter(d => servedIn(d).includes(patient.id)).map(d => d.weekStart).sort();
    return { patient, times: weeks.length, last: weeks[weeks.length - 1] };
  }).sort((a, b) => (a.last || "").localeCompare(b.last || "") || a.times - b.times || fullName(a.patient).localeCompare(fullName(b.patient), "he"));
}

const timesText = (n: number) => (n === 1 ? "פעם אחת" : n === 2 ? "פעמיים" : `${n} פעמים`);

/** "עוד לא בתורנות", or when the last turn was and how many there were. */
export function turnText(t: Turn, weekStart: string): string {
  if (!t.last) return "עוד לא בתורנות";
  const weeks = Math.round((parseISO(weekStart).getTime() - parseISO(t.last).getTime()) / (7 * 864e5));
  return `${weeks === 1 ? "בשבוע שעבר" : weeks === 2 ? "לפני שבועיים" : `לפני ${weeks} שבועות`} · ${timesText(t.times)} בסך הכול`;
}

/** People picked although they already had a turn and someone else has waited longer. */
export function outOfTurn(picked: string[], queue: Turn[]): { turn: Turn; next: Turn }[] {
  const next = queue.find(t => !picked.includes(t.patient.id));
  if (!next) return [];
  return queue.filter(t => picked.includes(t.patient.id) && t.last && t.last > (next.last || "")).map(turn => ({ turn, next }));
}

/** Drops replacements that no longer make sense after the week's pair changed. */
export function pruneSwaps(swaps: FoodDuty["swaps"], patientIds: string[]): NonNullable<FoodDuty["swaps"]> {
  return Object.fromEntries(Object.entries(swaps || {})
    .map(([date, m]) => [date, Object.fromEntries(Object.entries(m).filter(([out, sub]) => patientIds.includes(out) && !patientIds.includes(sub)))] as const)
    .filter(([, m]) => Object.keys(m).length));
}

/** "דני", "דני ויוסי", "דני, יוסי ומשה" */
export const joinNames = (names: string[]) => {
  if (names.length < 2) return names[0] || "";
  const last = names[names.length - 1];
  return `${names.slice(0, -1).join(", ")} ${/^[א-ת]/.test(last) ? "ו" : "ו-"}${last}`;
};

export interface FoodLine { unitId: string; label: string; names: string[] }

/** The food duty to show on a day, one line per group active that day. Groups with nobody set are left out unless `withMissing`. */
export function foodLines(units: DutyUnit[], date: string, duties: FoodDuty[], patients: PatientLite[], closures: Closure[], daySessions: Session[], withMissing = false): FoodLine[] {
  return units.filter(u => {
    if (closures.some(c => c.date === date && (!c.programIds.length || c.programIds.includes(u.programId)))) return false;
    return u.activeDays.length ? u.activeDays.includes(dayOf(date)) : daySessions.some(s => s.date === date && s.programId === u.programId && s.kind !== "cancelled");
  }).map(u => {
    const ids = onDuty(duties.find(d => d.groupId === u.id && d.weekStart === weekOf(date)), date).map(x => x.id);
    return { unitId: u.id, label: u.label, names: firstNames(patients.filter(p => ids.includes(p.id))) };
  }).filter(l => l.names.length > 0 || withMissing);
}

export const foodText = (l: Pick<FoodLine, "label" | "names">) => `תורני האוכל${l.label ? ` (${l.label})` : ""}: ${joinNames(l.names)}`;

export const FOOD_NOTE = "לא מגיעים? עדכנו בקבוצה מראש ובקשו ממישהו להתחלף איתכם 🙏";
