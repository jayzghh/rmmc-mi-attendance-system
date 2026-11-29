/**
 * PDF file of the attendance sheet (a real download, separate from Print).
 * Same layout as the paper class record: school name, "Class Schedule 1st
 * Semester AY 2026-2027", the class details box, NO. | STUDENTS NAME | a
 * column per class date | TOTAL P L A, and the signatures. Up to 10 dates a
 * page; more dates continue on the next page with the same student list.
 * jsPDF is loaded only when someone downloads.
 */
import type { jsPDF as JsPdf } from "jspdf";
import { formatNumeric, TERM_LABEL, TERMS, weekdayShort, type ClassReport } from "@/lib/attendance-report";
import {
  chunk,
  datesPerPage,
  infoGrid,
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

const PAGE: Record<Paper, [number, number]> = { letter: [612, 792], a4: [595.28, 841.89], long: [612, 936] };
const M = 30;
const MARK_RGB: Record<string, [number, number, number]> = { P: [31, 122, 69], L: [138, 90, 0], A: [180, 35, 24] };
type AutoTable = (doc: JsPdf, options: Record<string, unknown>) => void;
const lastY = (pdf: JsPdf) => (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

function header(pdf: JsPdf, autoTable: AutoTable, meta: SheetMeta, periodText: string, W: number): number {
  pdf.setTextColor(0, 0, 0);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(7.5);
  pdf.text(SCHOOL_NAME.toUpperCase(), W / 2, M + 6, { align: "center", charSpace: 0.5 });
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(13);
  pdf.text(sheetTitle(meta), W / 2, M + 22, { align: "center" });
  pdf.setFontSize(8.5);
  pdf.text("ATTENDANCE REPORT", W / 2, M + 34, { align: "center" });
  autoTable(pdf, {
    startY: M + 41,
    theme: "grid",
    margin: { left: M, right: M },
    body: infoGrid(meta, periodText).map((row) => row.map((v, i) => (i % 2 ? v.toUpperCase() : v))),
    styles: { font: "helvetica", fontSize: 7.5, fontStyle: "bold", textColor: 0, lineColor: 0, lineWidth: 0.6, cellPadding: { top: 2.2, bottom: 2.2, left: 4, right: 4 }, valign: "middle" },
    columnStyles: { 0: { cellWidth: 62 }, 2: { cellWidth: 78 } },
  });
  return lastY(pdf) + 6;
}

function signatures(pdf: JsPdf, meta: SheetMeta, y: number, W: number) {
  const colW = (W - 2 * M - 40) / 2;
  const date = signatureDate(meta);
  const blocks = [
    { x: M, lead: "Prepared by:", name: meta.instructor, role: "Instructor" },
    { x: M + colW + 40, lead: "Noted by:", name: meta.programHead ?? "", role: "Program Head" },
  ];
  pdf.setTextColor(0, 0, 0);
  for (const b of blocks) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.text(b.lead, b.x, y);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    if (plain(b.name)) pdf.text(plain(b.name).toUpperCase(), b.x + colW / 2, y + 30, { align: "center" });
    pdf.setLineWidth(0.6);
    pdf.line(b.x, y + 33, b.x + colW, y + 33);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.text(`${b.role} (signature over printed name)`, b.x + colW / 2, y + 42, { align: "center" });
    pdf.setFontSize(8.5);
    pdf.text(`Date: ${date || "______________________"}`, b.x, y + 58);
  }
}

/** Totals, legend and signatures under the last table of a class. */
function closing(pdf: JsPdf, report: ClassReport, meta: SheetMeta, W: number, H: number, note = "") {
  let y = lastY(pdf) + 12;
  if (y + 92 > H - M) {
    pdf.addPage([W, H], "portrait");
    y = M + 10;
  }
  const t = report.totals;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(0, 0, 0);
  pdf.text(`Total students: ${report.rows.length}     Classes held: ${report.dates.length}     Present: ${t.present}     Late: ${t.late}     Absent: ${t.absent}`, M, y);
  pdf.setFontSize(7);
  pdf.setTextColor(80, 80, 80);
  pdf.text(`P = Present, L = Late (counts as attended), A = Absent, blank = not marked.${note}`, M, y + 10);
  signatures(pdf, meta, y + 30, W);
}

const baseStyles = { font: "helvetica", fontSize: 7.5, textColor: 0, lineColor: 0, lineWidth: 0.5, cellPadding: { top: 1.3, bottom: 1.3, left: 2.5, right: 2.5 }, halign: "center", valign: "middle", minCellHeight: 10.6 };
const headStyles = { fillColor: [237, 237, 237], textColor: 0, fontStyle: "bold", fontSize: 7, halign: "center", valign: "middle", lineWidth: 0.5, lineColor: 0 };

function dateTables(pdf: JsPdf, autoTable: AutoTable, doc: SheetDoc, options: SheetOptions, W: number, H: number, newPage: () => void) {
  const { meta, report } = doc;
  const extra = options.paperColumns ? PAPER_COLUMNS : [];
  const groups = chunk(report.dates.map((d, i) => ({ d, i })), datesPerPage(options));
  const usable = W - 2 * M;
  const nameW = extra.length ? 132 : 158;
  const extraW = extra.map((x) => (x === "SIGN" ? 52 : 26));
  groups.forEach((group, g) => {
    newPage();
    const y = header(pdf, autoTable, meta, report.label, W);
    const dateW = group.length ? (usable - 20 - nameW - 3 * 21 - extraW.reduce((a, b) => a + b, 0)) / group.length : 0;
    const columnStyles: Record<number, Record<string, unknown>> = { 0: { cellWidth: 20 }, 1: { cellWidth: nameW, halign: "left" } };
    group.forEach((_, k) => (columnStyles[2 + k] = { cellWidth: dateW, fontStyle: "bold" }));
    [0, 1, 2].forEach((k) => (columnStyles[2 + group.length + k] = { cellWidth: 21 }));
    extraW.forEach((w, k) => (columnStyles[5 + group.length + k] = { cellWidth: w }));
    const head = [
      [
        { content: "NO.", rowSpan: 2 },
        { content: "STUDENTS NAME", rowSpan: 2 },
        ...group.map(({ d }) => ({ content: formatNumeric(d).replace(/\/(\d{4})$/, "/\n$1"), styles: { fontSize: 6.3 } })),
        { content: "TOTAL", colSpan: 3 },
        ...extra.map((x) => ({ content: x, rowSpan: 2 })),
      ],
      [...group.map(({ d }) => weekdayShort(d)), "P", "L", "A"],
    ];
    const body = report.rows.map((r, n) => [String(n + 1), plain(r.name), ...group.map(({ i }) => r.marks[i]), String(r.present), String(r.late), String(r.absent), ...extra.map(() => "")]);
    body.push(["", "TOTAL", ...group.map(() => ""), String(report.totals.present), String(report.totals.late), String(report.totals.absent), ...extra.map(() => "")]);
    const totalRow = body.length - 1;
    autoTable(pdf, {
      startY: y,
      theme: "grid",
      margin: { left: M, right: M, top: M, bottom: M + 10 },
      head,
      body: report.rows.length ? body : [[{ content: "No students in this class.", colSpan: 5 + group.length + extra.length }]],
      showHead: "everyPage",
      styles: baseStyles,
      headStyles,
      columnStyles,
      didParseCell: (data: { section: string; row: { index: number }; column: { index: number }; cell: { raw: unknown; styles: Record<string, unknown> } }) => {
        if (data.section !== "body") return;
        if (data.row.index === totalRow) {
          data.cell.styles.fontStyle = "bold";
          data.cell.styles.fillColor = [237, 237, 237];
          if (data.column.index === 1) data.cell.styles.halign = "right";
          return;
        }
        const rgb = MARK_RGB[String(data.cell.raw)];
        if (rgb && data.column.index >= 2 && data.column.index < 2 + group.length) data.cell.styles.textColor = rgb;
      },
    });
    if (g === groups.length - 1) closing(pdf, report, meta, W, H, groups.length > 1 ? " Totals cover the whole period." : "");
  });
}

function termTable(pdf: JsPdf, autoTable: AutoTable, doc: SheetDoc, W: number, H: number, newPage: () => void) {
  const terms = doc.terms!;
  const groups = [...TERMS.map((t) => ({ label: TERM_LABEL[t].toUpperCase(), report: terms[t] })), { label: "WHOLE SEMESTER", report: terms.all }];
  newPage();
  const y = header(pdf, autoTable, doc.meta, "Whole semester (Prelim, Midterm, Finals)", W);
  const maps = groups.map((g) => new Map(g.report.rows.map((r) => [r.id, r])));
  const usable = W - 2 * M;
  const cell = (usable - 20 - 170) / 12;
  const columnStyles: Record<number, Record<string, unknown>> = { 0: { cellWidth: 20 }, 1: { cellWidth: 170, halign: "left" } };
  for (let k = 0; k < 12; k += 1) columnStyles[2 + k] = { cellWidth: cell, ...(k >= 9 ? { fontStyle: "bold" } : {}) };
  const body = terms.all.rows.map((r, n) => [String(n + 1), plain(r.name), ...maps.flatMap((m) => {
    const x = m.get(r.id);
    return [String(x?.present ?? 0), String(x?.late ?? 0), String(x?.absent ?? 0)];
  })]);
  body.push(["", "TOTAL", ...groups.flatMap((g) => [String(g.report.totals.present), String(g.report.totals.late), String(g.report.totals.absent)])]);
  const totalRow = body.length - 1;
  autoTable(pdf, {
    startY: y,
    theme: "grid",
    margin: { left: M, right: M, top: M, bottom: M + 10 },
    head: [
      [{ content: "NO.", rowSpan: 2 }, { content: "STUDENTS NAME", rowSpan: 2 }, ...groups.map((g) => ({ content: g.label, colSpan: 3 }))],
      groups.flatMap(() => ["P", "L", "A"]),
    ],
    body,
    showHead: "everyPage",
    styles: baseStyles,
    headStyles,
    columnStyles,
    didParseCell: (data: { section: string; row: { index: number }; column: { index: number }; cell: { styles: Record<string, unknown> } }) => {
      if (data.section === "body" && data.row.index === totalRow) {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = [237, 237, 237];
        if (data.column.index === 1) data.cell.styles.halign = "right";
      }
    },
  });
  const windows = TERMS.map((t) => {
    const w = terms[t].window;
    return `${TERM_LABEL[t]}: ${w ? (w.to ? `${formatNumeric(w.from)} to ${formatNumeric(w.to)}` : `from ${formatNumeric(w.from)}`) : "no classes yet"}`;
  }).join("   ");
  closing(pdf, terms.all, doc.meta, W, H, `   ${windows}.`);
}

/** The PDF file for one or many classes (each class starts on a new page). */
export async function pdfBuffer(docs: SheetDoc[], options: SheetOptions = {}): Promise<ArrayBuffer> {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = (await import("jspdf-autotable")) as unknown as { autoTable: AutoTable };
  const [W, H] = PAGE[options.paper ?? "letter"];
  const pdf = new jsPDF({ unit: "pt", format: [W, H], orientation: "portrait" });
  pdf.setProperties({ title: "Attendance report", creator: "RMMC-MI Attendance" });
  let first = true;
  const newPage = () => {
    if (!first) pdf.addPage([W, H], "portrait");
    first = false;
  };
  for (const doc of docs) {
    if (doc.terms) termTable(pdf, autoTable, doc, W, H, newPage);
    dateTables(pdf, autoTable, doc, options, W, H, newPage);
  }
  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    pdf.setPage(p);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(110, 110, 110);
    pdf.text(`Page ${p} of ${pages}`, W - M, H - 14, { align: "right" });
  }
  return pdf.output("arraybuffer");
}

export async function downloadPdf(fileBase: string, docs: SheetDoc[], options: SheetOptions = {}): Promise<void> {
  const buffer = await pdfBuffer(docs, options);
  saveBlob(new Blob([buffer], { type: "application/pdf" }), `${fileBase}.pdf`);
}
