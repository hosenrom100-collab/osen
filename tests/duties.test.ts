import { test } from "node:test";
import assert from "node:assert/strict";
import { DailyDuty, dutyIdFor, dutyInstructor, instructorCandidates, instructorsLine } from "../src/lib/workshops/duties";
import type { Person, Program } from "../src/lib/workshops/types";

const MON = "2026-10-19"; // a Monday
const program: Program = { id: "prog1", name: "חוסן", activeDays: [0, 1, 2, 3, 4] };
const other: Program = { ...program, id: "prog2", name: "אחר" };

test("one duty document per program per day", () => {
  assert.equal(dutyIdFor("prog1", MON), "prog1_2026-10-19");
});

const staff: Person[] = [
  { id: "s1", name: "רותם לוי", roles: ["instructor"] },
  { id: "s2", name: "נועה בר", roles: ["social_worker"] },
  { id: "s3", name: "עידו גל", roles: ["manager", "instructor"] },
];
const withInstructor = (programId: string, date: string, instructorId: string): DailyDuty => ({ id: dutyIdFor(programId, date), programId, date, instructorId });

test("only staff with the instructor role can be the duty instructor", () => {
  assert.deepEqual(instructorCandidates(staff).map(p => p.id), ["s1", "s3"]);
});

test("the duty instructor is per program per day", () => {
  const duties = [withInstructor("prog1", MON, "s1"), withInstructor("prog2", MON, "s3")];
  assert.equal(dutyInstructor("prog1", MON, duties, staff), "רותם לוי");
  assert.equal(dutyInstructor("prog2", MON, duties, staff), "עידו גל");
  assert.equal(dutyInstructor("prog1", "2026-10-20", duties, staff), "");
  assert.equal(dutyInstructor("prog1", MON, [withInstructor("prog1", MON, "left")], staff), ""); // no longer on the staff list
});

test("one line for the programs shown: the program is named only when there are several", () => {
  const duties = [withInstructor("prog1", MON, "s1"), withInstructor("prog2", MON, "s3")];
  assert.equal(instructorsLine([program], MON, duties, staff), "מדריך תורן: רותם לוי");
  assert.equal(instructorsLine([program, other], MON, duties, staff), "מדריך תורן: רותם לוי (חוסן), עידו גל (אחר)");
  assert.equal(instructorsLine([program, other], MON, [duties[0]], staff), "מדריך תורן: רותם לוי (חוסן)");
  assert.equal(instructorsLine([program], "2026-10-20", duties, staff), undefined);
});
