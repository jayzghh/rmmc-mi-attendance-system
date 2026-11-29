import { describe, expect, it } from "vitest";
import {
  alertSignature,
  describeAlerts,
  expectedClassDates,
  findPendingToday,
  timeToMinutes,
  findAtRiskStudents,
  findMissedClasses,
  weekdayIndex,
  type EarlyWarningInput,
} from "./earlyWarning";

// 2026-10-20 is a Tuesday.
const TODAY = "2026-10-20";

const subject = { id: "sub1", subject_code: "IT101", subject_name: "Intro" };
const mkStudent = (n: number) => ({ id: `st${n}`, student_number: `2026-${n}`, full_name: `Student ${n}`, year_level: "1st Year" });

function base(overrides: Partial<EarlyWarningInput> = {}): EarlyWarningInput {
  const students = [mkStudent(1), mkStudent(2)];
  return {
    classes: [
      { id: "c1", subject_id: "sub1", academic_year: null, semester: null, year_level: null, set_name: "A", room: null, day: "Monday", cn: null, start_time: "08:00:00", end_time: "10:00:00", created_by: null, created_at: "2026-09-01T00:00:00Z", instructor_id: "ins1" },
    ],
    subjects: [subject],
    rosters: new Map([["c1", students]]),
    sessions: [],
    cancelledSessions: [],
    records: [],
    directory: [{ id: "ins1", name: "Jessie", role: "Instructor" }] as EarlyWarningInput["directory"],
    ...overrides,
  };
}

const session = (id: string, date: string, status?: string) => ({ id, class_id: "c1", instructor_id: "ins1", attendance_date: date, report_status: status ?? "saved" });
const rec = (sessionId: string, studentId: string, status: string) => ({ id: `${sessionId}-${studentId}`, session_id: sessionId, student_id: studentId, status });

describe("weekdayIndex", () => {
  it("understands full and short names", () => {
    expect(weekdayIndex("Monday")).toBe(1);
    expect(weekdayIndex(" wed. ")).toBe(3);
    expect(weekdayIndex("SUNDAY")).toBe(0);
    expect(weekdayIndex("")).toBeNull();
    expect(weekdayIndex("TBA")).toBeNull();
  });
});

describe("expectedClassDates", () => {
  it("lists matching weekdays before today inside the lookback", () => {
    expect(expectedClassDates(1, null, TODAY, 14)).toEqual(["2026-10-12", "2026-10-19"]);
  });
  it("never starts before the class was created and never includes today", () => {
    expect(expectedClassDates(1, "2026-10-18", TODAY, 14)).toEqual(["2026-10-19"]);
    expect(expectedClassDates(2, "2026-10-01", TODAY, 14)).toEqual(["2026-10-06", "2026-10-13"]);
  });
});

describe("findMissedClasses", () => {
  it("flags meetings with no session", () => {
    const missed = findMissedClasses(base(), TODAY);
    expect(missed.map((m) => m.date)).toEqual(["2026-10-19", "2026-10-12"]);
    expect(missed[0]).toMatchObject({ subjectCode: "IT101", instructorName: "Jessie", dayName: "Monday", set: "A" });
  });
  it("a saved session or a 'no class held' session accounts for the date", () => {
    const missed = findMissedClasses(
      base({ sessions: [session("s1", "2026-10-19")] as never, cancelledSessions: [session("s2", "2026-10-12", "cancelled")] as never }),
      TODAY
    );
    expect(missed).toEqual([]);
  });
  it("ignores classes with no students or no usable weekday", () => {
    expect(findMissedClasses(base({ rosters: new Map([["c1", []]]) }), TODAY)).toEqual([]);
    const noDay = base();
    noDay.classes[0] = { ...noDay.classes[0], day: "TBA" };
    expect(findMissedClasses(noDay, TODAY)).toEqual([]);
  });
});

