import { describe, expect, it } from "vitest";
import { computeStandings, standingStatusWord } from "./student-standing";

const snap = {
  subjects: [{ id: "sub1", subject_code: "IT 101", subject_name: "Intro" }, { id: "sub2", subject_code: "IT 102", subject_name: "Prog" }],
  classes: [
    { id: "c1", subject_id: "sub1", year_level: "1st Year", set_name: "A", instructor_id: "t1" },
    { id: "c2", subject_id: "sub2", year_level: "1st Year", set_name: "A", instructor_id: null },
  ],
  rosters: new Map([
    ["c1", [{ id: "s1" }, { id: "s2" }]],
    ["c2", [{ id: "s1" }]],
  ]),
  sessions: [
    { id: "a", class_id: "c1", attendance_date: "2026-10-20" },
    { id: "b", class_id: "c1", attendance_date: "2026-10-21" },
    { id: "c", class_id: "c1", attendance_date: "2026-10-22" },
    { id: "d", class_id: "c2", attendance_date: "2026-10-22" },
    { id: "z", class_id: "c1", attendance_date: "2026-12-01" },
  ],
  records: [
    { session_id: "a", student_id: "s1", status: "Absent" },
    { session_id: "b", student_id: "s1", status: "Absent" },
    { session_id: "c", student_id: "s1", status: "Absent" },
    { session_id: "d", student_id: "s1", status: "Present" },
    { session_id: "a", student_id: "s2", status: "Absent" },
    { session_id: "z", student_id: "s2", status: "Absent" },
  ],
} as any;

describe("computeStandings", () => {
  const map = computeStandings(snap, "2026-10-27", { maxAbsences: 4, maxConsecutive: 3 }, new Map([["t1", { id: "t1", name: "Teacher" } as any]]));
  it("worst subject decides", () => {
    const s1 = map.get("s1")!;
    expect(s1.level).toBe("limit");
    expect(s1.note).toContain("IT 101");
    expect(s1.subjects.find((x) => x.subjectCode === "IT 101")!.instructorName).toBe("Teacher");
  });
  it("one absence early on is not critical and future dates are ignored", () => {
    const s2 = map.get("s2")!;
    expect(s2.level).toBe("ok");
    expect(s2.subjects[0].absent).toBe(1);
    expect(standingStatusWord(s2.level)).toBe("Good Attendance");
  });
});
