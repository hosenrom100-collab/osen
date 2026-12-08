import { test } from "node:test";
import assert from "node:assert/strict";
import { linearRows } from "../src/lib/workshops/lanes";
import { isExternalId, facilitatorAsPerson, newFacilitatorId } from "../src/lib/workshops/facilitatorsCore";
import type { Session } from "../src/lib/workshops/types";

const s = (start: string, end: string) => ({ start, end } as Session);

test("the time axis is linear: every 5 minutes; an empty week shows 08:00–17:00", () => {
  const { times, rowOf } = linearRows([]);
  assert.equal(times[0], 8 * 60);
  assert.equal(times[times.length - 1], 17 * 60);
  assert.equal(rowOf("09:00") - rowOf("08:00"), 12);
  assert.equal(rowOf("10:30") - rowOf("10:00"), rowOf("12:30") - rowOf("12:00")); // same height everywhere
});

test("the axis widens to whole hours around early and late sessions", () => {
  const { times, rowOf } = linearRows([s("07:20", "08:00"), s("18:10", "19:05")]);
  assert.equal(times[0], 7 * 60);
  assert.equal(times[times.length - 1], 20 * 60);
  assert.equal(rowOf("07:20"), 4);
  assert.equal(rowOf("23:00"), times.length - 1); // clamped
});

test("a short day ends half an hour after its last activity, and spans at least 6 hours", () => {
  assert.equal(linearRows([s("08:15", "14:15")]).times.at(-1), 15 * 60);
  assert.equal(linearRows([s("09:00", "10:00")]).times.at(-1), 14 * 60);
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

test("Google layout: overlapping events share the width, back-to-back events reuse a column", async () => {
  const { packDay } = await import("../src/lib/workshops/lanes");
  const ev = (id: string, start: string, end: string) => ({ id, start, end } as Session);
  const p = packDay([ev("a", "10:15", "11:00"), ev("b", "10:15", "11:45"), ev("c", "11:00", "11:45"), ev("d", "12:00", "13:00")]);
  assert.deepEqual(p.get("b"), { col: 0, cols: 2, span: 1 }); // longest first
  assert.deepEqual(p.get("a"), { col: 1, cols: 2, span: 1 });
  assert.deepEqual(p.get("c"), { col: 1, cols: 2, span: 1 }); // reuses a's column
  assert.deepEqual(p.get("d"), { col: 0, cols: 1, span: 1 }); // alone: full width
  const q = packDay([ev("x", "09:00", "12:00"), ev("y", "09:00", "10:00"), ev("z", "09:00", "10:00"), ev("w", "10:30", "11:00")]);
  assert.deepEqual(q.get("w"), { col: 1, cols: 3, span: 2 }); // stretches over the free column beside it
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

test("packDay: with a rank, sessions starting together keep a stable order (a group keeps its side)", async () => {
  const { packDay } = await import("../src/lib/workshops/lanes");
  const ev = (id: string, start: string, end: string, g: string) => ({ id, start, end, groupIds: [g] }) as unknown as Session;
  const rank = (x: Session) => (x.groupIds[0] === "a" ? 0 : 1);
  const m = packDay([ev("b1", "12:00", "13:30", "b"), ev("a1", "12:00", "13:15", "a")], rank);
  assert.equal(m.get("a1")!.col, 0); // shorter, but group a comes first
  assert.equal(m.get("b1")!.col, 1);
});

test("layoutDay with group lanes: each group its own half, shared things across the day", async () => {
  const { layoutDay } = await import("../src/lib/workshops/lanes");
  const ev = (id: string, start: string, end: string, groupIds: string[], band = false) => ({ id, start, end, groupIds, band }) as unknown as Session;
  const { back, cards } = layoutDay([
    ev("meal", "10:00", "10:15", ["a", "b"], true),
    ev("yoga", "09:00", "10:00", ["a", "b"]),          // shared, alone at its time: whole day
    ev("a1", "10:15", "11:45", ["a"]), ev("b1", "10:15", "10:45", ["b"]), ev("b2", "10:15", "11:00", ["b"]),
    ev("joint", "11:30", "12:00", ["a", "b"]),         // shared but meets a1: shown in both lanes
    ev("lunchA", "13:15", "14:00", ["a"], true),       // one group's meal: in its lane, not behind the day
  ], ["a", "b"]);
  const at = (key: string) => cards.find(c => c.key === key)!;
  assert.deepEqual(back.map(s => s.id), ["meal"]);
  assert.deepEqual([at("yoga").left, at("yoga").width], [0, 1]);
  assert.deepEqual([at("a1:0").left, at("a1:0").width], [0, 0.25]); // shares group a's half with the joint session it meets
  assert.deepEqual([at("b2:1").left, at("b2:1").width], [0.5, 0.25]); // the longer one first
  assert.deepEqual([at("b1:1").left, at("b1:1").width], [0.75, 0.25]);
  assert.deepEqual([at("joint:0").left, at("joint:1").left], [0.25, 0.5]);
  assert.deepEqual([at("lunchA:0").left, at("lunchA:0").width], [0, 0.5]);
});

test("layoutDay: lane weights give a busier group more of the day", async () => {
  const { layoutDay } = await import("../src/lib/workshops/lanes");
  const ev = (id: string, start: string, end: string, groupIds: string[]) => ({ id, start, end, groupIds, band: false }) as unknown as Session;
  const list = [ev("a1", "12:00", "13:00", ["a"]), ev("b1", "12:00", "13:00", ["b"]), ev("b2", "12:00", "13:00", ["b"]), ev("b3", "12:00", "13:00", ["b"])];
  assert.deepEqual(layoutDay(list, ["a", "b"]).laneCols, [1, 3]);
  const { cards } = layoutDay(list, ["a", "b"], [1, 3]);
  assert.deepEqual([cards.find(c => c.key === "a1:0")!.width, cards.find(c => c.key === "b1:1")!.left], [0.25, 0.25]);
});