describe("findAtRiskStudents", () => {
  const sessions = [session("s1", "2026-10-05"), session("s2", "2026-10-12"), session("s3", "2026-10-19")];

  it("flags 3 absences in a row", () => {
    const risk = findAtRiskStudents(
      base({ sessions: sessions as never, records: [rec("s1", "st1", "Absent"), rec("s2", "st1", "Absent"), rec("s3", "st1", "Absent"), rec("s1", "st2", "Present"), rec("s2", "st2", "Present"), rec("s3", "st2", "Present")] }),
      TODAY,
      { threshold: 75 }
    );
    expect(risk).toHaveLength(1);
    expect(risk[0]).toMatchObject({ studentNumber: "2026-1", consecutiveAbsences: 3, reason: "both", subjectCode: "IT101", rate: 0 });
  });

  it("a Present in between breaks the streak", () => {
    const risk = findAtRiskStudents(
      base({ sessions: sessions as never, records: [rec("s1", "st1", "Absent"), rec("s2", "st1", "Present"), rec("s3", "st1", "Absent")] }),
      TODAY,
      { threshold: 30 }
    );
    expect(risk).toEqual([]);
  });

  it("flags a low overall rate without a streak, only after enough records", () => {
    const four = [...sessions, session("s4", "2026-10-13")];
    const risk = findAtRiskStudents(
      base({ sessions: four as never, records: [rec("s1", "st1", "Absent"), rec("s2", "st1", "Present"), rec("s4", "st1", "Absent"), rec("s3", "st1", "Present"), rec("s1", "st2", "Absent")] }),
      TODAY,
      { threshold: 75 }
    );
    expect(risk.map((r) => [r.studentNumber, r.reason])).toEqual([["2026-1", "low-rate"]]);
  });

  it("ignores future sessions and excused/late handling follows the counting rules", () => {
    const future = [session("s1", "2026-10-05"), session("s2", "2026-10-30")];
    const risk = findAtRiskStudents(
      base({ sessions: future as never, records: [rec("s1", "st1", "Late"), rec("s2", "st1", "Absent")] }),
      TODAY,
      { threshold: 75, streakLength: 1 }
    );
    expect(risk).toEqual([]);
  });
});

describe("alerts text and fingerprint", () => {
  it("describes counts and changes the fingerprint when alerts change", () => {
    const a = { missed: [{ key: "m1" } as never], atRisk: [] };
    const b = { missed: [{ key: "m1" } as never, { key: "m2" } as never], atRisk: [{ key: "r1" } as never] };
    expect(describeAlerts(a)).toBe("1 class meeting with no attendance recorded");
    expect(describeAlerts(b)).toBe("2 class meetings with no attendance recorded and 1 student at risk");
    expect(alertSignature(a)).not.toBe(alertSignature(b));
    expect(alertSignature(a)).toBe(alertSignature({ missed: [{ key: "m1" } as never], atRisk: [] }));
  });
});

describe("timeToMinutes", () => {
  it("parses HH:MM and HH:MM:SS", () => {
    expect(timeToMinutes("08:30")).toBe(510);
    expect(timeToMinutes("13:00:00")).toBe(780);
    expect(timeToMinutes("")).toBeNull();
    expect(timeToMinutes("25:00")).toBeNull();
  });
});

describe("findPendingToday", () => {
  // Monday 2026-10-19, 09:00 local.
  const monday = new Date(2026, 9, 19, 9, 0, 0);
  it("lists a class that started today with nothing recorded", () => {
    const pending = findPendingToday(base(), monday);
    expect(pending).toEqual([{ classId: "c1", subjectCode: "IT101", subjectName: "Intro", set: "A", startTime: "08:00", endTime: "10:00" }]);
  });
  it("is quiet before the class starts, on other weekdays, and once recorded or cancelled", () => {
    expect(findPendingToday(base(), new Date(2026, 9, 19, 7, 0, 0))).toEqual([]);
    expect(findPendingToday(base(), new Date(2026, 9, 20, 9, 0, 0))).toEqual([]);
    expect(findPendingToday(base({ sessions: [session("s1", "2026-10-19")] as never }), monday)).toEqual([]);
    expect(findPendingToday(base({ cancelledSessions: [session("s1", "2026-10-19", "cancelled")] as never }), monday)).toEqual([]);
  });
});
