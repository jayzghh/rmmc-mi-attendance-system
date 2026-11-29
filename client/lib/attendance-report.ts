/**
 * Attendance reports for any period: a grading period (Prelim, Midterm,
 * Finals), one date, a week, a month, a date range, hand-picked dates, or
 * the whole semester. Pure functions (no
 * database calls) so instructors, department heads and the top admin all
 * get the same numbers, and every rule is tested in attendance-report.test.ts.
 *
 * Counting rules (same as academic.ts):
 * - Present and Late count as attended. Absent does not.
 * - Only held sessions dated today or earlier count. Cancelled days never count.
 * - A student with no mark on a held date shows "—" and is not counted.
 *
 * Absence limit (school rule): a student reaches the limit in a subject at
 * 4 absences, or 3 absences in a row. One step before that is a warning.
 * Both numbers can be changed in Settings (stored per browser).
 */
import { normalizeStatus, type DbSession } from "@/lib/academic";

// ---------------------------------------------------------------- periods

/** Grading periods inside ONE semester. They are never separate semesters. */
export type Term = "prelim" | "midterm" | "finals";
export const TERMS: Term[] = ["prelim", "midterm", "finals"];
export const TERM_LABEL: Record<Term, string> = { prelim: "Prelim", midterm: "Midterm", finals: "Finals" };
/** Weeks in Prelim and in Midterm. Finals runs from week 9 to the end of the semester. */
export const TERM_WEEKS = 4;

export type ReportPeriod =
  | { kind: "all" }
  /** A grading period. Without from/to it is worked out per class from its first meeting. */
  | { kind: "term"; term: Term; from?: string; to?: string }
  | { kind: "date"; date: string }
  | { kind: "week"; date: string }
  | { kind: "month"; month: string }
  | { kind: "range"; from: string; to: string }
  | { kind: "dates"; dates: string[] };

const pad = (n: number) => String(n).padStart(2, "0");

function parseKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function toKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Monday to Sunday week that contains `date`. */
export function weekRange(date: string): { from: string; to: string } {
  const d = parseKey(date);
  const offset = (d.getDay() + 6) % 7; // Monday = 0
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6);
  return { from: toKey(from), to: toKey(to) };
}

