import { describe, expect, it } from "vitest";
import { buildCalendar, calendarTotals, termProgress, weekDates, weekdaysOf } from "./class-calendar";

describe("weekdaysOf", () => {
  it("reads common schedule texts", () => {
    expect(weekdaysOf("Friday")).toEqual([5]);
    expect(weekdaysOf("Mon/Wed")).toEqual([1, 3]);
    expect(weekdaysOf("Tue & Thu")).toEqual([2, 4]);
    expect(weekdaysOf("MWF")).toEqual([1, 3, 5]);
    expect(weekdaysOf("TTh")).toEqual([2, 4]);
    expect(weekdaysOf("")).toEqual([]);
  });
});

describe("buildCalendar", () => {
  const snapshot: any = {
    subjects: [{ id: "s", subject_code: "IT 101", subject_name: "Intro" }],
    classes: [{ id: "c", subject_id: "s", day: "Mon/Wed/Fri", start_time: "08:00", end_time: "09:30", year_level: "1st Year", set_name: "A", instructor_id: "t", created_at: "2026-10-01T00:00:00Z" }],
    rosters: new Map([["c", [{ id: "a" }, { id: "b" }]]]),
    sessions: [{ id: "x", class_id: "c", attendance_date: "2026-10-26" }, { id: "y", class_id: "c", attendance_date: "2026-10-27" }],
    cancelledSessions: [{ id: "z", class_id: "c", attendance_date: "2026-10-28" }],
    records: [{ session_id: "x", student_id: "a", status: "Present" }, { session_id: "x", student_id: "b", status: "Absent" }],
    directory: [{ id: "t", name: "Teacher" }],
  };
  const dates = weekDates("2026-10-28", 6);
  it("labels each day", () => {
    const [row] = buildCalendar(snapshot, dates, new Date(2026, 9, 30, 7, 0));
    expect(dates[0]).toBe("2026-10-26");
    expect(row.cells.map((c) => c.state)).toEqual(["taken", "extra", "noclass", "none", "upcoming", "none"]);
    expect(row.cells[0].rate).toBe(50);
    expect(row.instructorName).toBe("Teacher");
  });
  it("flags missed and pending", () => {
    const [row] = buildCalendar({ ...snapshot, sessions: [], cancelledSessions: [] }, dates, new Date(2026, 9, 30, 9, 0));
    expect(row.cells.map((c) => c.state)).toEqual(["missed", "none", "missed", "none", "pending", "none"]);
    expect(calendarTotals([row])).toMatchObject({ scheduled: 3, missed: 2, pending: 1 });
  });
  it("a holiday or suspension is no class, not missed", () => {
    const closed = (_d: string | null | undefined, date: string) => (date === "2026-10-26" ? { title: "Holiday" } : null);
    const [row] = buildCalendar({ ...snapshot, sessions: [], cancelledSessions: [] }, dates, new Date(2026, 9, 30, 9, 0), closed);
    expect(row.cells[0].state).toBe("noclass");
  });
  it("counts taken and missed class days across the term", () => {
    const now = new Date(2026, 9, 30, 9, 0); // Fri Oct 30, class at 8:00 started
    const t = termProgress(snapshot, now).get("c")!;
    // Class added Oct 1 (Thu). MWF days Oct 2..Oct 30 = 13; taken Oct 26, extra Oct 27, no class Oct 28, waiting Oct 30.
    expect(t.taken).toBe(2);
    expect(t.noclass).toBe(1);
    expect(t.waitingToday).toBe(true);
    expect(t.missed).toBe(10);
    expect(t.due).toBe(1 + 10 + 1);
    expect(t.missedDates[0]).toBe("2026-10-02");
    expect(t.lastTaken).toBe("2026-10-27");
    // The register lists every class day so far, oldest first.
    expect(t.days).toHaveLength(2 + 10 + 1 + 1);
    expect(t.days[0]).toMatchObject({ date: "2026-10-02", state: "missed" });
    expect(t.days.slice(-5).map((d) => d.state)).toEqual(["missed", "taken", "extra", "noclass", "pending"]);
  });
});
