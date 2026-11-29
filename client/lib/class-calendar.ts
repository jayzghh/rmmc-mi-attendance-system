/**
 * Class Calendar: for every class and every day of a week, did the class
 * meet and was attendance taken? Pure and tested (class-calendar.test.ts).
 *
 * Cell states
 * - taken     a held session exists (shows its attendance %)
 * - extra     a held session on a day the class is not scheduled
 * - noclass   the instructor marked "No class / Cancelled", or the school
 *             calendar has a holiday / class suspension that day
 * - missed    scheduled, the day has passed, nothing recorded
 * - pending   scheduled today, start time passed, nothing recorded yet
 * - upcoming  scheduled later today or in the future
 * - before    scheduled before the class existed in the system
 * - none      not a class day
 */
import { normalizeStatus, type AcademySnapshot } from "@/lib/academic";
import { toKey, weekRange } from "@/lib/attendance-report";
import { timeRange } from "@/lib/time-format";

export type CellState = "taken" | "extra" | "noclass" | "missed" | "pending" | "upcoming" | "before" | "none";

export type CalendarCell = {
  date: string;
  state: CellState;
  sessionId: string | null;
  present: number;
  late: number;
  absent: number;
  rate: number | null;
};

export type CalendarRow = {
  classId: string;
  subjectCode: string;
  subjectName: string;
  section: string;
  instructorId: string | null;
  instructorName: string;
  schedule: string;
  enrolled: number;
  cells: CalendarCell[];
};

const DAY_WORDS: Array<[RegExp, number]> = [
  [/^su/, 0], [/^mo|^m$/, 1], [/^tu|^t$/, 2], [/^we|^w$/, 3], [/^th|^h$|^r$/, 4], [/^fr|^f$/, 5], [/^sa|^s$/, 6],
];

/** "Monday", "Mon/Wed", "Tue & Thu", "MWF", "TTh" → weekday numbers (0 = Sunday). */
export function weekdaysOf(day: string | null | undefined): number[] {
  const raw = (day ?? "").trim();
  if (!raw) return [];
  const parts = raw.split(/[\s,/&+-]+|\band\b/i).map((p) => p.trim().toLowerCase()).filter(Boolean);
  const out = new Set<number>();
  for (const part of parts) {
    const word = part.replace(/[^a-z]/g, "");
    if (word.length >= 2) {
      const hit = DAY_WORDS.find(([re]) => re.test(word));
      if (hit) {
        out.add(hit[1]);
        continue;
      }
    }
    // Compact letters like "MWF" or "TTh".
    const compact = part.replace(/th/gi, "R").toUpperCase();
    if (/^[MTWRFS]+$/.test(compact)) {
      for (const ch of compact) out.add({ M: 1, T: 2, W: 3, R: 4, F: 5, S: 6 }[ch as "M"] as number);
    }
  }
  return [...out].sort();
}

export function weekDates(anchor: string, days = 7): string[] {
  const { from } = weekRange(anchor);
  const [y, m, d] = from.split("-").map(Number);
  return Array.from({ length: days }, (_, i) => toKey(new Date(y, m - 1, d + i)));
}

