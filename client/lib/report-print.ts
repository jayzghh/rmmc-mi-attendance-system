/**
 * Printable attendance reports. Opens a clean page in a new tab and starts
 * the browser's print dialog, where the user can print on paper or choose
 * "Save as PDF". All text is escaped; nothing is fetched.
 */
import {
  formatDay,
  formatNumeric,
  formatShort,
  periodLabel,
  STANDING_TEXT,
  TERM_LABEL,
  TERMS,
  weekdayShort,
  type ClassReport,
  type ReportMeta,
  type Term,
} from "@/lib/attendance-report";
import {
  chunk,
  classTag,
  datesPerPage,
  infoGrid,
  PAPER_COLUMNS,
  plain,
  SCHOOL_NAME,
  sheetTitle,
  signatureDate,
  type Paper,
  type SheetDoc,
  type SheetMeta,
  type SheetOptions,
} from "@/lib/report-export";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

const pct = (v: number | null) => (v === null ? "—" : `${v}%`);

const STYLE = `
*{box-sizing:border-box}body{font-family:"Segoe UI",Arial,sans-serif;color:#1d2433;margin:28px;font-size:11px}
header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #1d2433;padding-bottom:10px;margin-bottom:14px}
h1{font-size:16px;margin:0 0 2px}h2{font-size:13px;margin:22px 0 6px}.school{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#4b5563}
.meta{display:grid;grid-template-columns:repeat(3,1fr);gap:4px 18px;margin:10px 0 14px}.meta b{display:block;font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:#6b7280}
.stats{display:flex;gap:10px;margin-bottom:12px}.stats div{border:1px solid #d1d5db;border-radius:6px;padding:6px 10px;min-width:90px}.stats strong{display:block;font-size:15px}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #d1d5db;padding:4px 5px;text-align:center}th{background:#f3f4f6;font-size:9.5px}
td.l,th.l{text-align:left}.A{color:#b42318;font-weight:700}.L{color:#9a6700;font-weight:700}.lim{color:#b42318;font-weight:700}.warn{color:#9a6700;font-weight:700}
.sign{display:flex;gap:60px;margin-top:40px}.sign div{border-top:1px solid #1d2433;padding-top:4px;min-width:200px;text-align:center}
.legend{margin-top:8px;color:#4b5563}@media print{body{margin:12mm}button{display:none}}
`;

