import { describe, expect, it } from "vitest";
import {
  academicStartYear,
  academicYearOptions,
  canonicalAcademicYear,
  currentAcademicYear,
  formatAcademicYear,
} from "./academic-years";

describe("academic-years", () => {
  it("rolls over in June", () => {
    expect(currentAcademicYear(new Date(2026, 4, 31))).toBe("2025–2026");
    expect(currentAcademicYear(new Date(2026, 5, 1))).toBe("2026–2027");
    expect(currentAcademicYear(new Date(2027, 4, 15))).toBe("2026–2027");
    expect(academicStartYear(new Date(2027, 0, 1))).toBe(2026);
  });

  it("works for years after 2028", () => {
    expect(currentAcademicYear(new Date(2031, 8, 1))).toBe("2031–2032");
    expect(formatAcademicYear(2040)).toBe("2040–2041");
  });

  it("canonicalizes common formats and rejects garbage", () => {
    expect(canonicalAcademicYear("2026-2027")).toBe("2026–2027");
    expect(canonicalAcademicYear("2026/27")).toBe("2026–2027");
    expect(canonicalAcademicYear(" 2026–2027 ")).toBe("2026–2027");
    expect(canonicalAcademicYear("garbage")).toBe("");
    expect(canonicalAcademicYear(null)).toBe("");
    expect(canonicalAcademicYear(undefined)).toBe("");
  });

  it("builds a default window around the current year", () => {
    expect(academicYearOptions({ now: new Date(2026, 9, 20) })).toEqual([
      "2025–2026",
      "2026–2027",
      "2027–2028",
      "2028–2029",
    ]);
  });

  it("merges, dedupes and sorts data years", () => {
    expect(
      academicYearOptions({
        now: new Date(2026, 9, 20),
        back: 0,
        ahead: 0,
        extra: ["2030-2031", "2026/27", "2022–2023", null, undefined, "junk", "2030–2031"],
      }),
    ).toEqual(["2022–2023", "2026–2027", "2030–2031"]);
  });
});
