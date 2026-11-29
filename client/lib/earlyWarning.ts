/**
 * Early-warning monitor: pure detection logic (no network, no React).
 *
 * 1. Missed classes  - a class was scheduled on a weekday, but nobody saved
 *    attendance and nobody marked "no class held" for that date.
 * 2. At-risk students - 3+ absences in a row in one class (streak), or an
 *    overall attendance rate under the threshold.
 *
 * Counting rules follow client/lib/academic.ts: only held sessions count,
 * cancelled sessions are "accounted for", future dates never count, and only
 * Present + Late are attended.
 */
import type { AcademySnapshot, DbClass, DbSession } from "@/lib/academic";
import { normalizeStatus, todayKey } from "@/lib/academic";

export const DEFAULT_LOOKBACK_DAYS = 14;
export const DEFAULT_STREAK_LENGTH = 3;
export const DEFAULT_MIN_RECORDS_FOR_RATE = 3;
/** Attendance % under which a student is flagged when no admin threshold applies (instructor view). */
export const DEFAULT_RISK_THRESHOLD = 75;

export type EarlyWarningInput = Pick<
  AcademySnapshot,
  "classes" | "subjects" | "rosters" | "sessions" | "cancelledSessions" | "records" | "directory"
>;

export interface MissedClass {
  key: string;
  classId: string;
  subjectCode: string;
  subjectName: string;
  set: string;
  instructorId: string | null;
  instructorName: string | null;
  /** YYYY-MM-DD of the class meeting nobody recorded. */
  date: string;
  dayName: string;
}

export type RiskReason = "streak" | "low-rate" | "both";

export interface AtRiskStudent {
  key: string;
  studentId: string;
  studentNumber: string;
  name: string;
  /** Class where the absence streak happened (empty for a pure low-rate alert). */
  classId: string;
  subjectCode: string;
  consecutiveAbsences: number;
  /** Overall attendance % across all held sessions. */
  rate: number;
  recorded: number;
  reason: RiskReason;
}

