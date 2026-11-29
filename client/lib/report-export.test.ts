import { describe, expect, it } from "vitest";
import { buildClassReport, buildTermReports, gradingWindows, periodLabel, resolvePeriod } from "./attendance-report";
import ExcelJS from "exceljs";
import { infoGrid, plain, safeFileName, scheduleText, schoolYearText, semesterText, sheetTitle, signatureDate, type SheetDoc, type SheetMeta } from "./report-export";
import { workbookBuffer } from "./report-excel";
import { pdfBuffer } from "./report-pdf";
import { sheetsHtml } from "./report-print";
import { formatClock } from "./time-format";

// Class meets every Monday from Aug 10, 2026 (week 1) for 12 weeks.
const mondays = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(2026, 7, 10 + i * 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
});
const sessions = mondays.map((date, i) => ({ id: `s${i}`, attendance_date: date }));
const roster = [
  { id: "b", number: "2024-0002", name: "Suriaga, Gerald Paul Delapeña" },
  { id: "a", number: "2024-0001", name: "Abat, Kristale Abad" },
];
// Abat: always present. Suriaga: absent in weeks 1 and 5, late in week 9.
const statusOf = (sid: string, stid: string) => {
  const week = Number(sid.slice(1)) + 1;
  if (stid === "a") return "Present";
  if (week === 1 || week === 5) return "Absent";
  if (week === 9) return "Late";
  return "Present";
};
const base = { sessions, roster, statusOf, today: "2026-12-31" };
const meta: SheetMeta = {
  schoolYear: "2026–2027",
  semester: "1st Semester",
  subjectCode: "IT 203",
  subjectName: "Applications Development & Emerging Technologies",
  cn: "2073",
  yearLevel: "3rd Year",
  set: "A",
  schedule: scheduleText({ day: "Mon", startTime: "17:00:00", endTime: "19:00:00", room: "LAB 1" }),
  instructor: "Bea Santos",
  programHead: "Maria L. Reyes",
  reportDate: "2026-11-15",
};

describe("grading periods", () => {
  it("are 4-week blocks from the first meeting; Finals runs to the end", () => {
    expect(gradingWindows("2026-08-10")).toEqual([
      { term: "prelim", from: "2026-08-10", to: "2026-09-06" },
      { term: "midterm", from: "2026-09-07", to: "2026-10-04" },
      { term: "finals", from: "2026-10-05", to: null },
    ]);
  });
  it("typed exam dates win over the automatic ones", () => {
    expect(resolvePeriod({ kind: "term", term: "prelim", from: "2026-08-10", to: "2026-08-31" }, "2026-08-10")).toEqual({ kind: "range", from: "2026-08-10", to: "2026-08-31" });
    expect(resolvePeriod({ kind: "term", term: "midterm" }, null)).toEqual({ kind: "dates", dates: [] });
  });
  it("splits one class's semester without overlap", () => {
    const t = buildTermReports(base);
    expect([t.prelim.dates.length, t.midterm.dates.length, t.finals.dates.length]).toEqual([4, 4, 4]);
    expect(t.prelim.dates.length + t.midterm.dates.length + t.finals.dates.length).toBe(t.all.dates.length);
    const sur = (r: typeof t.all) => r.rows.find((x) => x.id === "b")!;
    expect([sur(t.prelim).absent, sur(t.midterm).absent, sur(t.finals).late]).toEqual([1, 1, 1]);
    expect(t.prelim.label).toBe("Prelim (Aug 10 – Sep 6, 2026)");
    expect(t.finals.label).toBe("Finals (from Oct 5, 2026)");
    expect(periodLabel({ kind: "all" })).toBe("Whole semester");
  });
});

const prelimDoc = (): SheetDoc => ({ meta, report: buildClassReport({ ...base, period: { kind: "term", term: "prelim" } }) });

describe("sheet details", () => {
  it("has the paper sheet title and class box", () => {
    expect(sheetTitle(meta)).toBe("Class Schedule 1st Semester AY 2026-2027");
    const box = infoGrid(meta, "Prelim");
    expect(box[0]).toEqual(["CN:", "2073", "SECTION:", "Set A"]);
    expect(box[1][1]).toBe("Mon 5:00 PM - 7:00 PM, LAB 1");
    expect(box[2][1]).toBe("IT 203 - Applications Development & Emerging Technologies");
    expect(box[3]).toEqual(["INSTRUCTOR:", "Bea Santos", "SCHOOL YEAR:", "2026-2027"]);
    expect(infoGrid({ ...meta, adviser: "Ana Cruz" }, "Prelim")[3].slice(2)).toEqual(["ADVISER:", "Ana Cruz"]);
  });
  it("fills the signature date automatically, or leaves it blank", () => {
    expect(signatureDate(meta)).toBe("Nov 15, 2026");
    expect(signatureDate({ reportDate: "" })).toBe("");
  });
});

