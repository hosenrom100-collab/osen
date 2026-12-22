import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport, attentionList, reasonOf, datesBetween, weekdayOf, DayMark } from "../src/lib/attendance/report";

// 2026-12-06 is a Sunday. The program runs Sunday–Thursday.
const base = {
  from: "2026-12-06", to: "2026-12-19", today: "2026-12-17",
  programs: [{ id: "p", activeDays: [0, 1, 2, 3, 4] }],
  closures: [{ date: "2026-12-08", programIds: ["p"] }],
  sessions: [],
};
const pt = (id: string, extra = {}) => ({ id, name: id, programIds: ["p"], groupIds: [], ...extra });
const marks = (pid: string, m: Record<string, DayMark>) => new Map(Object.entries(m).map(([d, v]) => [`${pid}_${d}`, v]));

test("dates and weekdays", () => {
  assert.equal(datesBetween("2026-12-30", "2027-01-02").length, 4);
  assert.equal(weekdayOf("2026-12-06"), 0);
});

test("expected days skip weekends, closures and the future; unmarked days are counted apart", () => {
  const r = buildReport({ ...base, patients: [pt("a")], days: marks("a", { "2026-12-06": { status: "present" }, "2026-12-07": { status: "absent", note: "חולה" } }) });
  const row = r.rows[0];
  // Sun 6 – Thu 17, minus Fri/Sat 11–12 and the closure on the 8th: 6,7,9,10,13,14,15,16,17 = 9
  assert.equal(row.expected, 9);
  assert.equal(row.present, 1);
  assert.equal(row.absent, 1);
  assert.equal(row.unmarked, 7);
  assert.equal(row.rate, 50);
  assert.equal(row.reasons["חולה"], 1);
  assert.equal(row.cells.find(c => c.date === "2026-12-08")!.cell, "closed");
});

test("a stay that starts mid-period is expected only from its start", () => {
  const r = buildReport({ ...base, patients: [pt("a", { startDate: "2026-12-14" })], days: new Map() });
  assert.equal(r.rows[0].expected, 4);
});

test("streaks ignore unmarked days and flag the participant", () => {
  const r = buildReport({ ...base, patients: [pt("a"), pt("b")], days: new Map([
    ...marks("a", { "2026-12-06": { status: "present" }, "2026-12-13": { status: "absent" }, "2026-12-15": { status: "absent", note: "ללא אישור" }, "2026-12-16": { status: "absent", note: "ללא אישור" } }),
    ...marks("b", { "2026-12-06": { status: "present", late: true }, "2026-12-07": { status: "present", late: true }, "2026-12-09": { status: "present", late: true } }),
  ]) });
  const [a, b] = r.rows;
  assert.equal(a.currentStreak, 3);
  assert.equal(a.flags[0].kind, "streak");
  assert.ok(a.flags.some(f => f.kind === "unexcused"));
  assert.ok(b.flags.some(f => f.kind === "late"));
  assert.deepEqual(attentionList(r.rows).map(x => x.patient.id), ["a", "b"]);
  assert.equal(r.totals.rate, Math.round((4 / 7) * 100));
});

test("absence reasons", () => {
  assert.equal(reasonOf(""), "ללא סיבה");
  assert.equal(reasonOf("ועדה רפואית"), "ועדה");
  assert.equal(reasonOf("טיפול שיניים"), "אחר");
});

test("treatment trend: start of treatment against the last two months, attendance and punctuality", async () => {
  const { treatmentTrend } = await import("../src/lib/attendance/report");
  const days = new Map<string, DayMark>();
  // Jan–Feb: 50% attendance, every other present day late; Apr–May: 90%, no lateness. March has no marks.
  for (const mon of ["01", "02"]) for (let d = 1; d <= 10; d++) days.set(`a_2026-${mon}-${String(d).padStart(2, "0")}`, d % 2 ? { status: "present", late: d % 4 === 1 } : { status: "absent" });
  for (const mon of ["04", "05"]) for (let d = 1; d <= 10; d++) days.set(`a_2026-${mon}-${String(d).padStart(2, "0")}`, { status: d === 10 ? "absent" : "present" });
  days.set("ab_2026-05-01", { status: "absent" }); // another participant whose id starts the same way
  const t = treatmentTrend("a", "2026-01-01", days, "2026-05-31");
  assert.equal(t.months.length, 5);
  assert.equal(t.months[2].rate, null);
  assert.equal(t.attendance.dir, "better");
  assert.deepEqual([t.attendance.from, t.attendance.to], [50, 90]);
  assert.equal(t.punctuality.dir, "better");
  assert.equal(t.punctuality.to, 0);
  assert.equal(treatmentTrend("a", "2026-04-01", days, "2026-05-31").attendance.dir, "early");
});
