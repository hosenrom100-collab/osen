import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FoodDuty, dutyQueue, dutyUnits, foodCandidates, foodLines, foodText, joinNames, onDuty, outOfTurn, pruneSwaps, servedIn, turnText, weekOf,
} from "../src/lib/workshops/foodDuty";
import type { PatientLite } from "../src/lib/workshops/data";
import type { Group, Program, Session } from "../src/lib/workshops/types";

const W1 = "2026-10-04", W2 = "2026-10-11", W3 = "2026-10-18"; // Sundays
const MON = "2026-10-19", TUE = "2026-10-20", THU = "2026-10-22";
const program: Program = { id: "prog", name: "חרבות ברזל", activeDays: [1, 2, 3] };
const groups: Group[] = [{ id: "g1", name: "קבוצה א", programId: "prog" }, { id: "g2", name: "קבוצה ב", programId: "prog" }];
const person = (id: string, firstName: string, over: Partial<PatientLite> = {}): PatientLite =>
  ({ id, firstName, lastName: "כהן", programIds: ["prog"], groupIds: ["g1"], ...over });
const people = [person("a", "אבי"), person("b", "בני"), person("c", "גל"), person("d", "דני")];
const duty = (weekStart: string, patientIds: string[], swaps: FoodDuty["swaps"] = {}, groupId = "g1"): FoodDuty => ({ groupId, programId: "prog", weekStart, patientIds, swaps });
const ids = (q: ReturnType<typeof dutyQueue>) => q.map(t => t.patient.id);

test("the week starts on Sunday", () => {
  assert.equal(weekOf(MON), W3);
  assert.equal(weekOf(W3), W3);
});

test("every week two others, until everyone had a turn", () => {
  const history: FoodDuty[] = [];
  const pairs = ["2026-10-04", "2026-10-11", "2026-10-18", "2026-10-25"].map(w => {
    const pair = ids(dutyQueue(people, history, w)).slice(0, 2);
    history.push(duty(w, pair));
    return pair.join("");
  });
  assert.deepEqual(pairs, ["ab", "cd", "ab", "cd"]);
});

test("a newcomer goes first once, not week after week", () => {
  const history = [duty(W1, ["a", "b"]), duty(W2, ["c", "d"])];
  const all = [...people, person("n", "נועה")];
  assert.equal(ids(dutyQueue(all, history, W3))[0], "n");
  history.push(duty(W3, ["n", "a"]));
  assert.deepEqual(ids(dutyQueue(all, history, "2026-10-25")).slice(0, 2), ["b", "c"]);
});

test("a stand-in gets the credit; whoever was replaced keeps their place", () => {
  const d = duty(W2, ["a", "b"], { "2026-10-12": { a: "c" } });
  assert.deepEqual(servedIn(d).sort(), ["b", "c"]);
  assert.deepEqual(ids(dutyQueue(people, [d], W3)), ["a", "d", "b", "c"]);
  assert.deepEqual(onDuty(d, "2026-10-12").map(x => x.id), ["c", "b"]);
  assert.deepEqual(onDuty(d, "2026-10-13").map(x => x.id), ["a", "b"]); // that day only
});

test("the week being edited, and later ones, do not count as history", () => {
  assert.equal(dutyQueue(people, [duty(W3, ["a"])], W3)[0].times, 0);
});

test("a reminder when someone is picked ahead of a person who waited longer", () => {
  const queue = dutyQueue(people, [duty(W2, ["a", "b"])], W3);
  assert.deepEqual(outOfTurn(["a", "c"], queue).map(x => [x.turn.patient.id, x.next.patient.id]), [["a", "d"]]);
  assert.deepEqual(outOfTurn(["c", "d"], queue), []);
  assert.deepEqual(outOfTurn(["d"], queue), []); // never served: nothing to remind about
});

