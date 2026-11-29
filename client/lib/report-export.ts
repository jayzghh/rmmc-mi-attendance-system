/**
 * The attendance sheet (the paper class record) shared by the three
 * outputs: the PDF file (report-pdf.ts), the Excel file (report-excel.ts)
 * and the print / preview page (report-print.ts). Everything here is pure
 * and tested in report-export.test.ts.
 *
 * Sheet rules: students A to Z, numbered 1, 2, 3 (no student numbers),
 * P / L / A per class date, totals per student, the class details box of
 * the paper sheet, and a signature block (instructor + program head).
 */
import { formatDay, type ClassReport, type Term } from "@/lib/attendance-report";
import { formatClock } from "@/lib/time-format";

export const SCHOOL_NAME = "Ramon Magsaysay Memorial Colleges - Marbel, Inc.";

/** Text that reads the same in every program: no long dashes, dots or curly quotes. */
export function plain(value: unknown): string {
  return String(value ?? "")
    .replace(/[‒-―−]/g, "-")
    .replace(/\s*[·•]\s*/g, ", ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "2026–2027" → "2026-2027". */
export function schoolYearText(value: string | null | undefined): string {
  return plain(value).replace(/\s*-\s*/g, "-");
}

/** "1st" / "first" / "1st Semester" → "1st Semester". */
export function semesterText(value: string | null | undefined): string {
  const text = plain(value);
  const lower = text.toLowerCase();
  if (!text) return "";
  if (lower.includes("2nd") || lower.includes("second")) return "2nd Semester";
  if (lower.includes("1st") || lower.includes("first")) return "1st Semester";
  if (lower.includes("summer")) return "Summer";
  return text;
}

/** "Mon 1:00 PM - 3:00 PM, RM 301" for printing. */
export function scheduleText(c: { day?: string | null; startTime?: string | null; endTime?: string | null; room?: string | null }): string {
  const a = formatClock(c.startTime);
  const b = formatClock(c.endTime);
  const time = a && b ? `${a} - ${b}` : a || b;
  const when = [plain(c.day), time].filter(Boolean).join(" ");
  return [when, plain(c.room)].filter(Boolean).join(", ");
}

export type SheetMeta = {
  schoolYear: string;
  semester: string;
  subjectCode: string;
  subjectName: string;
  cn: string;
  yearLevel: string;
  set: string;
  schedule: string;
  instructor: string;
  /** Printed only when given. */
  adviser?: string;
  department?: string;
  /** Name for "Noted by" (left blank to sign by hand when empty). */
  programHead?: string;
  /** Date printed beside both signatures, YYYY-MM-DD (blank line when empty). */
  reportDate?: string;
};

export function sectionText(meta: Pick<SheetMeta, "yearLevel" | "set">): string {
  return [meta.yearLevel, meta.set ? `Set ${meta.set}` : ""].filter(Boolean).join(" ");
}

export function subjectText(meta: Pick<SheetMeta, "subjectCode" | "subjectName">): string {
  return [meta.subjectCode, meta.subjectName].map(plain).filter(Boolean).join(" - ");
}

// ---------------------------------------------------------------- sheet documents

export type Paper = "letter" | "a4" | "long";
export const PAPER_LABEL: Record<Paper, string> = {
  letter: "Short bond (8.5 x 11 in)",
  a4: "A4",
  long: "Long bond (8.5 x 13 in)",
};

export type SheetOptions = {
  paper?: Paper;
  /** Blank SIGN, ASS., ACT., QUIZ and REC. columns, like the paper sheet. */
  paperColumns?: boolean;
};

/** One class on paper: its details, the chosen period and (whole semester) its grading periods. */
export type SheetDoc = { meta: SheetMeta; report: ClassReport; terms?: Record<Term | "all", ClassReport> };

export const PAPER_COLUMNS = ["SIGN", "ASS.", "ACT.", "QUIZ", "REC."];

/** Date columns that fit on one page. More dates continue on the next page. */
export function datesPerPage(options: SheetOptions = {}): number {
  return options.paperColumns ? 6 : 10;
}

export function chunk<T>(list: T[], size: number): T[][] {
  if (list.length === 0) return [[]];
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** "Class Schedule 1st Semester AY 2026-2027", the heading of the paper sheet. */
export function sheetTitle(meta: Pick<SheetMeta, "semester" | "schoolYear">): string {
  const ay = schoolYearText(meta.schoolYear);
  return ["Class Schedule", semesterText(meta.semester), ay ? `AY ${ay}` : ""].filter(Boolean).join(" ");
}

/** Class details box: four rows of [label, value, label, value]. */
export function infoGrid(meta: SheetMeta, periodText: string): Array<[string, string, string, string]> {
  const adviser = plain(meta.adviser);
  return [
    ["CN:", plain(meta.cn), "SECTION:", meta.set ? `Set ${plain(meta.set)}` : ""],
    ["SCHEDULE:", plain(meta.schedule), "YEAR LEVEL:", plain(meta.yearLevel)],
    ["SUBJECT:", subjectText(meta), "GRADING PERIOD:", plain(periodText)],
    ["INSTRUCTOR:", plain(meta.instructor), adviser ? "ADVISER:" : "SCHOOL YEAR:", adviser || schoolYearText(meta.schoolYear)],
  ];
}

/** Class details as a simple list (one label and one value per row). */
export function infoList(meta: SheetMeta, periodText: string): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ["CN:", plain(meta.cn)],
    ["SCHEDULE:", plain(meta.schedule)],
    ["SUBJECT:", subjectText(meta)],
    ["SECTION:", [plain(meta.yearLevel), meta.set ? `Set ${plain(meta.set)}` : ""].filter(Boolean).join(", ")],
    ["INSTRUCTOR:", plain(meta.instructor)],
    ["GRADING PERIOD:", plain(periodText)],
  ];
  if (plain(meta.adviser)) rows.push(["ADVISER:", plain(meta.adviser)]);
  return rows;
}

/** "Nov 15, 2026", or "" so a blank line is printed for handwriting. */
export function signatureDate(meta: Pick<SheetMeta, "reportDate">): string {
  return meta.reportDate ? formatDay(meta.reportDate) : "";
}

/** "IT 203 Set A" (used to name sheets and pages when there are many classes). */
export function classTag(meta: Pick<SheetMeta, "subjectCode" | "set" | "cn">): string {
  return [plain(meta.subjectCode), meta.set ? `Set ${plain(meta.set)}` : plain(meta.cn)].filter(Boolean).join(" ");
}

/** Starts the download of a file made in the browser. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Letters, digits, dash and underscore only. */
export function safeFileName(...parts: Array<string | null | undefined>): string {
  return (
    parts
      .map((p) => plain(p).replace(/[^A-Za-z0-9-]+/g, "_").replace(/^_+|_+$/g, ""))
      .filter(Boolean)
      .join("_") || "attendance"
  );
}