export interface EarlyWarningResult {
  missed: MissedClass[];
  atRisk: AtRiskStudent[];
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Monday" / "mon" / " MON. " -> 1. Unknown text -> null. */
export function weekdayIndex(day: string | null | undefined): number | null {
  const text = (day ?? "").trim().toLowerCase().replace(/[^a-z]/g, "");
  if (text.length < 3) return null;
  const idx = DAY_NAMES.findIndex((name) => name.toLowerCase().startsWith(text.slice(0, 3)));
  return idx >= 0 ? idx : null;
}

function parseKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function toKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(key: string, days: number): string {
  const date = parseKey(key);
  date.setDate(date.getDate() + days);
  return toKey(date);
}

/**
 * Dates a weekly class should have met: the given weekday, strictly before
 * today, no earlier than the class was created and no older than the lookback.
 */
export function expectedClassDates(
  weekday: number,
  createdKey: string | null,
  today: string,
  lookbackDays: number = DEFAULT_LOOKBACK_DAYS
): string[] {
  let start = addDays(today, -lookbackDays);
  if (createdKey && createdKey > start) start = createdKey;
  const out: string[] = [];
  for (let cursor = start; cursor < today; cursor = addDays(cursor, 1)) {
    if (parseKey(cursor).getDay() === weekday) out.push(cursor);
  }
  return out;
}

function createdDateKey(c: DbClass): string | null {
  const raw = c.created_at;
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return toKey(parsed);
}

export function findMissedClasses(
  input: EarlyWarningInput,
  today: string,
  lookbackDays: number = DEFAULT_LOOKBACK_DAYS
): MissedClass[] {
  const subjects = new Map(input.subjects.map((s) => [s.id, s]));
  const directory = new Map(input.directory.map((d) => [d.id, d]));
  const accounted = new Map<string, Set<string>>();
  const mark = (s: DbSession) => {
    if (!s.attendance_date) return;
    const set = accounted.get(s.class_id) ?? new Set<string>();
    set.add(s.attendance_date);
    accounted.set(s.class_id, set);
  };
  input.sessions.forEach(mark);
  input.cancelledSessions.forEach(mark);

  const out: MissedClass[] = [];
  for (const c of input.classes) {
    const weekday = weekdayIndex(c.day);
    if (weekday === null) continue;
    // A class with nobody enrolled cannot have attendance taken.
    if ((input.rosters.get(c.id)?.length ?? 0) === 0) continue;
    const done = accounted.get(c.id);
    const instructorId = c.instructor_id ?? null;
    for (const date of expectedClassDates(weekday, createdDateKey(c), today, lookbackDays)) {
      if (done?.has(date)) continue;
      const subject = subjects.get(c.subject_id);
      out.push({
        key: `missed:${c.id}:${date}`,
        classId: c.id,
        subjectCode: subject?.subject_code ?? "",
        subjectName: subject?.subject_name ?? "",
        set: c.set_name ?? "",
        instructorId,
        instructorName: (instructorId && directory.get(instructorId)?.name) || null,
        date,
        dayName: DAY_NAMES[weekday],
      });
    }
  }
  return out.sort((a, b) => (a.date === b.date ? a.subjectCode.localeCompare(b.subjectCode) : b.date.localeCompare(a.date)));
}

export function findAtRiskStudents(
  input: EarlyWarningInput,
  today: string,
  options: { threshold: number; streakLength?: number; minRecordsForRate?: number }
): AtRiskStudent[] {
  const streakLength = options.streakLength ?? DEFAULT_STREAK_LENGTH;
  const minRecords = options.minRecordsForRate ?? DEFAULT_MIN_RECORDS_FOR_RATE;
  const subjects = new Map(input.subjects.map((s) => [s.id, s]));
  const classById = new Map(input.classes.map((c) => [c.id, c]));

  // Held sessions up to today only (future dates never count).
  const heldSessions = input.sessions.filter((s) => s.attendance_date && s.attendance_date <= today);
  const sessionById = new Map(heldSessions.map((s) => [s.id, s]));

  // student -> class -> [{date, status}]
  const perStudent = new Map<string, Map<string, Array<{ date: string; status: string }>>>();
  for (const r of input.records) {
    const session = sessionById.get(r.session_id);
    if (!session || !session.attendance_date) continue;
    const perClass = perStudent.get(r.student_id) ?? new Map<string, Array<{ date: string; status: string }>>();
    const list = perClass.get(session.class_id) ?? [];
    list.push({ date: session.attendance_date, status: normalizeStatus(r.status) });
    perClass.set(session.class_id, list);
    perStudent.set(r.student_id, perClass);
  }

  const studentById = new Map(
    [...input.rosters.values()].flat().map((s) => [s.id, s])
  );
  const out: AtRiskStudent[] = [];

  for (const [studentId, perClass] of perStudent) {
    const student = studentById.get(studentId);
    if (!student) continue;

    let attended = 0;
    let total = 0;
    let bestStreak = 0;
    let streakClassId = "";
    for (const [classId, list] of perClass) {
      list.sort((a, b) => a.date.localeCompare(b.date));
      for (const entry of list) {
        total += 1;
        if (entry.status === "Present" || entry.status === "Late") attended += 1;
      }
      // Trailing run of Absent = "currently absent N times in a row".
      let run = 0;
      for (let i = list.length - 1; i >= 0 && list[i].status === "Absent"; i -= 1) run += 1;
      if (run > bestStreak) {
        bestStreak = run;
        streakClassId = classId;
      }
    }

    const rate = total > 0 ? Math.round((attended / total) * 1000) / 10 : 0;
    const hasStreak = bestStreak >= streakLength;
    const lowRate = total >= minRecords && rate < options.threshold;
    if (!hasStreak && !lowRate) continue;

    const cls = streakClassId ? classById.get(streakClassId) : undefined;
    out.push({
      key: `risk:${studentId}:${hasStreak ? "streak" : "rate"}`,
      studentId,
      studentNumber: student.student_number,
      name: student.full_name,
      classId: hasStreak ? streakClassId : "",
      subjectCode: hasStreak && cls ? subjects.get(cls.subject_id)?.subject_code ?? "" : "",
      consecutiveAbsences: bestStreak,
      rate,
      recorded: total,
      reason: hasStreak && lowRate ? "both" : hasStreak ? "streak" : "low-rate",
    });
  }

  return out.sort((a, b) => b.consecutiveAbsences - a.consecutiveAbsences || a.rate - b.rate || a.name.localeCompare(b.name));
}

export function runEarlyWarning(
  input: EarlyWarningInput,
  today: string,
  options: { threshold: number; lookbackDays?: number }
): EarlyWarningResult {
  return {
    missed: findMissedClasses(input, today, options.lookbackDays),
    atRisk: findAtRiskStudents(input, today, { threshold: options.threshold }),
  };
}

/** Short stable fingerprint of the current alerts, used so the bell only rings for NEW alerts. */
export function alertSignature(result: EarlyWarningResult): string {
  const keys = [...result.missed.map((m) => m.key), ...result.atRisk.map((a) => a.key)].sort().join("|");
  let hash = 5381;
  for (let i = 0; i < keys.length; i += 1) hash = ((hash << 5) + hash + keys.charCodeAt(i)) | 0;
  return `${result.missed.length}-${result.atRisk.length}-${(hash >>> 0).toString(36)}`;
}

export function describeAlerts(result: EarlyWarningResult): string {
  const parts: string[] = [];
  if (result.missed.length) parts.push(`${result.missed.length} class meeting${result.missed.length === 1 ? "" : "s"} with no attendance recorded`);
  if (result.atRisk.length) parts.push(`${result.atRisk.length} student${result.atRisk.length === 1 ? "" : "s"} at risk`);
  return parts.join(" and ");
}

export interface PendingToday {
  classId: string;
  subjectCode: string;
  subjectName: string;
  set: string;
  startTime: string;
  endTime: string;
}

/** "08:00" / "08:00:00" -> minutes since midnight, or null. */
export function timeToMinutes(value: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec((value ?? "").trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h >= 0 && h < 24 && m >= 0 && m < 60 ? h * 60 + m : null;
}

/**
 * Classes scheduled for today's weekday that have already started but have no
 * held or "no class" session for today yet (the reminder shown to instructors).
 */
export function findPendingToday(input: EarlyWarningInput, now: Date = new Date()): PendingToday[] {
  const today = todayKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const subjects = new Map(input.subjects.map((s) => [s.id, s]));
  const accounted = new Set<string>();
  for (const s of [...input.sessions, ...input.cancelledSessions]) {
    if (s.attendance_date === today) accounted.add(s.class_id);
  }
  const out: Array<PendingToday & { sort: number }> = [];
  for (const c of input.classes) {
    if (weekdayIndex(c.day) !== now.getDay()) continue;
    if (accounted.has(c.id)) continue;
    if ((input.rosters.get(c.id)?.length ?? 0) === 0) continue;
    const start = timeToMinutes(c.start_time);
    if (start !== null && start > nowMinutes) continue; // not started yet
    const subject = subjects.get(c.subject_id);
    out.push({
      classId: c.id,
      subjectCode: subject?.subject_code ?? "",
      subjectName: subject?.subject_name ?? "",
      set: c.set_name ?? "",
      startTime: (c.start_time ?? "").slice(0, 5),
      endTime: (c.end_time ?? "").slice(0, 5),
      sort: start ?? 0,
    });
  }
  return out.sort((a, b) => a.sort - b.sort).map(({ sort: _sort, ...rest }) => rest);
}