test("text of the last turn", () => {
  const [p] = people;
  assert.equal(turnText({ patient: p, times: 0 }, W3), "עוד לא בתורנות");
  assert.equal(turnText({ patient: p, times: 1, last: W2 }, W3), "בשבוע שעבר · פעם אחת בסך הכול");
  assert.equal(turnText({ patient: p, times: 2, last: W1 }, W3), "לפני שבועיים · פעמיים בסך הכול");
  assert.equal(turnText({ patient: p, times: 3, last: "2026-10-18" }, "2026-11-08"), "לפני 3 שבועות · 3 פעמים בסך הכול"); // across the clock change
});

test("only the group's own participants, during their stay", () => {
  const [g1] = dutyUnits([program], groups);
  const list = [person("a", "אבי"), person("x", "אחר", { groupIds: ["g2"] }), person("l", "עזב", { endDate: "2026-10-17" }), person("n", "חדש", { startDate: TUE })];
  assert.deepEqual(foodCandidates(g1, list, W3, "2026-10-24", "2026-10-15").map(p => p.id), ["a", "n"]);
  assert.deepEqual(foodCandidates(g1, list, MON, MON, "2026-10-15").map(p => p.id), ["a"]);
});

test("still active after the end date: stayed on, so still in line", () => {
  const [g1] = dutyUnits([program], groups);
  const list = [person("l", "נשאר", { endDate: "2026-10-17" })];
  assert.deepEqual(foodCandidates(g1, list, MON, MON, MON).map(p => p.id), ["l"]);
});

test("a program without groups is one rota; labels only when needed", () => {
  assert.deepEqual(dutyUnits([program], []).map(u => [u.id, u.isGroup, u.label]), [["prog", false, ""]]);
  assert.deepEqual(dutyUnits([program], groups).map(u => u.label), ["קבוצה א", "קבוצה ב"]);
  assert.deepEqual(dutyUnits([program], groups, ["g2"]).map(u => [u.id, u.label]), [["g2", ""]]);
});

test("each group shows its own names, on the program's days only", () => {
  const units = dutyUnits([program], groups);
  const list = [...people, person("x", "רון", { groupIds: ["g2"] })];
  const duties = [duty(W3, ["a", "b"], { [TUE]: { a: "c" } }), duty(W3, ["x"], {}, "g2"), duty(W2, ["d"])];
  const on = (date: string, closures = [] as { id: string; date: string; programIds: string[]; reason: string }[]) => foodLines(units, date, duties, list, closures, []).map(foodText);
  assert.deepEqual(on(MON), ["תורני האוכל (קבוצה א): אבי ובני", "תורני האוכל (קבוצה ב): רון"]);
  assert.deepEqual(on(TUE)[0], "תורני האוכל (קבוצה א): בני וגל");
  assert.deepEqual(on(THU), []);
  assert.deepEqual(on(MON, [{ id: "c", date: MON, programIds: ["prog"], reason: "חג" }]), []);
});

test("a group with nobody set is listed only when asked for; no fixed days means days with activity", () => {
  const units = dutyUnits([program], groups);
  assert.equal(foodLines(units, MON, [], people, [], []).length, 0);
  assert.equal(foodLines(units, MON, [], people, [], [], true).length, 2);
  const open = dutyUnits([{ ...program, activeDays: [] }], groups, ["g1"]);
  const session = { date: THU, programId: "prog", kind: "normal" } as Session;
  assert.equal(foodLines(open, THU, [duty(W3, ["a"])], people, [], [session]).length, 1);
  assert.equal(foodLines(open, MON, [duty(W3, ["a"])], people, [], [session]).length, 0);
});

test("changing the week's pair drops replacements that no longer fit", () => {
  assert.deepEqual(pruneSwaps({ [MON]: { a: "c", b: "d" }, [TUE]: { a: "c" } }, ["b", "e"]), { [MON]: { b: "d" } });
  assert.deepEqual(pruneSwaps({ [MON]: { a: "c" } }, ["a", "c"]), {});
});

test("names read naturally", () => {
  assert.equal(joinNames(["דני"]), "דני");
  assert.equal(joinNames(["דני", "יוסי"]), "דני ויוסי");
  assert.equal(joinNames(["דני", "Alex"]), "דני ו-Alex");
});
