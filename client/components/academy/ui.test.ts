import { describe, expect, it } from "vitest";
import { formatClock, hueFor, meetingDays, monogram, timeRange } from "./ui";
import { escapeLike, normalizeEmail } from "@/lib/people";

describe("timetable helpers", () => {
  it("reads day names and compact codes", () => {
    expect([...meetingDays("Monday")]).toEqual(["mon"]);
    expect([...meetingDays("Tue/Thu")].sort()).toEqual(["thu", "tue"]);
    expect([...meetingDays("MWF")].sort()).toEqual(["fri", "mon", "wed"]);
    expect([...meetingDays("TTh")].sort()).toEqual(["thu", "tue"]);
    expect(meetingDays("").size).toBe(0);
  });
  it("formats 24h times", () => {
    expect(formatClock("13:05:00")).toBe("1:05 PM");
    expect(formatClock("00:30")).toBe("12:30 AM");
    expect(timeRange("08:00", "")).toBe("8:00 AM");
    expect(timeRange("", "")).toBe("No time set");
  });
  it("makes stable colours and monograms", () => {
    expect(hueFor("IT101")).toBe(hueFor("it101"));
    expect(monogram("BS Criminology")).toBe("CR");
    expect(monogram("BS Information Technology")).toBe("IT");
    expect(monogram("ITE")).toBe("ITE");
  });
});

describe("email lookup helpers", () => {
  it("normalises emails and rejects non-emails", () => {
    expect(normalizeEmail("  Ana.Cruz@Gmail.com ")).toBe("ana.cruz@gmail.com");
    expect(normalizeEmail("ana")).toBe("");
  });
  it("escapes LIKE wildcards", () => {
    expect(escapeLike("a_b%c@x.com")).toBe("a\\_b\\%c@x.com");
  });
});
describe("subject monograms", () => {
  it("uses the letter part of a subject code", () => {
    expect(monogram("IT 211")).toBe("IT");
    expect(monogram("GE104")).toBe("GE");
  });
});