const minutes = (t: string | null | undefined) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export function buildCalendar(
  snapshot: Pick<AcademySnapshot, "classes" | "subjects" | "rosters" | "sessions" | "records" | "directory"> & { cancelledSessions?: AcademySnapshot["cancelledSessions"] },
  dates: string[],
  now: Date,
  /** Holidays and class suspensions from the school calendar (optional). */
  closedOn?: (departmentId: string | null | undefined, date: string) => { title: string } | null
): CalendarRow[] {
  const today = toKey(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const subjects = new Map(snapshot.subjects.map((s) => [s.id, s]));
  const directory = new Map(snapshot.directory.map((d) => [d.id, d]));
  const held = new Map<string, string>(); // class|date -> session id
  for (const s of snapshot.sessions) if (s.attendance_date) held.set(`${s.class_id}|${s.attendance_date}`, s.id);
  const cancelled = new Set((snapshot.cancelledSessions ?? []).map((s) => `${s.class_id}|${s.attendance_date}`));
  const tallies = new Map<string, { p: number; l: number; a: number }>();
  for (const r of snapshot.records) {
    const t = tallies.get(r.session_id) ?? { p: 0, l: 0, a: 0 };
    const st = normalizeStatus(r.status);
    if (st === "Present") t.p += 1;
    else if (st === "Late") t.l += 1;
    else if (st === "Absent") t.a += 1;
    tallies.set(r.session_id, t);
  }

  return snapshot.classes
    .map((c) => {
      const days = weekdaysOf(c.day);
      const created = c.created_at ? toKey(new Date(c.created_at)) : "";
      const start = minutes(c.start_time);
      const subject = subjects.get(c.subject_id);
      const cells = dates.map<CalendarCell>((date) => {
        const key = `${c.id}|${date}`;
        const [y, m, d] = date.split("-").map(Number);
        const scheduled = days.includes(new Date(y, m - 1, d).getDay());
        const sid = held.get(key) ?? null;
        if (sid) {
          const t = tallies.get(sid) ?? { p: 0, l: 0, a: 0 };
          const marks = t.p + t.l + t.a;
          return { date, state: scheduled ? "taken" : "extra", sessionId: sid, present: t.p, late: t.l, absent: t.a, rate: marks ? Math.round(((t.p + t.l) / marks) * 1000) / 10 : null };
        }
        const base = { date, sessionId: null, present: 0, late: 0, absent: 0, rate: null };
        if (cancelled.has(key)) return { ...base, state: "noclass" };
        if (!scheduled) return { ...base, state: "none" };
        if (closedOn?.(c.department_id ?? null, date)) return { ...base, state: "noclass" };
        if (created && date < created) return { ...base, state: "before" };
        if (date > today) return { ...base, state: "upcoming" };
        if (date === today) return { ...base, state: start !== null && nowMin < start ? "upcoming" : "pending" };
        return { ...base, state: "missed" };
      });
      const instructorName = (c.instructor_id && directory.get(c.instructor_id)?.name) || "";
      return {
        classId: c.id,
        subjectCode: subject?.subject_code ?? "",
        subjectName: subject?.subject_name ?? "",
        section: [c.year_level, c.set_name ? `Set ${c.set_name}` : ""].filter(Boolean).join(" "),
        instructorId: c.instructor_id ?? null,
        instructorName,
        schedule: [c.day, c.start_time && c.end_time ? timeRange(c.start_time, c.end_time) : ""].filter(Boolean).join(", "),
        enrolled: (snapshot.rosters.get(c.id) ?? []).length,
        cells,
      };
    })
    .sort((a, b) => a.subjectCode.localeCompare(b.subjectCode) || a.section.localeCompare(b.section));
}

export function calendarTotals(rows: CalendarRow[]) {
  const t = { scheduled: 0, taken: 0, noclass: 0, missed: 0, pending: 0, extra: 0 };
  for (const r of rows)
    for (const c of r.cells) {
      if (c.state === "taken" || c.state === "noclass" || c.state === "missed" || c.state === "pending") t.scheduled += 1;
      if (c.state === "taken") t.taken += 1;
      if (c.state === "noclass") t.noclass += 1;
      if (c.state === "missed") t.missed += 1;
      if (c.state === "pending") t.pending += 1;
      if (c.state === "extra") t.extra += 1;
    }
  return t;
}

export type TermProgress = {
  classId: string;
  /** Class days with attendance saved (incl. extra days). */
  taken: number;
  /** Class days that passed with no attendance. */
  missed: number;
  /** Cancelled days, holidays and suspensions (not counted). */
  noclass: number;
  /** Class days so far that needed attendance (taken on schedule + missed + waiting today). */
  due: number;
  missedDates: string[];
  lastTaken: string | null;
  waitingToday: boolean;
  /** Every class day so far, oldest first (taken, extra, missed, no class, waiting): the class's register. */
  days: Array<{ date: string; state: Extract<CellState, "taken" | "extra" | "missed" | "noclass" | "pending">; present: number; late: number; absent: number }>;
};

/**
 * Every class across the term so far: how many class days took attendance
 * and which were missed. The term starts at the earliest attendance, "No
 * class" day or class creation in the data (at most `maxDays` back).
 */
export function termProgress(
  snapshot: Parameters<typeof buildCalendar>[0],
  now: Date,
  closedOn?: Parameters<typeof buildCalendar>[3],
  maxDays = 200
): Map<string, TermProgress> {
  const today = toKey(now);
  const floor = toKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - maxDays));
  const starts = [
    ...snapshot.sessions.map((s) => s.attendance_date ?? ""),
    ...(snapshot.cancelledSessions ?? []).map((s) => s.attendance_date ?? ""),
    ...snapshot.classes.map((c) => (c.created_at ? toKey(new Date(c.created_at)) : "")),
  ].filter((d) => d && d <= today);
  const start = starts.length ? starts.reduce((a, b) => (a < b ? a : b)) : today;
  const from = start < floor ? floor : start;
  const dates: string[] = [];
  const [y, m, d] = from.split("-").map(Number);
  for (let i = 0; ; i += 1) {
    const key = toKey(new Date(y, m - 1, d + i));
    if (key > today) break;
    dates.push(key);
  }
  const out = new Map<string, TermProgress>();
  for (const row of buildCalendar(snapshot, dates, now, closedOn)) {
    const t: TermProgress = { classId: row.classId, taken: 0, missed: 0, noclass: 0, due: 0, missedDates: [], lastTaken: null, waitingToday: false, days: [] };
    for (const c of row.cells) {
      if (c.state === "taken" || c.state === "extra" || c.state === "missed" || c.state === "noclass" || c.state === "pending") {
        t.days.push({ date: c.date, state: c.state, present: c.present, late: c.late, absent: c.absent });
      }
      if (c.state === "taken" || c.state === "extra") {
        t.taken += 1;
        t.lastTaken = c.date;
        if (c.state === "taken") t.due += 1;
      } else if (c.state === "missed") {
        t.missed += 1;
        t.due += 1;
        t.missedDates.push(c.date);
      } else if (c.state === "pending") {
        t.due += 1;
        t.waitingToday = true;
      } else if (c.state === "noclass") t.noclass += 1;
    }
    out.set(row.classId, t);
  }
  return out;
}