export function classReportHtml(report: ClassReport, meta: ReportMeta): string {
  const generated = (meta.generatedAt ?? new Date()).toLocaleString();
  const head = report.dates.map((d) => `<th>${esc(weekdayShort(d))}<br>${esc(formatShort(d))}</th>`).join("");
  const rows = report.rows
    .map((r, i) => {
      const cells = r.marks.map((m) => `<td class="${m}">${m || "—"}</td>`).join("");
      const cls = r.standing.level === "limit" ? "lim" : r.standing.level === "warning" ? "warn" : "";
      return `<tr><td>${i + 1}</td><td class="l">${esc(r.number)}</td><td class="l">${esc(r.name)}</td>${cells}<td>${r.present}</td><td>${r.late}</td><td>${r.absent}</td><td>${pct(r.rate)}</td><td class="l ${cls}">${esc(r.standing.level === "ok" || r.standing.level === "none" ? STANDING_TEXT[r.standing.level] : r.standing.note)}</td></tr>`;
    })
    .join("");
  const totals = report.perDate.map((p) => `<td>${pct(p.rate)}</td>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(meta.title)} — ${esc(meta.subject)}</title><style>${STYLE}</style></head><body>
<header><div><div class="school">Ramon Magsaysay Memorial Colleges – Marbel, Inc.</div><h1>${esc(meta.title)}</h1><div>${esc(periodLabel(report.period))}</div></div>
<div style="text-align:right">Generated ${esc(generated)}${meta.generatedBy ? `<br>by ${esc(meta.generatedBy)}` : ""}</div></header>
<div class="meta"><div><b>Subject</b>${esc(meta.subject)}</div><div><b>Section</b>${esc(meta.section)}</div><div><b>Instructor</b>${esc(meta.instructor)}</div>
${meta.department ? `<div><b>Department</b>${esc(meta.department)}</div>` : ""}<div><b>Classes held</b>${report.dates.length}</div>
<div><b>No class (not counted)</b>${report.cancelledDates.length ? esc(report.cancelledDates.map(formatShort).join(", ")) : "None"}</div></div>
<div class="stats"><div>Present<strong>${report.totals.present}</strong></div><div>Late<strong>${report.totals.late}</strong></div><div>Absent<strong>${report.totals.absent}</strong></div><div>Attendance<strong>${pct(report.totals.rate)}</strong></div></div>
${report.dates.length === 0 ? `<p>No attendance was recorded in this period.</p>` : `<table><thead><tr><th>#</th><th class="l">Student ID</th><th class="l">Name</th>${head}<th>P</th><th>L</th><th>A</th><th>%</th><th class="l">Standing (whole subject)</th></tr></thead>
<tbody>${rows}<tr><td></td><td></td><td class="l"><b>Daily attendance</b></td>${totals}<td>${report.totals.present}</td><td>${report.totals.late}</td><td>${report.totals.absent}</td><td><b>${pct(report.totals.rate)}</b></td><td></td></tr></tbody></table>`}
<div class="legend">P = Present · L = Late (counts as attended) · A = Absent · — = no mark. Standing uses the absence limit for the whole subject so far.</div>
<div class="sign"><div>${esc(meta.instructor)}<br>Instructor</div><div>Department Head</div></div>
<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},250)})</script></body></html>`;
}

/** Opens the report in a new tab and starts printing. Returns false when pop-ups are blocked. */
export function printHtml(html: string): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

export type TableReport = {
  title: string;
  subtitle: string;
  meta: Array<[string, string]>;
  stats: Array<[string, string]>;
  columns: Array<{ label: string; left?: boolean }>;
  rows: Array<Array<string | number>>;
  /** Optional CSS class per row (e.g. "lim" for red). */
  rowClass?: Array<string>;
  note?: string;
  signatures?: string[];
  generatedBy?: string;
};

/** Printable page for any summary table (department, instructor, students). */
export function tableReportHtml(t: TableReport): string {
  const head = t.columns.map((c) => `<th${c.left ? ' class="l"' : ""}>${esc(c.label)}</th>`).join("");
  const body = t.rows
    .map((r, i) => `<tr class="${esc(t.rowClass?.[i] ?? "")}">${r.map((v, j) => `<td${t.columns[j]?.left ? ' class="l"' : ""}>${esc(v)}</td>`).join("")}</tr>`)
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(t.title)}</title><style>${STYLE} tr.lim td{color:#b42318}</style></head><body>
<header><div><div class="school">Ramon Magsaysay Memorial Colleges – Marbel, Inc.</div><h1>${esc(t.title)}</h1><div>${esc(t.subtitle)}</div></div>
<div style="text-align:right">Generated ${esc(new Date().toLocaleString())}${t.generatedBy ? `<br>by ${esc(t.generatedBy)}` : ""}</div></header>
<div class="meta">${t.meta.map(([k, v]) => `<div><b>${esc(k)}</b>${esc(v)}</div>`).join("")}</div>
<div class="stats">${t.stats.map(([k, v]) => `<div>${esc(k)}<strong>${esc(v)}</strong></div>`).join("")}</div>
${t.rows.length === 0 ? "<p>Nothing to show for this period.</p>" : `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`}
${t.note ? `<div class="legend">${esc(t.note)}</div>` : ""}
<div class="sign">${(t.signatures ?? ["Prepared by", "Noted by"]).map((s) => `<div>${esc(s)}</div>`).join("")}</div>
<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},250)})</script></body></html>`;
}

// ---------------------------------------------------------------- paper attendance sheet

const PAGE_SIZE: Record<Paper, string> = { letter: "8.5in 11in", a4: "A4", long: "8.5in 13in" };
const PAGE_WIDTH: Record<Paper, string> = { letter: "8.5in", a4: "210mm", long: "8.5in" };

function sheetStyle(paper: Paper) {
  return `
