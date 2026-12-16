import { test } from "node:test";
import assert from "node:assert/strict";
import { hm, rowsOf } from "../src/lib/workshops/boardRows";
import { isExternalId, facilitatorAsPerson, newFacilitatorId } from "../src/lib/workshops/facilitatorsCore";
import type { Session } from "../src/lib/workshops/types";

const s = (id: string, start: string, end: string) => ({ id, start, end } as Session);

test("board rows: overlapping items share a row, the row spans them all", () => {
  const rows = rowsOf([s("lunch", "13:15", "14:15"), s("b", "10:15", "11:45"), s("a", "10:45", "11:45"), s("walk", "09:15", "10:00"), s("yoga", "09:15", "10:00")]);
  assert.deepEqual(rows.map(r => [r.start, r.end, r.items.map(i => i.id)]), [
    ["09:15", "10:00", ["walk", "yoga"]],
    ["10:15", "11:45", ["b", "a"]],
    ["13:15", "14:15", ["lunch"]],
  ]);
});

test("board rows: back-to-back items get their own rows; a chain of overlaps is one row", () => {
  assert.equal(rowsOf([s("a", "10:00", "10:15"), s("b", "10:15", "11:00")]).length, 2);
  const chain = rowsOf([s("a", "11:00", "12:00"), s("b", "11:30", "12:30"), s("c", "12:15", "13:00")]);
  assert.equal(chain.length, 1);
  assert.equal(chain[0].end, "13:00");
});

test("board times drop the leading zero", () => {
  assert.equal(hm("09:15"), "9:15");
  assert.equal(hm("10:00"), "10:00");
});

test("external facilitators are recognised by their id", () => {
  const id = newFacilitatorId();
  assert.ok(isExternalId(id));
  assert.ok(!isExternalId("Xy12abcUserUid"));
  const p = facilitatorAsPerson({ id, name: "רון", active: false });
  assert.deepEqual(p.roles, ["external"]);
  assert.equal(p.archived, true);
});

test("a month grid is whole weeks from the week of the 1st to the week of the last day", async () => {
  const { monthGridDates } = await import("../src/lib/workshops/dates");
  const d = monthGridDates("2026-12-17");
  assert.equal(d[0], "2026-11-29");          // Sunday before Tue 1.12
  assert.equal(d[d.length - 1], "2027-01-02"); // Saturday after Thu 31.12
  assert.equal(d.length % 7, 0);
});

test("colour by group: a group's own hue, shared sessions take the program's", async () => {
  const { sessionHue } = await import("../src/lib/workshops/colors");
  const programs = [{ id: "p", name: "P", activeDays: [], color: 100, dailyBlocks: [] }] as never[];
  const groups = [{ id: "a", programId: "p", color: 10 }, { id: "b", programId: "p" }];
  const s = (groupIds: string[]) => ({ groupIds, programId: "p", activity: "workshop", workshopId: "w" }) as unknown as Session;
  assert.equal(sessionHue(s(["a"]), "group", [], programs, groups), 10);
  assert.equal(sessionHue(s(["a", "b"]), "group", [], programs, groups), 100);
  assert.notEqual(sessionHue(s(["b"]), "group", [], programs, groups), 100); // a shade of the program's hue, not the same
});

test("board rows: a break never joins an activity's row and keeps its own times", () => {
  const brk = { ...s("break", "10:15", "10:30"), band: true } as Session;
  const rows = rowsOf([s("cook", "10:15", "12:00"), brk, s("talk", "11:00", "12:00"), s("group", "12:00", "13:15")]);
  assert.deepEqual(rows.map(r => [r.start, r.end, r.items.map(i => i.id).join(",")]), [
    ["10:15", "12:00", "cook,talk"],
    ["10:15", "10:30", "break"],
    ["12:00", "13:15", "group"],
  ]);
});
