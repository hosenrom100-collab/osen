import { Person } from "./types";

/** The duty instructor of one program on one day. Doc id = `${programId}_${date}` in `daily_duties`. Participants' food duty is per group per week: see foodDuty.ts. */
export interface DailyDuty {
  id: string;
  programId: string;
  date: string;
  instructorId?: string;  // the duty instructor: a staff member with the instructor role
}

export const dutyIdFor = (programId: string, date: string) => `${programId}_${date}`;

const dutyOf = (programId: string, date: string, duties: DailyDuty[]) => duties.find(d => d.programId === programId && d.date === date);

/** Staff who can be the duty instructor: those with the instructor role. */
export const instructorCandidates = (staff: Person[]) => staff.filter(p => p.roles?.includes("instructor"));

/** Name of a program's duty instructor on a date; empty when none is set or they are no longer on the staff list. */
export const dutyInstructor = (programId: string, date: string, duties: DailyDuty[], staff: Person[]) =>
  staff.find(p => p.id === dutyOf(programId, date, duties)?.instructorId)?.name || "";

export const instructorText = (name: string) => `מדריך תורן: ${name}`;

/** One line naming the duty instructor of each program shown; the program is named only when several are shown. */
export function instructorsLine(programs: { id: string; name: string }[], date: string, duties: DailyDuty[], staff: Person[]): string | undefined {
  const list = programs.map(p => ({ program: p.name, name: dutyInstructor(p.id, date, duties, staff) })).filter(x => x.name);
  if (!list.length) return undefined;
  return instructorText(programs.length === 1 ? list[0].name : list.map(x => `${x.name} (${x.program})`).join(", "));
}