describe("excel file", () => {
  it("is laid out like the paper sheet, with borders, widths and print settings", async () => {
    const buffer = await workbookBuffer([prelimDoc()], { paper: "long" });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.getWorksheet("Prelim")!;
    expect(ws).toBeTruthy();
    expect(ws.getCell("A2").value).toBe("Class Schedule 1st Semester AY 2026-2027");
    expect(ws.getCell("A5").value).toBe("CN:");
    expect(ws.getCell("C5").value).toBe("2073");
    const headerRow = (ws.getColumn(1).values as unknown[]).indexOf("NO.");
    const head = ws.getRow(headerRow).values as unknown[];
    expect(head.slice(1, 7)).toEqual(["NO.", "STUDENTS NAME", "08/10/2026", "08/17/2026", "08/24/2026", "08/31/2026"]);
    expect(head.slice(7, 10)).toEqual(["PRESENT", "LATE", "ABSENT"]);
    const first = ws.getRow(headerRow + 2);
    expect(first.getCell(1).value).toBe(1);
    expect(first.getCell(2).value).toBe("Abat, Kristale Abad");
    expect(ws.getRow(headerRow + 3).getCell(2).value).toBe("Suriaga, Gerald Paul Delapeña");
    expect(ws.getRow(headerRow + 3).getCell(3).value).toBe("A");
    expect(first.getCell(3).border?.left?.style).toBe("thin");
    expect(first.getCell(3).alignment?.horizontal).toBe("center");
    const total = ws.getRow(headerRow + 4);
    expect(total.getCell(1).value).toBe("TOTAL");
    expect((total.getCell(9).value as { formula: string }).formula).toMatch(/^SUM\(I\d+:I\d+\)$/);
    expect(ws.getColumn(2).width).toBeGreaterThanOrEqual("Suriaga, Gerald Paul Delapeña".length);
    expect(ws.pageSetup.paperSize).toBe(14);
    expect(ws.pageSetup.fitToWidth).toBe(1);
    const all = JSON.stringify(ws.getSheetValues());
    expect(all).not.toContain("2024-0001");
    expect(all).toContain("MARIA L. REYES");
    expect(all).toContain("Date: Nov 15, 2026");
  });
  it("whole semester adds Prelim, Midterm and Finals per student", async () => {
    const terms = buildTermReports(base);
    const buffer = await workbookBuffer([{ meta, report: terms.all, terms }]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Whole semester", "Prelim", "Midterm", "Finals"]);
    const ws = wb.getWorksheet("Whole semester")!;
    const r = (ws.getColumn(2).values as unknown[]).indexOf("Suriaga, Gerald Paul Delapeña");
    expect((ws.getRow(r).values as unknown[]).slice(3, 15)).toEqual([3, 0, 1, 3, 0, 1, 3, 1, 0, 9, 1, 2]);
  });
  it("many classes give one sheet each", async () => {
    const other: SheetDoc = { ...prelimDoc(), meta: { ...meta, set: "B" } };
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await workbookBuffer([prelimDoc(), other]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["IT 203 Set A", "IT 203 Set B"]);
  });
});

describe("pdf file", () => {
  it("is a real PDF, one page for a grading period and more for a whole semester", async () => {
    const one = new TextDecoder("latin1").decode(await pdfBuffer([prelimDoc()]));
    expect(one.startsWith("%PDF")).toBe(true);
    expect(one.match(/\/Type \/Page\b/g)?.length).toBe(1);
    const terms = buildTermReports(base);
    const sem = new TextDecoder("latin1").decode(await pdfBuffer([{ meta, report: terms.all, terms }], { paperColumns: true }));
    expect(sem.match(/\/Type \/Page\b/g)?.length).toBeGreaterThanOrEqual(3);
  });
});

describe("print and preview page", () => {
  it("follows the paper layout with filled-in signatures", () => {
    const html = sheetsHtml([prelimDoc()]);
    expect(html).toContain("Class Schedule 1st Semester AY 2026-2027");
    expect(html).toContain("STUDENTS NAME");
    expect(html).toContain("08/10/<wbr>2026");
    expect(html).toContain("Maria L. Reyes");
    expect(html).toContain("Date: Nov 15, 2026");
    expect(html).toContain("size:8.5in 11in");
    expect(html).not.toContain("2024-0001");
    expect(html.indexOf("Abat, Kristale Abad")).toBeLessThan(html.indexOf("Suriaga"));
    expect(sheetsHtml([prelimDoc()], {}, { preview: true })).not.toContain("window.print");
  });
  it("splits many dates over pages and starts each class on its own page", () => {
    const terms = buildTermReports(base);
    const html = sheetsHtml([{ meta, report: terms.all, terms }, prelimDoc()]);
    expect((html.match(/class="page"/g) ?? []).length).toBe(4); // semester summary + 12 dates in pages of 10 + one prelim page
    expect(sheetsHtml([prelimDoc()], { paperColumns: true })).toContain("QUIZ");
  });
});

describe("plain text and time", () => {
  it("cleans symbols that show up as odd characters", () => {
    expect(plain("IT 203 — App Dev · Set A “x”")).toBe('IT 203 - App Dev, Set A "x"');
    expect(schoolYearText("2026–2027")).toBe("2026-2027");
    expect(semesterText("first")).toBe("1st Semester");
    expect(safeFileName("IT 203", "Set A", "prelim", "2026–2027")).toBe("IT_203_Set_A_prelim_2026-2027");
  });
  it("shows 12-hour time", () => {
    expect(formatClock("13:00")).toBe("1:00 PM");
    expect(formatClock("00:30:00")).toBe("12:30 AM");
    expect(formatClock("12:05")).toBe("12:05 PM");
  });
});
