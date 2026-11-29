import { describe, expect, it } from "vitest";
import { monitorClasses, summarizeSessions, toCsv } from "./attendance-overview";
import type { DirectoryEntry } from "./academic";

const dir = new Map<string, DirectoryEntry>([["i1", { id: "i1", name: "Ana Cruz", username: "ana", role: "instructor", roleAvailable: true }]]);
const base = {
  subjects: [{ id: "s1", subject_code: "IT101", subject_name: "Intro" }],
  classes: [
    { id: "c1", subject_id: "s1", cn: "CN-1", year_level: "1st Year", set_name: "A", instructor_id: "i1" },
    { id: "c2", subject_id: "s1", cn: "CN-2", year_level: "1st Year", set_name: "B", instructor_id: null },
    { id: "c3", subject_id: "s1", cn: "CN-3", year_level: "2nd Year", set_name: "A", instructor_id: "i1" },
  ],
  rosters: new Map([["c1", [{ id: "st1" }, { id: "st2" }]]]),
  sessions: [
    { id: "x1", class_id: "c1", instructor_id: "i1", attendance_date: "2026-10-19" },
    { id: "x2", class_id: "c1", instructor_id: "i1", attendance_date: "2026-10-20" },
    { id: "x3", class_id: "c1", instructor_id: "i1", attendance_date: "2026-10-30" },
  ],
  records: [
    { id: "r1", session_id: "x1", student_id: "st1", status: "present" },
    { id: "r2", session_id: "x1", student_id: "st2", status: "absent" },
    { id: "r3", session_id: "x2", student_id: "st1", status: "late" },
    { id: "r4", session_id: "x2", student_id: "st2", status: "present" },
  ],
  reports: [{ id: "p1", session_id: "x1", instructor_id: "i1", reported_at: "2026-10-19T10:00:00Z" }],
  cancelledSessions: [],
} as never;

describe("attendance overview", () => {
  it("summarises held sessions up to today, newest first, with the attendance rule", () => {
    const list = summarizeSessions(base, dir, "2026-10-21");
    expect(list.map((s) => s.sessionId)).toEqual(["x2", "x1"]);
    expect(list[0].rate).toBe(100);
    expect(list[1].rate).toBe(50);
    expect(list[1].submitted).toBe(true);
    expect(list[0].submitted).toBe(false);
    expect(list[0].instructorName).toBe("Ana Cruz");
  });
  it("labels each class by what needs doing", () => {
    const rows = monitorClasses(base, dir, "2026-10-21");
    const byId = Object.fromEntries(rows.map((r) => [r.classId, r]));
    expect(byId.c1.health).toBe("waiting_submit");
    expect(byId.c1.held).toBe(2);
    expect(byId.c1.waiting).toBe(1);
    expect(byId.c1.rate).toBe(75);
    expect(byId.c2.health).toBe("no_instructor");
    expect(byId.c3.health).toBe("not_started");
    expect(byId.c3.rate).toBeNull();
    expect(rows[0].classId).toBe("c1");
  });
  it("writes safe CSV", () => {
    expect(toCsv(["a", "b"], [["x,y", 'say "hi"']])).toBe('a,b\r\n"x,y","say ""hi"""');
  });
});

import { dailyTrend, rateByGroup } from "./attendance-overview";
describe("analytics helpers", () => {
  const rows = [
    { date: "2026-10-01", status: "Present", g: "A" },
    { date: "2026-10-01", status: "Absent", g: "A" },
    { date: "2026-10-02", status: "Late", g: "B" },
  ];
  it("gives a rate per group, not a row count", () => {
    expect(rateByGroup(rows, (r) => r.g)).toEqual([
      { name: "A", rate: 50, marks: 2 },
      { name: "B", rate: 100, marks: 1 },
    ]);
  });
  it("builds a dated trend in order", () => {
    expect(dailyTrend(rows).map((d) => [d.date, d.rate])).toEqual([["2026-10-01", 50], ["2026-10-02", 100]]);
  });
});
