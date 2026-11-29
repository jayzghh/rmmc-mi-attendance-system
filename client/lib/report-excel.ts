/**
 * Excel file of the attendance sheet, laid out like the paper class record:
 * school name and "Class Schedule 1st Semester AY 2026-2027" on top, the
 * CN / schedule / subject box, then NO. | STUDENTS NAME | one column per
 * class date | PRESENT | LATE | ABSENT, a total row and the signatures.
 *
 * Uses ExcelJS so the file has real borders, bold headers, centred marks,
 * column widths that fit, and print settings (paper size, fit to one page
 * wide). Loaded only when someone downloads.
 */
import type ExcelJSNS from "exceljs";
import { formatNumeric, TERM_LABEL, TERMS, weekdayShort, type ClassReport } from "@/lib/attendance-report";
import {
  classTag,
  infoList,
  PAPER_COLUMNS,
  plain,
  saveBlob,
  SCHOOL_NAME,
  sheetTitle,
  signatureDate,
  type Paper,
  type SheetDoc,
  type SheetMeta,
  type SheetOptions,
} from "@/lib/report-export";

type Workbook = ExcelJSNS.Workbook;
type Worksheet = ExcelJSNS.Worksheet;
type Cell = ExcelJSNS.Cell;

const FONT = "Arial";
const BLACK = { argb: "FF000000" };
const THIN = { style: "thin" as const, color: BLACK };
const BOX = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const HEAD_FILL = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFEDEDED" } };
const MARK_COLOR: Record<string, string> = { P: "FF1F7A45", L: "FF8A5A00", A: "FFB42318" };
/** Excel paper size codes: 1 Letter, 9 A4, 14 Folio (8.5 x 13 in). */
const PAPER_CODE: Record<Paper, number> = { letter: 1, a4: 9, long: 14 };

async function loadExcel(): Promise<typeof ExcelJSNS> {
  const mod = (await import("exceljs")) as unknown as { default?: typeof ExcelJSNS } & typeof ExcelJSNS;
  return mod.default ?? mod;
}

function style(cell: Cell, opts: { bold?: boolean; size?: number; italic?: boolean; color?: string; h?: "left" | "center" | "right"; wrap?: boolean; box?: boolean; fill?: boolean }) {
  cell.font = { name: FONT, size: opts.size ?? 10, bold: !!opts.bold, italic: !!opts.italic, ...(opts.color ? { color: { argb: opts.color } } : {}) };
  cell.alignment = { horizontal: opts.h ?? "left", vertical: "middle", wrapText: !!opts.wrap };
  if (opts.box) cell.border = BOX;
  if (opts.fill) cell.fill = HEAD_FILL;
}

/** Writes a value across columns c1..c2 of one row. */
function span(ws: Worksheet, row: number, c1: number, c2: number, value: string | number, opts: Parameters<typeof style>[1]) {
  if (c2 > c1) ws.mergeCells(row, c1, row, c2);
  const cell = ws.getCell(row, c1);
  cell.value = value;
  style(cell, opts);
  if (opts.box) for (let c = c1; c <= c2; c += 1) ws.getCell(row, c).border = BOX;
}

function nameWidth(report: ClassReport): number {
  return Math.min(42, Math.max(26, ...report.rows.map((r) => plain(r.name).length + 3)));
}

function setupPage(ws: Worksheet, options: SheetOptions, columns: number, headerRows: [number, number]) {
  ws.pageSetup = {
    paperSize: PAPER_CODE[options.paper ?? "letter"] as ExcelJSNS.PageSetup["paperSize"],
    orientation: columns > 16 ? "landscape" : "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 },
    printTitlesRow: `${headerRows[0]}:${headerRows[1]}`,
  };
  ws.headerFooter = { oddFooter: "&L&8&F&R&8Page &P of &N" };
  ws.views = [{ state: "frozen", xSplit: 2, ySplit: 0, showGridLines: false }];
}

/** School name, sheet title, "ATTENDANCE REPORT", then the class details box. Returns the next free row. */
function topBlock(ws: Worksheet, meta: SheetMeta, periodText: string, last: number): number {
  span(ws, 1, 1, last, SCHOOL_NAME.toUpperCase(), { size: 9, h: "center" });
  span(ws, 2, 1, last, sheetTitle(meta), { size: 14, bold: true, h: "center" });
  span(ws, 3, 1, last, "ATTENDANCE REPORT", { size: 10, bold: true, h: "center" });
  ws.getRow(2).height = 22;
  let r = 5;
  for (const [label, value] of infoList(meta, periodText)) {
    span(ws, r, 1, 2, label, { bold: true, size: 9, box: true });
    span(ws, r, 3, last, value.toUpperCase(), { bold: true, size: 9, box: true, wrap: true });
    if (value.length > (last - 2) * 9) ws.getRow(r).height = 26;
    r += 1;
  }
  return r + 1;
}