function addDays(date: string, days: number): string {
  const d = parseKey(date);
  return toKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

export type TermWindow = { term: Term; from: string; to: string | null };

/**
 * Prelim, Midterm and Finals of one class: 4-week blocks counted from the
 * class's first meeting of the semester (week 1). Finals has no end date:
 * it runs until the last class of the semester.
 */
export function gradingWindows(firstDate: string): TermWindow[] {
  const len = TERM_WEEKS * 7;
  return [
    { term: "prelim", from: firstDate, to: addDays(firstDate, len - 1) },
    { term: "midterm", from: addDays(firstDate, len), to: addDays(firstDate, 2 * len - 1) },
    { term: "finals", from: addDays(firstDate, 2 * len), to: null },
  ];
}

/**
 * Turns a grading period into plain dates for one class. Dates the user
 * typed win over the automatic ones. Other periods come back unchanged.
 */
export function resolvePeriod(period: ReportPeriod, firstDate: string | null): ReportPeriod {
  if (period.kind !== "term") return period;
  const auto = firstDate ? gradingWindows(firstDate).find((w) => w.term === period.term) ?? null : null;
  const from = period.from || auto?.from || "";
  const to = period.to || auto?.to || (from ? "9999-12-31" : "");
  if (!from) return { kind: "dates", dates: [] };
  return { kind: "range", from, to };
}

export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(last)}` };
}

/** True when the date belongs to the period. */
export function inPeriod(period: ReportPeriod, date: string): boolean {
  if (!date) return false;
  switch (period.kind) {
    case "all":
      return true;
    case "term": {
      if (!period.from && !period.to) return true;
      return (!period.from || date >= period.from) && (!period.to || date <= period.to);
    }
    case "date":
      return date === period.date;
    case "dates":
      return period.dates.includes(date);
    case "week": {
      const r = weekRange(period.date);
      return date >= r.from && date <= r.to;
    }
    case "month": {
      const r = monthRange(period.month);
      return date >= r.from && date <= r.to;
    }
    case "range": {
      const from = period.from <= period.to ? period.from : period.to;
      const to = period.from <= period.to ? period.to : period.from;
      return date >= from && date <= to;
    }
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Oct 27, 2026" */
export function formatDay(date: string): string {
  if (!date) return "";
  const d = parseKey(date);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

/** "11/10/2026", the way the paper attendance sheet writes dates. */
export function formatNumeric(date: string): string {
  if (!date) return "";
  const d = parseKey(date);
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;
}

/** "Oct 27" (short column header) */
export function formatShort(date: string): string {
  const d = parseKey(date);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

export function weekdayShort(date: string): string {
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][parseKey(date).getDay()];
}

export function spanLabel(from: string, to: string): string {
  const a = parseKey(from);
  const b = parseKey(to);
  if (from === to) return formatDay(from);
  if (a.getFullYear() === b.getFullYear()) {
    if (a.getMonth() === b.getMonth()) return `${MONTHS[a.getMonth()]} ${a.getDate()}–${b.getDate()}, ${a.getFullYear()}`;
    return `${MONTHS[a.getMonth()]} ${a.getDate()} – ${MONTHS[b.getMonth()]} ${b.getDate()}, ${a.getFullYear()}`;
  }
  return `${formatDay(from)} – ${formatDay(to)}`;
}

/** Human label for the period, e.g. "Week of Oct 26–Nov 1, 2026". */
export function periodLabel(period: ReportPeriod): string {
  switch (period.kind) {
    case "all":
      return "Whole semester";
    case "term":
      return period.from && period.to ? `${TERM_LABEL[period.term]} (${spanLabel(period.from, period.to)})` : TERM_LABEL[period.term];
    case "date":
      return formatDay(period.date);
    case "week": {
      const r = weekRange(period.date);
      return `Week of ${spanLabel(r.from, r.to)}`;
    }
    case "month": {
      const [y, m] = period.month.split("-").map(Number);
      return `${MONTHS_LONG[(m || 1) - 1]} ${y}`;
    }
    case "range":
      return spanLabel(period.from <= period.to ? period.from : period.to, period.from <= period.to ? period.to : period.from);
    case "dates": {
      const sorted = [...period.dates].sort();
      if (sorted.length === 0) return "No dates chosen";
      if (sorted.length <= 3) return sorted.map(formatShort).join(", ") + `, ${parseKey(sorted[sorted.length - 1]).getFullYear()}`;
      return `${sorted.length} chosen dates (${formatShort(sorted[0])} – ${formatDay(sorted[sorted.length - 1])})`;
    }
  }
}

/** Short file-name friendly slug of the period. */
export function periodSlug(period: ReportPeriod): string {
  switch (period.kind) {
    case "all":
      return "whole-semester";
    case "term":
      return period.term;
    case "date":
      return period.date;
    case "week": {
      const r = weekRange(period.date);
      return `week-${r.from}`;
    }
    case "month":
      return period.month;
    case "range":
      return `${period.from}_to_${period.to}`;
    case "dates":
      return `${period.dates.length}-dates`;
  }
}

// ---------------------------------------------------------------- absence limit

export type AbsenceRules = { maxAbsences: number; maxConsecutive: number };
export const DEFAULT_ABSENCE_RULES: AbsenceRules = { maxAbsences: 4, maxConsecutive: 3 };
const RULES_KEY = "rmmc-absence-rules";
export const absenceRulesUpdatedEvent = "rmmc-absence-rules-updated";

export function readAbsenceRules(): AbsenceRules {
  try {
    const raw = JSON.parse(localStorage.getItem(RULES_KEY) || "null") as Partial<AbsenceRules> | null;
    const maxAbsences = Number(raw?.maxAbsences);
    const maxConsecutive = Number(raw?.maxConsecutive);
    return {
      maxAbsences: Number.isFinite(maxAbsences) && maxAbsences >= 1 ? Math.round(maxAbsences) : DEFAULT_ABSENCE_RULES.maxAbsences,
      maxConsecutive: Number.isFinite(maxConsecutive) && maxConsecutive >= 1 ? Math.round(maxConsecutive) : DEFAULT_ABSENCE_RULES.maxConsecutive,
    };
  } catch {
    return { ...DEFAULT_ABSENCE_RULES };
  }
}

export function saveAbsenceRules(rules: AbsenceRules): void {
  try {
    localStorage.setItem(RULES_KEY, JSON.stringify(rules));
    window.dispatchEvent(new Event(absenceRulesUpdatedEvent));
  } catch {
    /* ignore */
  }
}

export type StandingLevel = "none" | "ok" | "warning" | "limit";

export type Standing = {
  level: StandingLevel;
  absences: number;
  /** Longest run of absences in a row. */
  longestRun: number;
  /** Absences in a row at the end (most recent dates). */
  currentRun: number;
  /** Absences left before the limit (0 when reached). */
  left: number;
  /** One plain sentence, e.g. "3 absences — 1 more reaches the limit". */
  note: string;
};

/**
 * Standing of ONE student in ONE subject from that subject's marks in date
 * order. Uses absence counts, not percentages, so a student is never called
 * critical just because only one or two classes have been held.
 */
export function absenceStanding(statusesInDateOrder: Array<string | null | undefined>, rules: AbsenceRules = DEFAULT_ABSENCE_RULES): Standing {
  let absences = 0;
  let run = 0;
  let longestRun = 0;
  let marks = 0;
  for (const raw of statusesInDateOrder) {
    if (raw === null || raw === undefined || raw === "") continue;
    const s = normalizeStatus(raw);
    if (s === "Excused") continue;
    marks += 1;
    if (s === "Absent") {
      absences += 1;
      run += 1;
      longestRun = Math.max(longestRun, run);
    } else {
      run = 0;
    }
  }
  const left = Math.max(0, rules.maxAbsences - absences);
  if (marks === 0) return { level: "none", absences, longestRun, currentRun: run, left, note: "No attendance recorded yet" };
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (absences >= rules.maxAbsences) {
    return { level: "limit", absences, longestRun, currentRun: run, left: 0, note: `${plural(absences, "absence")} — reached the ${rules.maxAbsences}-absence limit` };
  }
  if (longestRun >= rules.maxConsecutive) {
    return { level: "limit", absences, longestRun, currentRun: run, left, note: `${longestRun} absences in a row — reached the limit of ${rules.maxConsecutive} in a row` };
  }
  if (absences === rules.maxAbsences - 1) {
    return { level: "warning", absences, longestRun, currentRun: run, left, note: `${plural(absences, "absence")} — 1 more reaches the limit` };
  }
  if (run === rules.maxConsecutive - 1 && run > 0) {
    return { level: "warning", absences, longestRun, currentRun: run, left, note: `${run} absences in a row — 1 more in a row reaches the limit` };
  }
  return { level: "ok", absences, longestRun, currentRun: run, left, note: absences === 0 ? "No absences" : `${plural(absences, "absence")} · ${left} left` };
}

export const STANDING_TEXT: Record<StandingLevel, string> = {
  none: "No records",
  ok: "In good standing",
  warning: "Warning",
  limit: "Reached limit",
};

export function worstStanding(levels: StandingLevel[]): StandingLevel {
  const order: StandingLevel[] = ["none", "ok", "warning", "limit"];
  return levels.reduce<StandingLevel>((worst, l) => (order.indexOf(l) > order.indexOf(worst) ? l : worst), "none");
}

// ---------------------------------------------------------------- class report

export type Mark = "P" | "L" | "A" | "";

export type ReportStudent = { id: string; number: string; name: string };

export type ReportRow = {
  id: string;
  number: string;
  name: string;
  /** One mark per report date, same order as ClassReport.dates. */
  marks: Mark[];
  present: number;
  late: number;
  absent: number;
  /** null when the student has no mark in the period. */
  rate: number | null;
  /** Standing over the WHOLE subject so far (not only this period). */
  standing: Standing;
};

export type ClassReport = {
  period: ReportPeriod;
  /** Dates of a grading period for this class (null for other periods). */
  window: { from: string; to: string | null } | null;
  /** Period in words, with the grading-period dates filled in. */
  label: string;
  /** Held dates inside the period, oldest first. */
  dates: string[];
  /** Cancelled dates inside the period (not counted). */
  cancelledDates: string[];
  rows: ReportRow[];
  totals: { present: number; late: number; absent: number; marks: number; rate: number | null };
  /** Per date: how many were present/late/absent. */
  perDate: Array<{ date: string; present: number; late: number; absent: number; rate: number | null }>;
};

const toMark = (raw: string | null | undefined): Mark => {
  if (raw === null || raw === undefined || raw === "") return "";
  const s = normalizeStatus(raw);
  if (s === "Present") return "P";
  if (s === "Late") return "L";
  if (s === "Absent") return "A";
  return "";
};

export const rateOf = (attended: number, total: number): number | null =>
  total > 0 ? Math.round((attended / total) * 1000) / 10 : null;

/**
 * Build the report of one class for a period.
 * `marks(sessionId, studentId)` returns the stored status (or undefined).
 */
export function buildClassReport(input: {
  sessions: Array<Pick<DbSession, "id" | "attendance_date">>;
  cancelled?: Array<Pick<DbSession, "attendance_date">>;
  roster: ReportStudent[];
  statusOf: (sessionId: string, studentId: string) => string | null | undefined;
  period: ReportPeriod;
  today: string;
  rules?: AbsenceRules;
}): ClassReport {
  const rules = input.rules ?? DEFAULT_ABSENCE_RULES;
  // One session per date; held dates up to today.
  const byDate = new Map<string, string>();
  for (const s of input.sessions) {
    const d = s.attendance_date;
    if (!d || d > input.today) continue;
    if (!byDate.has(d)) byDate.set(d, s.id);
  }
  const allDates = [...byDate.keys()].sort();
  const allCancelled = (input.cancelled ?? []).map((s) => s.attendance_date ?? "").filter((d) => d && d <= input.today);
  // Week 1 starts at the first scheduled meeting, held or not.
  const firstDate = [...allDates, ...allCancelled].sort()[0] ?? null;
  const effective = resolvePeriod(input.period, firstDate);
  const window = input.period.kind === "term" && effective.kind === "range" ? { from: effective.from, to: effective.to === "9999-12-31" ? null : effective.to } : null;
  const dates = allDates.filter((d) => inPeriod(effective, d));
  const cancelledDates = [...new Set(allCancelled.filter((d) => inPeriod(effective, d)))].sort();

  const rows: ReportRow[] = input.roster.map((st) => {
    const marks = dates.map((d) => toMark(input.statusOf(byDate.get(d) as string, st.id)));
    const present = marks.filter((m) => m === "P").length;
    const late = marks.filter((m) => m === "L").length;
    const absent = marks.filter((m) => m === "A").length;
    const whole = allDates.map((d) => input.statusOf(byDate.get(d) as string, st.id));
    return {
      id: st.id,
      number: st.number,
      name: st.name,
      marks,
      present,
      late,
      absent,
      rate: rateOf(present + late, present + late + absent),
      standing: absenceStanding(whole, rules),
    };
  });

  const sum = (f: (r: ReportRow) => number) => rows.reduce((n, r) => n + f(r), 0);
  const present = sum((r) => r.present);
  const late = sum((r) => r.late);
  const absent = sum((r) => r.absent);
  const perDate = dates.map((d, i) => {
    const p = rows.filter((r) => r.marks[i] === "P").length;
    const l = rows.filter((r) => r.marks[i] === "L").length;
    const a = rows.filter((r) => r.marks[i] === "A").length;
    return { date: d, present: p, late: l, absent: a, rate: rateOf(p + l, p + l + a) };
  });
  let label = periodLabel(input.period);
  if (input.period.kind === "term") {
    const name = TERM_LABEL[input.period.term];
    if (!window) label = `${name} (no classes recorded yet)`;
    else if (window.to) label = `${name} (${spanLabel(window.from, window.to)})`;
    else label = `${name} (from ${formatDay(window.from)})`;
  }
  return {
    period: input.period,
    window,
    label,
    dates,
    cancelledDates,
    rows: [...rows].sort((a, b) => a.name.localeCompare(b.name)),
    totals: { present, late, absent, marks: present + late + absent, rate: rateOf(present + late, present + late + absent) },
    perDate,
  };
}

type ReportInput = Parameters<typeof buildClassReport>[0];

/** Prelim, Midterm, Finals and the whole semester of one class, in one go. */
export function buildTermReports(input: Omit<ReportInput, "period">): Record<Term | "all", ClassReport> {
  return {
    prelim: buildClassReport({ ...input, period: { kind: "term", term: "prelim" } }),
    midterm: buildClassReport({ ...input, period: { kind: "term", term: "midterm" } }),
    finals: buildClassReport({ ...input, period: { kind: "term", term: "finals" } }),
    all: buildClassReport({ ...input, period: { kind: "all" } }),
  };
}

export type ReportMeta = {
  title: string;
  subject: string;
  section: string;
  instructor: string;
  department?: string;
  generatedBy?: string;
  generatedAt?: Date;
};

/** CSV (opens in Excel): header block, then one row per student with each date. */
export function classReportCsv(report: ClassReport, meta: ReportMeta): string {
  const cell = (v: string | number) => {
    const text = String(v ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines: Array<Array<string | number>> = [
    [meta.title],
    ["Subject", meta.subject],
    ["Section", meta.section],
    ["Instructor", meta.instructor],
    ...(meta.department ? [["Department", meta.department]] : []),
    ["Period", periodLabel(report.period)],
    ["Classes held", report.dates.length],
    ...(report.cancelledDates.length ? [["No class (not counted)", report.cancelledDates.map(formatShort).join("; ")]] : []),
    ["Generated", (meta.generatedAt ?? new Date()).toLocaleString()],
    [],
    ["#", "Student ID", "Student name", ...report.dates.map((d) => `${weekdayShort(d)} ${formatShort(d)}`), "Present", "Late", "Absent", "Attendance %", "Standing (whole subject)"],
    ...report.rows.map((r, i) => [
      i + 1,
      r.number,
      r.name,
      ...r.marks.map((m) => m || "—"),
      r.present,
      r.late,
      r.absent,
      r.rate === null ? "—" : `${r.rate}%`,
      r.standing.note,
    ]),
    [],
    ["", "", "Totals", ...report.perDate.map((p) => (p.rate === null ? "—" : `${p.rate}%`)), report.totals.present, report.totals.late, report.totals.absent, report.totals.rate === null ? "—" : `${report.totals.rate}%`, ""],
    [],
    ["Legend", "P = Present, L = Late (counts as attended), A = Absent, — = no mark"],
  ];
  return lines.map((r) => r.map(cell).join(",")).join("\r\n");
}

/** Today's (unsaved) marks folded into a student's live percentage. */
export function liveRate(input: {
  saved: Array<{ date: string; status: string }>;
  heldDates: string[];
  date: string;
  current: string | null | undefined;
  includeCurrent: boolean;
}): { rate: number | null; classes: number; attended: number } {
  const byDate = new Map<string, string>();
  for (const r of input.saved) if (input.heldDates.includes(r.date)) byDate.set(r.date, r.status);
  const dates = new Set(input.heldDates);
  if (input.includeCurrent && input.date) {
    dates.add(input.date);
    byDate.set(input.date, input.current || "Absent");
  }
  let attended = 0;
  let counted = 0;
  for (const d of dates) {
    const s = byDate.get(d);
    if (!s) continue;
    const n = normalizeStatus(s);
    if (n === "Excused") continue;
    counted += 1;
    if (n === "Present" || n === "Late") attended += 1;
  }
  return { rate: rateOf(attended, counted), classes: dates.size, attended };
}
