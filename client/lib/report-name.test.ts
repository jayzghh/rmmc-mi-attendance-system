import { describe, expect, it } from "vitest";
import { buildClassReport } from "./attendance-report";
import { reportName } from "./report-name";

describe("reportName", () => {
  it("puts the last name first", () => {
    expect(reportName("Aaron Alvarez")).toBe("Alvarez, Aaron");
    expect(reportName("John Mark Palomo")).toBe("Palomo, John Mark");
    expect(reportName("Juan A. Santos")).toBe("Santos, Juan A.");
  });

  it("keeps two-word last names together", () => {
    expect(reportName("Juan Dela Cruz")).toBe("Dela Cruz, Juan");
    expect(reportName("Maria de la Cruz")).toBe("de la Cruz, Maria");
    expect(reportName("Ana Del Rosario")).toBe("Del Rosario, Ana");
    expect(reportName("Jose Sta. Maria")).toBe("Sta. Maria, Jose");
    expect(reportName("Pedro San Juan")).toBe("San Juan, Pedro");
  });

  it("keeps Jr., Sr. and III with the first name", () => {
    expect(reportName("Juan Dela Cruz Jr.")).toBe("Dela Cruz, Juan Jr.");
    expect(reportName("Carlos Mendoza III")).toBe("Mendoza, Carlos III");
  });

  it("leaves names that are already written last name first", () => {
    expect(reportName("Alvarez, Aaron")).toBe("Alvarez, Aaron");
    expect(reportName("ALVAREZ,  AARON  B.")).toBe("ALVAREZ, AARON B.");
  });

  it("handles one-word and empty names", () => {
    expect(reportName("Madonna")).toBe("Madonna");
    expect(reportName("  ")).toBe("");
    expect(reportName(null)).toBe("");
  });

  it("makes the report rows alphabetical by last name", () => {
    const names = ["Aaron Alvarez", "Abigail Bautista", "Adrian Castillo", "Aileen Cruz", "Zoe Abad", "Juan Dela Cruz", "Bianca Lopez"];
    const report = buildClassReport({
      sessions: [{ id: "s1", attendance_date: "2026-11-10" }],
      roster: names.map((n, i) => ({ id: `st${i}`, number: String(i), name: reportName(n) })),
      statusOf: () => "Present",
      period: { kind: "all" },
      today: "2026-11-18",
    });
    expect(report.rows.map((r) => r.name)).toEqual([
      "Abad, Zoe",
      "Alvarez, Aaron",
      "Bautista, Abigail",
      "Castillo, Adrian",
      "Cruz, Aileen",
      "Dela Cruz, Juan",
      "Lopez, Bianca",
    ]);
  });
});