/** Prepared by (instructor) on the left, Noted by (program head) on the right. */
function signatures(ws: Worksheet, meta: SheetMeta, row: number, last: number) {
  const right = Math.min(last, 3);
  const date = signatureDate(meta);
  const blocks: Array<{ c1: number; c2: number; lead: string; name: string; role: string }> = [
    { c1: 1, c2: 2, lead: "Prepared by:", name: meta.instructor, role: "Instructor" },
    { c1: right, c2: last, lead: "Noted by:", name: meta.programHead ?? "", role: "Program Head" },
  ];
  for (const b of blocks) {
    span(ws, row, b.c1, b.c2, b.lead, { size: 9 });
    span(ws, row + 3, b.c1, b.c2, plain(b.name).toUpperCase(), { size: 10, bold: true, h: "center" });
    for (let c = b.c1; c <= b.c2; c += 1) ws.getCell(row + 3, c).border = { bottom: THIN };
    span(ws, row + 4, b.c1, b.c2, `${b.role} (signature over printed name)`, { size: 8, h: "center" });
    span(ws, row + 5, b.c1, b.c2, `Date: ${date || "____________________"}`, { size: 9 });
  }
  ws.getRow(row + 1).height = 14;
  ws.getRow(row + 2).height = 14;
}

/** One sheet: a column per class date, then the totals. */
function addDateSheet(wb: Workbook, name: string, doc: SheetDoc, options: SheetOptions) {
  const { meta, report } = doc;
  const extra = options.paperColumns ? PAPER_COLUMNS : [];
  const dates = report.dates;
  const firstTotal = 3 + dates.length;
  const last = firstTotal + 2 + extra.length;
  const ws = wb.addWorksheet(name);
  ws.columns = [
    { width: 6 },
    { width: nameWidth(report) },
    ...dates.map(() => ({ width: 11 })),
    { width: 9 },
    { width: 9 },
    { width: 9 },
    ...extra.map((x) => ({ width: x === "SIGN" ? 16 : 8 })),
  ];
  const h1 = topBlock(ws, meta, report.label, last);
  const h2 = h1 + 1;
  // Header: dates on the first line, weekdays under them.
  span(ws, h1, 1, 1, "NO.", { bold: true, size: 9, h: "center", box: true, fill: true });
  span(ws, h1, 2, 2, "STUDENTS NAME", { bold: true, size: 9, h: "center", box: true, fill: true });
  ws.mergeCells(h1, 1, h2, 1);
  ws.mergeCells(h1, 2, h2, 2);
  dates.forEach((d, i) => {
    span(ws, h1, 3 + i, 3 + i, formatNumeric(d), { bold: true, size: 8, h: "center", box: true, fill: true });
    span(ws, h2, 3 + i, 3 + i, weekdayShort(d), { bold: true, size: 8, h: "center", box: true, fill: true });
  });
  ["PRESENT", "LATE", "ABSENT"].forEach((label, i) => {
    span(ws, h1, firstTotal + i, firstTotal + i, label, { bold: true, size: 8, h: "center", box: true, fill: true });
    ws.mergeCells(h1, firstTotal + i, h2, firstTotal + i);
  });
  extra.forEach((label, i) => {
    const c = firstTotal + 3 + i;
    span(ws, h1, c, c, label, { bold: true, size: 8, h: "center", box: true, fill: true });
    ws.mergeCells(h1, c, h2, c);
  });
  for (let c = 1; c <= last; c += 1) ws.getCell(h2, c).border = BOX;

  let r = h2 + 1;
  report.rows.forEach((row, n) => {
    const line = ws.getRow(r);
    line.height = 16;
    span(ws, r, 1, 1, n + 1, { size: 9, h: "center", box: true });
    span(ws, r, 2, 2, plain(row.name), { size: 9, box: true });
    row.marks.forEach((m, i) => span(ws, r, 3 + i, 3 + i, m, { size: 9, bold: true, h: "center", box: true, color: MARK_COLOR[m] }));
    span(ws, r, firstTotal, firstTotal, row.present, { size: 9, h: "center", box: true });
    span(ws, r, firstTotal + 1, firstTotal + 1, row.late, { size: 9, h: "center", box: true });
    span(ws, r, firstTotal + 2, firstTotal + 2, row.absent, { size: 9, h: "center", box: true });
    extra.forEach((_, i) => span(ws, r, firstTotal + 3 + i, firstTotal + 3 + i, "", { box: true }));
    r += 1;
  });
  // Total row (real formulas, so edits update it).
  const top = h2 + 1;
  const bottom = r - 1;
  span(ws, r, 1, 2, "TOTAL", { bold: true, size: 9, h: "right", box: true, fill: true });
  for (let c = 3; c <= last; c += 1) style(ws.getCell(r, c), { bold: true, size: 9, h: "center", box: true, fill: true });
  if (report.rows.length) {
    [0, 1, 2].forEach((i) => {
      const col = ws.getColumn(firstTotal + i).letter;
      const total = [report.totals.present, report.totals.late, report.totals.absent][i];
      ws.getCell(r, firstTotal + i).value = { formula: `SUM(${col}${top}:${col}${bottom})`, result: total };
    });
  }
  r += 1;
  span(ws, r, 1, last, `P = Present    L = Late    A = Absent    Total students: ${report.rows.length}    Classes held: ${dates.length}`, { size: 8, italic: true, color: "FF555555" });
  signatures(ws, meta, r + 2, last);
  setupPage(ws, options, last, [h1, h2]);
}