@page{size:${PAGE_SIZE[paper]};margin:10mm}
*{box-sizing:border-box}
body{font-family:Arial,Helvetica,sans-serif;color:#000;margin:0;font-size:10.5px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{padding:1mm 2mm;page-break-after:always;break-after:page}
.page:last-child{page-break-after:auto;break-after:auto}
.school{text-align:center;font-size:9px;letter-spacing:.08em;text-transform:uppercase}
h1{text-align:center;font-size:15px;margin:2px 0 1px;font-weight:700}
.kind{text-align:center;font-size:10px;font-weight:700;margin-bottom:6px}
table{border-collapse:collapse;width:100%}
.info{margin-bottom:6px}
.info th,.info td{border:1px solid #000;padding:1px 6px;vertical-align:middle;font-size:9.5px;line-height:1.3;font-weight:700}
.info th{text-align:left;width:14%;white-space:nowrap}
.info td{text-transform:uppercase;width:36%}
.sheet{table-layout:fixed}
.sheet th,.sheet td{border:1px solid #000;padding:0 3px;height:14px;line-height:13px;font-size:9.5px;overflow:hidden}
.sheet thead th{font-size:9px;font-weight:700;text-align:center;vertical-align:middle;background:#ededed}
.sheet thead{display:table-header-group}
.sheet tr{page-break-inside:avoid;break-inside:avoid}
.sheet th.dt{font-size:7.5px;padding:1px 0;line-height:9px;height:auto}
.sheet td.no{text-align:center}
.sheet td.nm,.sheet th.nm{text-align:left;white-space:nowrap;text-overflow:ellipsis}
.sheet td.mk{text-align:center;font-weight:700}
.sheet td.n{text-align:center}
.sheet td.P{color:#1f7a45}.sheet td.A{color:#b42318}.sheet td.L{color:#8a5a00}
.sheet tr.tot td{font-weight:700;background:#ededed}
.sheet tr.tot td.nm{text-align:right}
.summary{margin-top:6px;display:flex;flex-wrap:wrap;gap:4px 16px;font-size:9.5px}
.legend{margin-top:3px;font-size:8.5px;color:#444}
.sig{display:flex;justify-content:space-between;gap:40px;margin-top:16px;page-break-inside:avoid;break-inside:avoid}
.sig>div{width:44%;font-size:10px}
.sig .name{margin-top:24px;text-align:center;font-weight:700;text-transform:uppercase;min-height:14px;border-bottom:1px solid #000;padding-bottom:1px}
.sig .role{text-align:center;font-size:8.5px;margin-top:2px}
.sig .date{margin-top:6px}
.pg{margin-top:6px;text-align:right;font-size:8.5px;color:#444}
.empty{padding:18px;text-align:center;border:1px solid #000}
@media screen{html{background:#d9d6cf}body{padding:14px 0}.page{background:#fff;width:${PAGE_WIDTH[paper]};min-height:9in;margin:0 auto 14px;padding:10mm;box-shadow:0 1px 2px rgba(0,0,0,.08),0 8px 24px rgba(0,0,0,.12)}}
`;
}

function sheetHeader(meta: SheetMeta, periodText: string): string {
  return `<div class="school">${esc(SCHOOL_NAME)}</div>
<h1>${esc(sheetTitle(meta))}</h1>
<div class="kind">ATTENDANCE REPORT</div>
<table class="info">${infoGrid(meta, periodText).map(([a, b, c, d]) => `<tr><th>${esc(a)}</th><td>${esc(b)}</td><th>${esc(c)}</th><td>${esc(d)}</td></tr>`).join("")}</table>`;
}

function signature(meta: SheetMeta): string {
  const date = signatureDate(meta);
  const block = (lead: string, name: string, role: string) =>
    `<div>${lead}<div class="name">${esc(plain(name)) || "&nbsp;"}</div><div class="role">${role} (signature over printed name)</div><div class="date">Date: ${date ? esc(date) : "______________________"}</div></div>`;
  return `<div class="sig">${block("Prepared by:", meta.instructor, "Instructor")}${block("Noted by:", meta.programHead ?? "", "Program Head")}</div>`;
}

function summaryLine(report: ClassReport): string {
  const t = report.totals;
  return `<div class="summary"><span>Total students: <b>${report.rows.length}</b></span><span>Classes held: <b>${report.dates.length}</b></span><span>Present: <b>${t.present}</b></span><span>Late: <b>${t.late}</b></span><span>Absent: <b>${t.absent}</b></span></div>`;
}

/** Date pages: NO. | STUDENTS NAME | one column per date | TOTAL P L A (| paper columns). */
function datePages(report: ClassReport, meta: SheetMeta, options: SheetOptions): string[] {
  const extra = options.paperColumns ? PAPER_COLUMNS : [];
  const groups = chunk(report.dates.map((d, i) => ({ d, i })), datesPerPage(options));
  const nameW = extra.length ? 25 : 30;
  const extraW = (x: string) => (x === "SIGN" ? 9 : 5);
  const extraTotal = extra.reduce((n, x) => n + extraW(x), 0);
  return groups.map((group) => {
    const dateW = group.length ? Math.max(4.5, (100 - 4 - nameW - 3 * 4.5 - extraTotal) / group.length) : 0;
    const cols = `<colgroup><col style="width:4%"><col style="width:${nameW}%">${group.map(() => `<col style="width:${dateW}%">`).join("")}<col style="width:4.5%"><col style="width:4.5%"><col style="width:4.5%">${extra.map((x) => `<col style="width:${extraW(x)}%">`).join("")}</colgroup>`;
    const dateHead = (d: string) => esc(formatNumeric(d)).replace(/\/(\d{4})$/, "/<wbr>$1");
    const head1 = `<tr><th rowspan="2">NO.</th><th rowspan="2" class="nm">STUDENTS NAME</th>${group.map(({ d }) => `<th class="dt">${dateHead(d)}</th>`).join("")}<th colspan="3">TOTAL</th>${extra.map((x) => `<th rowspan="2">${x}</th>`).join("")}</tr>`;
    const head2 = `<tr>${group.map(({ d }) => `<th>${esc(weekdayShort(d))}</th>`).join("")}<th>P</th><th>L</th><th>A</th></tr>`;
    const body = report.rows
      .map((r, n) => `<tr><td class="no">${n + 1}</td><td class="nm">${esc(r.name)}</td>${group.map(({ i }) => `<td class="mk ${r.marks[i]}">${r.marks[i]}</td>`).join("")}<td class="n">${r.present}</td><td class="n">${r.late}</td><td class="n">${r.absent}</td>${extra.map(() => "<td></td>").join("")}</tr>`)
      .join("");
    const tot = `<tr class="tot"><td></td><td class="nm">TOTAL</td>${group.map(() => "<td></td>").join("")}<td class="n">${report.totals.present}</td><td class="n">${report.totals.late}</td><td class="n">${report.totals.absent}</td>${extra.map(() => "<td></td>").join("")}</tr>`;
    const table = report.dates.length === 0 ? `<div class="empty">No attendance was recorded in this period.</div>` : `<table class="sheet">${cols}<thead>${head1}${head2}</thead><tbody>${body}${tot}</tbody></table>`;
    return `${sheetHeader(meta, report.label)}${table}`;
  });
}

/** First page of a whole-semester report: Prelim, Midterm, Finals per student. */
function termPage(terms: Record<Term | "all", ClassReport>, meta: SheetMeta): string {
  const groups = [...TERMS.map((t) => ({ label: TERM_LABEL[t].toUpperCase(), report: terms[t] })), { label: "WHOLE SEMESTER", report: terms.all }];
  const maps = groups.map((g) => new Map(g.report.rows.map((r) => [r.id, r])));
  const cols = `<colgroup><col style="width:4%"><col style="width:32%">${groups.map(() => '<col style="width:5.33%"><col style="width:5.33%"><col style="width:5.33%">').join("")}</colgroup>`;
  const head1 = `<tr><th rowspan="2">NO.</th><th rowspan="2" class="nm">STUDENTS NAME</th>${groups.map((g) => `<th colspan="3">${g.label}</th>`).join("")}</tr>`;
  const head2 = `<tr>${groups.map(() => "<th>P</th><th>L</th><th>A</th>").join("")}</tr>`;
  const body = terms.all.rows
    .map((r, n) => `<tr><td class="no">${n + 1}</td><td class="nm">${esc(r.name)}</td>${maps.map((m) => { const x = m.get(r.id); return `<td class="n">${x?.present ?? 0}</td><td class="n">${x?.late ?? 0}</td><td class="n">${x?.absent ?? 0}</td>`; }).join("")}</tr>`)
    .join("");
  const tot = `<tr class="tot"><td></td><td class="nm">TOTAL</td>${groups.map((g) => `<td class="n">${g.report.totals.present}</td><td class="n">${g.report.totals.late}</td><td class="n">${g.report.totals.absent}</td>`).join("")}</tr>`;
  const windows = TERMS.map((t) => {
    const w = terms[t].window;
    return `${TERM_LABEL[t]}: ${w ? (w.to ? `${formatNumeric(w.from)} to ${formatNumeric(w.to)}` : `from ${formatNumeric(w.from)}`) : "no classes yet"}`;
  }).join(" &nbsp;|&nbsp; ");
  return `${sheetHeader(meta, "Whole semester (Prelim, Midterm, Finals)")}<table class="sheet">${cols}<thead>${head1}${head2}</thead><tbody>${body}${tot}</tbody></table><div class="legend">${windows}</div>`;
}

function docPages(doc: SheetDoc, options: SheetOptions): string[] {
  const { report, meta } = doc;
  const pages = [...(doc.terms ? [termPage(doc.terms, meta)] : []), ...datePages(report, meta, options)];
  const multi = pages.length > 1;
  const legend = `<div class="legend">P = Present, L = Late (counts as attended), A = Absent, blank = not marked.${report.cancelledDates.length ? ` No class on ${esc(report.cancelledDates.map(formatShort).join(", "))} (not counted).` : ""}${multi && report.dates.length ? " Totals cover the whole period." : ""}</div>`;
  return pages.map((page, i) => {
    const last = i === pages.length - 1;
    return `${page}${last ? `${summaryLine(report)}${legend}${signature(meta)}` : ""}${multi ? `<div class="pg">${esc(classTag(meta))}, page ${i + 1} of ${pages.length}</div>` : ""}`;
  });
}

/**
 * The paper class record as a web page, for one or many classes (each class
 * starts on a new sheet). With `preview`, it is fitted to the preview box
 * and does not open the print dialog.
 */
export function sheetsHtml(docs: SheetDoc[], options: SheetOptions = {}, mode: { preview?: boolean } = {}): string {
  const paper = options.paper ?? "letter";
  const pages = docs.flatMap((d) => docPages(d, options)).map((p) => `<section class="page">${p}</section>`).join("");
  const title = docs.length === 1 ? `${classTag(docs[0].meta)} ${docs[0].report.label}` : `Attendance sheets (${docs.length} classes)`;
  const script = mode.preview
    ? `<script>function fit(){var w=document.querySelector('.page');if(!w)return;var s=Math.min(1,(window.innerWidth-28)/w.offsetWidth);document.body.style.zoom=s}window.addEventListener('load',fit);window.addEventListener('resize',fit)</script>`
    : `<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},300)})</script>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${sheetStyle(paper)}</style></head><body>${pages || '<section class="page"><div class="empty">Nothing to show.</div></section>'}${script}</body></html>`;
}

/** One class (kept for callers that print a single sheet). */
export function classSheetHtml(input: SheetDoc & { options?: SheetOptions }): string {
  return sheetsHtml([{ meta: input.meta, report: input.report, terms: input.terms }], input.options ?? {});
}

export { formatDay };
