import { describe, expect, it } from "vitest";
import { getDayPart, greetingFor } from "./daypart";
import { fill, greetLine, reminderLines, tipLine } from "@/components/buddy/lines";

const at = (h: number, m = 0) => new Date(2026, 9, 20, h, m);

describe("getDayPart", () => {
  it("splits the day into morning, noon and night", () => {
    expect(getDayPart(at(4, 59))).toBe("night");
    expect(getDayPart(at(5, 0))).toBe("morning");
    expect(getDayPart(at(11, 59))).toBe("morning");
    expect(getDayPart(at(12, 0))).toBe("noon");
    expect(getDayPart(at(17, 59))).toBe("noon");
    expect(getDayPart(at(18, 0))).toBe("night");
    expect(getDayPart(at(23, 30))).toBe("night");
  });
  it("greets by part", () => {
    expect(greetingFor("morning")).toBe("Good morning");
    expect(greetingFor("noon")).toBe("Good afternoon");
    expect(greetingFor("night")).toBe("Good evening");
  });
});

describe("buddy lines", () => {
  it("fills names and leaves unknown keys", () => {
    expect(fill("Hi {name} {x}", { name: "Ana" })).toBe("Hi Ana {x}");
    expect(greetLine("professional", "morning", "Ana").text).toContain("Ana");
  });
  it("admin reminders come from real counts, most important first", () => {
    const r = reminderLines("professional", "admin", { pendingClasses: 3, atRiskStudents: 1, missedClasses: 0 }, "noon", 13);
    expect(r.map((x) => x.id)).toEqual(["admin-pending", "admin-risk"]);
    expect(r[0].text).toContain("3 class sessions");
    expect(r[1].text).toContain("1 student is");
  });
  it("says all clear when nothing is pending", () => {
    expect(reminderLines("cheerful", "admin", {}, "noon", 13).map((x) => x.id)).toEqual(["admin-good"]);
    expect(reminderLines("chill", "instructor", { classCount: 2 }, "morning", 9).map((x) => x.id)).toEqual(["inst-good"]);
  });
  it("instructor reminders list upcoming and pending classes, plus rest late at night", () => {
    const r = reminderLines("cheerful", "instructor", { classCount: 3, upcoming: { label: "IT 101 (Set A)", time: "1:00 PM" }, pendingToday: ["IT 102", "IT 103", "IT 104"] }, "night", 22);
    expect(r.map((x) => x.id)).toEqual(["inst-upcoming", "inst-pending", "rest"]);
    expect(r[1].text).toContain("+1 more");
  });
  it("tips exist for every personality and role", () => {
    for (const p of ["cheerful", "professional", "chill"] as const)
      for (const role of ["admin", "instructor"] as const) expect(tipLine(p, role, 7).text.length).toBeGreaterThan(5);
  });
});