/** Whole semester: Prelim, Midterm, Finals and the semester total for each student. */
function addTermSheet(wb: Workbook, name: string, doc: SheetDoc) {
  const terms = doc.terms!;
  const groups = [...TERMS.map((t) => ({ label: TERM_LABEL[t].toUpperCase(), report: terms[t] })), { label: "WHOLE SEMESTER", report: terms.all }];
  const last = 2 + groups.length * 3;
  const ws = wb.addWorksheet(name);
  ws.columns = [{ width: 6 }, { width: nameWidth(terms.all) }, ...groups.flatMap(() => [{ width: 8 }, { width: 8 }, { width: 8 }])];
  const h1 = topBlock(ws, doc.meta, "Whole semester (Prelim, Midterm, Finals)", last);
  const h2 = h1 + 1;
  span(ws, h1, 1, 1, "NO.", { bold: true, size: 9, h: "center", box: true, fill: true });
  span(ws, h1, 2, 2, "STUDENTS NAME", { bold: true, size: 9, h: "center", box: true, fill: true });
  ws.mergeCells(h1, 1, h2, 1);
  ws.mergeCells(h1, 2, h2, 2);
  groups.forEach((g, i) => {
    const c = 3 + i * 3;
    span(ws, h1, c, c + 2, g.label, { bold: true, size: 8, h: "center", box: true, fill: true });
    ["P", "L", "A"].forEach((x, j) => span(ws, h2, c + j, c + j, x, { bold: true, size: 8, h: "center", box: true, fill: true }));
  });
  for (let c = 1; c <= last; c += 1) ws.getCell(h2, c).border = BOX;
  const maps = groups.map((g) => new Map(g.report.rows.map((x) => [x.id, x])));
  let r = h2 + 1;
  terms.all.rows.forEach((row, n) => {
    ws.getRow(r).height = 16;
    span(ws, r, 1, 1, n + 1, { size: 9, h: "center", box: true });
    span(ws, r, 2, 2, plain(row.name), { size: 9, box: true });
    maps.forEach((m, i) => {
      const x = m.get(row.id);
      [x?.present ?? 0, x?.late ?? 0, x?.absent ?? 0].forEach((v, j) => span(ws, r, 3 + i * 3 + j, 3 + i * 3 + j, v, { size: 9, h: "center", box: true, bold: i === groups.length - 1 }));
    });
    r += 1;
  });
  span(ws, r, 1, 2, "TOTAL", { bold: true, size: 9, h: "right", box: true, fill: true });
  groups.forEach((g, i) => {
    [g.report.totals.present, g.report.totals.late, g.report.totals.absent].forEach((v, j) => span(ws, r, 3 + i * 3 + j, 3 + i * 3 + j, v, { bold: true, size: 9, h: "center", box: true, fill: true }));
  });
  r += 1;
  const windows = TERMS.map((t) => {
    const w = terms[t].window;
    return `${TERM_LABEL[t]}: ${w ? (w.to ? `${formatNumeric(w.from)} to ${formatNumeric(w.to)}` : `from ${formatNumeric(w.from)}`) : "no classes yet"}`;
  }).join("    ");
  span(ws, r, 1, last, `P = Present    L = Late    A = Absent    ${windows}`, { size: 8, italic: true, color: "FF555555" });
  signatures(ws, doc.meta, r + 2, last);
  setupPage(ws, {}, last, [h1, h2]);
}

const safeSheetName = (name: string) => plain(name).replace(/[[\]:*?/\\]/g, " ").slice(0, 31) || "Sheet";

/**
 * The .xlsx file for one or many classes. One class: one sheet (or, for a
 * whole semester, a summary sheet plus one per grading period). Many
 * classes: one sheet per class.
 */
export async function workbookBuffer(docs: SheetDoc[], options: SheetOptions = {}): Promise<ArrayBuffer> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  wb.creator = "RMMC-MI Attendance";
  wb.created = new Date();
  const used = new Set<string>();
  const unique = (raw: string) => {
    const base = safeSheetName(raw);
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i += 1) name = `${base.slice(0, 27)} (${i})`;
    used.add(name.toLowerCase());
    return name;
  };
  const single = docs.length === 1;
  for (const doc of docs) {
    if (doc.terms) {
      addTermSheet(wb, unique(single ? "Whole semester" : classTag(doc.meta)), doc);
      if (single) for (const t of TERMS) if (doc.terms[t].dates.length) addDateSheet(wb, unique(TERM_LABEL[t]), { ...doc, report: doc.terms[t] }, options);
    } else {
      const label = doc.report.period.kind === "term" ? TERM_LABEL[doc.report.period.term] : "Attendance";
      addDateSheet(wb, unique(single ? label : classTag(doc.meta)), doc, options);
    }
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** Builds the Excel file in the browser and starts the download. */
export async function downloadExcel(fileBase: string, docs: SheetDoc[], options: SheetOptions = {}): Promise<void> {
  const buffer = await workbookBuffer(docs, options);
  saveBlob(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${fileBase}.xlsx`);
}
