import { describe, expect, it } from "vitest";
import {
  absenceStanding,
  buildClassReport,
  classReportCsv,
  inPeriod,
  liveRate,
  periodLabel,
  weekRange,
  worstStanding,
} from "./attendance-report";

describe("periods", () => {
  it("week runs Monday to Sunday", () => {
    expect(weekRange("2026-10-27")).toEqual({ from: "2026-10-26", to: "2026-11-01" });
    expect(weekRange("2026-11-01")).toEqual({ from: "2026-10-26", to: "2026-11-01" });
  });
  it("checks each period kind", () => {
    expect(inPeriod({ kind: "date", date: "2026-10-27" }, "2026-10-27")).toBe(true);
    expect(inPeriod({ kind: "week", date: "2026-10-27" }, "2026-10-31")).toBe(true);
    expect(inPeriod({ kind: "week", date: "2026-10-27" }, "2026-11-02")).toBe(false);
    expect(inPeriod({ kind: "month", month: "2026-10" }, "2026-10-01")).toBe(true);
    expect(inPeriod({ kind: "range", from: "2026-10-30", to: "2026-10-01" }, "2026-10-15")).toBe(true);
    expect(inPeriod({ kind: "dates", dates: ["2026-10-02"] }, "2026-10-03")).toBe(false);
  });
  it("labels read like a person wrote them", () => {
    expect(periodLabel({ kind: "week", date: "2026-10-27" })).toBe("Week of Oct 26 – Nov 1, 2026");
    expect(periodLabel({ kind: "month", month: "2026-10" })).toBe("October 2026");
  });
});

describe("absence limit", () => {
  it("one absence after one class is not critical", () => {
    expect(absenceStanding(["Absent"]).level).toBe("ok");
  });
  it("4 absences reach the limit", () => {
    expect(absenceStanding(["Absent", "Present", "Absent", "Present", "Absent", "Present", "Absent"]).level).toBe("limit");
  });
  it("3 in a row reach the limit", () => {
    const s = absenceStanding(["Present", "Absent", "Absent", "Absent"]);
    expect(s.level).toBe("limit");
    expect(s.longestRun).toBe(3);
  });
  it("one step before is a warning", () => {
    expect(absenceStanding(["Absent", "Present", "Absent", "Present", "Absent"]).level).toBe("warning");
    expect(absenceStanding(["Present", "Absent", "Absent"]).level).toBe("warning");
  });
  it("late counts as attended and breaks a run", () => {
    expect(absenceStanding(["Absent", "Absent", "Late", "Absent"]).longestRun).toBe(2);
  });
  it("custom rules", () => {
    expect(absenceStanding(["Absent", "Absent"], { maxAbsences: 2, maxConsecutive: 5 }).level).toBe("limit");
  });
  it("worst level wins", () => {
    expect(worstStanding(["ok", "limit", "warning"])).toBe("limit");
  });
});

describe("class report", () => {
  const sessions = [
    { id: "s1", attendance_date: "2026-10-26" },
    { id: "s2", attendance_date: "2026-10-27" },
    { id: "s3", attendance_date: "2026-10-20" },
    { id: "s9", attendance_date: "2026-12-01" },
  ];
  const marks: Record<string, string> = {
    "s1:a": "Present",
    "s2:a": "Late",
    "s3:a": "Absent",
    "s1:b": "Absent",
    "s2:b": "Absent",
  };
  const report = buildClassReport({
    sessions,
    cancelled: [{ attendance_date: "2026-10-28" }],
    roster: [
      { id: "a", number: "001", name: "Ana" },
      { id: "b", number: "002", name: "Ben" },
    ],
    statusOf: (s, st) => marks[`${s}:${st}`],
    period: { kind: "week", date: "2026-10-27" },
    today: "2026-10-28",
  });
  it("keeps only held dates in the period, never future ones", () => {
    expect(report.dates).toEqual(["2026-10-26", "2026-10-27"]);
    expect(report.cancelledDates).toEqual(["2026-10-28"]);
  });
  it("counts per student and totals", () => {
    const ana = report.rows.find((r) => r.id === "a")!;
    expect(ana.marks).toEqual(["P", "L"]);
    expect(ana.rate).toBe(100);
    expect(ana.standing.absences).toBe(1);
    expect(report.totals).toMatchObject({ present: 1, late: 1, absent: 2, rate: 50 });
    expect(report.perDate[1]).toMatchObject({ late: 1, absent: 1, rate: 50 });
  });
  it("makes an Excel-friendly CSV", () => {
    const csv = classReportCsv(report, { title: "T", subject: "IT 101", section: "1st Year Set A", instructor: "X" });
    expect(csv).toContain("Ana");
    expect(csv).toContain("Week of Oct 26 – Nov 1, 2026");
  });
});

describe("live percentage", () => {
  it("includes the unsaved mark for the chosen date", () => {
    const saved = [{ date: "2026-10-26", status: "Absent" }];
    expect(liveRate({ saved, heldDates: ["2026-10-26"], date: "2026-10-27", current: "Present", includeCurrent: true })).toMatchObject({ rate: 50, classes: 2 });
    expect(liveRate({ saved, heldDates: ["2026-10-26"], date: "2026-10-27", current: "Present", includeCurrent: false })).toMatchObject({ rate: 0, classes: 1 });
  });
  it("replaces a saved mark on the same date", () => {
    const saved = [{ date: "2026-10-27", status: "Absent" }];
    expect(liveRate({ saved, heldDates: ["2026-10-27"], date: "2026-10-27", current: "Late", includeCurrent: true }).rate).toBe(100);
  });
});
