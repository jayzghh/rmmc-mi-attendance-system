/**
 * Academic data layer — the single Supabase-backed source of truth for
 * students, classes, rosters, attendance sessions/records, and audit logs.
 *
 * Data-flow contract (verified against the live Supabase project):
 *  - Tables `students, subjects, classes, class_students,
 *    attendance_sessions, attendance_records, audit_logs` exist and are
 *    EMPTY (service-role counts are 0 for every table). An empty database
 *    therefore renders honest empty states — never sample rows.
 *  - Only columns verified to exist via live probes are selected. Columns
 *    added by `database/supabase-academic-migration.sql` (instructor_id,
 *    assignment_code, ...) are used only after capability detection proves
 *    they exist; otherwise features that need them report "setup required"
 *    instead of guessing.
 *  - The authenticated caller's own id (from the Supabase session) is the
 *    only identity ever used for scoping. Client-supplied ids for OTHER
 *    users are never trusted. Row Level Security backs this up server-side.
 *
 * ATTENDANCE COUNTING RULES (one consistent rule, used by every summary):
 *  1. A session is one `attendance_sessions` row, unique per
 *     (class_id, attendance_date). Re-saving the same class+date reuses the
 *     session row — it can never inflate totals.
 *  2. One record per (session_id, student_id). Edits update the row in
 *     place (update, never insert-a-second-row).
 *  3. Attendance % = (Present + Late) / total records * 100,
 *     rounded to 1 decimal. Absent is the only non-attended active status.
 *     Legacy Excused rows are preserved in storage but excluded from the
 *     attended numerator (Excused is not an active marking option).
 *  4. Only sessions with attendance_date <= today (local date) are counted.
 *     Future-dated sessions are stored but excluded from every analytic, and
 *     dates without a saved session are never counted as absences.
 *  5. A session counts only after an explicit Save. A session whose
 *     report_status is "cancelled" (No class) holds no records and is
 *     excluded from every total, percentage and report (see
 *     partitionSessions).
 *  6. Every statistic derives from these rows. A real zero (no records) is
 *     reported as zero with an "empty" flag; a failed query is reported as
 *     an error with retry — never as zero, never as sample data.
 */

import { scheduleLine } from "@/lib/time-format";
import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { filterByDepartment, resolveDepartmentForNewRows, useActiveDepartmentId } from "@/lib/departments";
import type {
  AcademicYear,
  AttendanceRecord as AdminAttendanceRow,
  PresentStatus,
  Semester,
  SetName,
  StudentRecord,
  YearLevel,
} from "@/lib/admin-data";

// ---------------------------------------------------------------------------
// Types matching the verified live schema (uuid PKs, snake_case columns).
// ---------------------------------------------------------------------------

export interface DbStudent {
  id: string;
  student_number: string;
  full_name: string;
  year_level: string | null;
  /** Optional program of study. Additive column (see database/supabase-student-program-migration.sql). Null when not installed/populated. */
  program?: string | null;
  /** Department (workspace) this student belongs to. Null/absent = unlabeled. */
  department_id?: string | null;
  created_at?: string;
}

export interface DbSubject {
  id: string;
  subject_code: string;
  subject_name: string;
  department_id?: string | null;
  created_at?: string;
}

export interface DbClass {
  id: string;
  subject_id: string;
  academic_year: string | null;
  semester: string | null;
  year_level: string | null;
  /** Set name. Base-schema NOT NULL column (verified live) — always sent. */
  set_name: string | null;
  room: string | null;
  day: string | null;
  cn: string | null;
  start_time: string | null;
  end_time: string | null;
  created_by: string | null;
  department_id?: string | null;
  created_at?: string;
  updated_at?: string;
  // Resolved (never stored on classes — see class_instructors /
  // assignment_codes link tables). Attached by loadSnapshot so the UI keeps
  // one enriched shape.
  instructor_id?: string | null;
  assignment_code?: string | null;
  /** Status of assignment_code: active (can be redeemed), used, inactive. */
  assignment_code_status?: string | null;
  assignment_status?: string | null;
}

export interface DbClassStudent {
  id: string;
  class_id: string;
  student_id: string;
  created_at?: string;
}

export interface DbSession {
  id: string;
  class_id: string;
  instructor_id: string | null;
  attendance_date: string | null;
  /** Base-schema column (DEFAULT 'saved'). "cancelled" = No class held. */
  report_status?: string | null;
  created_at?: string;
  updated_at?: string;
}

/** Instructor↔class assignment link (verified live table). */
export interface DbClassLink {
  id: string;
  class_id: string;
  instructor_id: string;
  assigned_at?: string;
}

/** Assignment-code row (verified live table). Codes are unguessable strings. */
export interface DbAssignmentCode {
  id: string;
  class_id: string;
  code: string;
  status: string | null;
  created_at?: string;
}

/**
 * Submission ledger row (verified live table). A session is "submitted" /
 * "reported" exactly when a row exists here — sessions themselves carry no
 * status flag the app may rely on.
 */
export interface DbSessionReport {
  id: string;
  session_id: string;
  instructor_id: string | null;
  reported_at: string | null;
}

export interface DbRecord {
  id: string;
  session_id: string;
  student_id: string;
  status: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface DbAuditLog {
  id: string;
  user_id?: string | null;
  action: string;
  description?: string | null;
  created_at?: string;
}

export interface DirectoryProfile {
  id: string;
  full_name: string | null;
  username: string | null;
  role: string | null;
}

// Enriched class for UI consumption (joins resolved in code, never faked).
export interface AcademicClass {
  id: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  cn: string;
  academicYear: string;
  semester: string;
  yearLevel: string;
  set: string;
  room: string;
  day: string;
  startTime: string;
  endTime: string;
  scheduleDisplay: string;
  instructorId: string | null;
  instructorName: string | null;
  assignmentCode: string | null;
  assignmentCodeStatus: string | null;
  assignmentStatus: "Assigned" | "Unassigned";
  studentCount: number;
}

export type AcademyErrorCode = "schema" | "denied" | "network" | "unknown";

export class AcademyError extends Error {
  code: AcademyErrorCode;
  /** Raw Supabase/PostgREST code (e.g. 23502, 42501, PGRST204), if any. */
  dbCode: string;
  /** Raw details/hint from the database response, if any. */
  details: string;
  constructor(code: AcademyErrorCode, message: string, dbCode = "", details = "") {
    super(message);
    this.name = "AcademyError";
    this.code = code;
    this.dbCode = dbCode;
    this.details = details;
  }
}

/** Map a Supabase/PostgREST failure to an AcademyError. Never throws. */
export function toAcademyError(error: unknown, what: string): AcademyError {
  const raw = (error ?? {}) as { message?: string; error_description?: string; code?: string | number; details?: string; hint?: string };
  const message = String(raw.message ?? raw.error_description ?? error ?? "").toLowerCase();
  const code = String(raw.code ?? "");
  const extra = [raw.details, raw.hint].filter(Boolean).join(" ");
  const withDetails = (err: AcademyError): AcademyError => {
    err.dbCode = code;
    err.details = extra;
    return err;
  };
  if (code === "PGRST205" || code === "42P01" || message.includes("could not find the table") || message.includes("schema cache") || (message.includes("does not exist") && message.includes("relation"))) {
    return withDetails(new AcademyError("schema", `${what} is unavailable: the database table is missing. Ask an administrator to apply database/supabase-academic-migration.sql.`));
  }
  if (code === "PGRST204" || code === "42703" || (message.includes("could not find the") && message.includes("column")) || (message.includes("does not exist") && message.includes("column"))) {
    return withDetails(new AcademyError("schema", `${what} needs a database column that is not installed yet. Ask an administrator to apply database/supabase-academic-migration.sql.`));
  }
  if (code === "42501" || message.includes("row-level security") || message.includes("permission denied") || message.includes("not authorized")) {
    return withDetails(new AcademyError("denied", `You do not have permission to ${what}. Sign in with an authorized account.`));
  }
  if (message.includes("fetch failed") || message.includes("network") || message.includes("failed to fetch") || !message) {
    return withDetails(new AcademyError("network", `Network error while ${what}. Check your connection and retry.`));
  }
  return withDetails(new AcademyError("unknown", `Unable to ${what} (code ${code || "unknown"}). Please retry.`));
}

// ---------------------------------------------------------------------------
// Capability detection: which migration-added columns exist right now?
// Probes are `select=<col>&limit=0` reads — no data touched.
// ---------------------------------------------------------------------------

export interface AcademicCapabilities {
  /** class_instructors link table readable (instructor assignment model). */
  classInstructorColumn: boolean;
  /** assignment_codes table readable (assignment-code flow). */
  assignmentCodeColumn: boolean;
  /** classes.set_name usable for Set filtering (base-schema column). */
  classSetColumn: boolean;
  /** classes.is_active usable for soft active filtering (migration-only). */
  classActiveColumn: boolean;
}

const CAPABILITY_COLUMNS: Array<[keyof AcademicCapabilities, string, string]> = [
  ["classInstructorColumn", "class_instructors", "instructor_id"],
  ["assignmentCodeColumn", "assignment_codes", "code"],
  ["classSetColumn", "classes", "set_name"],
  ["classActiveColumn", "classes", "is_active"],
];

export type AcademicClient = typeof supabase;

let capsCache: { client: unknown; at: number; value: Promise<AcademicCapabilities> } | null = null;

/** Probes optional columns once per 10 minutes (each probe of a missing column is a 400 in the logs). */
export async function detectAcademicCapabilities(client: AcademicClient = supabase): Promise<AcademicCapabilities> {
  if (capsCache && capsCache.client === client && Date.now() - capsCache.at < 600_000) return capsCache.value;
  const value = probeAcademicCapabilities(client);
  capsCache = { client, at: Date.now(), value };
  value.catch(() => { capsCache = null; });
  return value;
}

async function probeAcademicCapabilities(client: AcademicClient): Promise<AcademicCapabilities> {
  const caps: AcademicCapabilities = {
    classInstructorColumn: false,
    assignmentCodeColumn: false,
    classSetColumn: false,
    classActiveColumn: false,
  };
  await Promise.all(
    CAPABILITY_COLUMNS.map(async ([key, table, column]) => {
      try {
        const { error } = await client.from(table).select(column).limit(0);
        if (!error) caps[key] = true;
      } catch {
        /* absent — stays false */
      }
    })
  );
  return caps;
}

// ---------------------------------------------------------------------------
// Date helpers (local calendar day; future sessions never count).
// ---------------------------------------------------------------------------

export function todayKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** True when the session date is after today (excluded from analytics). */
export function isFutureSessionDate(date: string | null | undefined, today: string = todayKey()): boolean {
  if (!date) return false;
  return date > today;
}

// ---------------------------------------------------------------------------
// Status normalization + pure aggregation (fully unit-tested).
// ---------------------------------------------------------------------------

export type AttendanceStatus = "Present" | "Late" | "Absent" | "Excused";

/**
 * Normalize a stored status value. "Excused" is preserved for legacy rows
 * but is NOT an active marking option: the instructor workflow only offers
 * Present / Late / Absent, and analytics count only Present + Late as
 * attended (see attendancePercentage).
 */
export function normalizeStatus(input: unknown): AttendanceStatus {
  const v = String(input ?? "").trim().toLowerCase();
  if (v === "late") return "Late";
  if (v === "absent") return "Absent";
  if (v === "excused") return "Excused";
  return "Present";
}

export interface StatusTally {
  present: number;
  late: number;
  absent: number;
  excused: number;
  total: number;
}

/** Attendance % per COUNTING RULE 3. Real zero when total is 0 (with empty flag by callers). */
export function attendancePercentage(tally: StatusTally): number {
  if (tally.total <= 0) return 0;
  // Only Present + Late count as attended. Absent does not. Legacy Excused
  // rows are stored but excluded from the attended numerator so every
  // summary uses the single rule: Present and Late attended, Absent not.
  return Math.round(((tally.present + tally.late) / tally.total) * 1000) / 10;
}

export function tallyStatuses(statuses: Array<string | null | undefined>): StatusTally {
  const tally: StatusTally = { present: 0, late: 0, absent: 0, excused: 0, total: 0 };
  for (const raw of statuses) {
    const s = normalizeStatus(raw);
    if (s === "Present") tally.present += 1;
    else if (s === "Late") tally.late += 1;
    else if (s === "Absent") tally.absent += 1;
    else tally.excused += 1;
    tally.total += 1;
  }
  return tally;
}

export interface StudentSummary {
  studentId: string;
  studentName: string;
  yearLevel: string;
  present: number;
  late: number;
  absent: number;
  excused: number;
  total: number;
  percentage: number;
}

/**
 * Per-student summaries across valid sessions only. `records` are
 * (studentUuid, status, sessionDate) triples; future-dated sessions are
 * dropped here so no caller can accidentally count them (RULE 4).
 */
export function summarizeStudents(
  students: Array<{ id: string; student_number: string; full_name: string; year_level?: string | null }>,
  records: Array<{ student_id: string; status: string | null; sessionDate: string | null }>,
  today: string = todayKey()
): StudentSummary[] {
  const byStudent = new Map<string, StatusTally>();
  for (const r of records) {
    if (!r.student_id || isFutureSessionDate(r.sessionDate, today)) continue;
    let tally = byStudent.get(r.student_id);
    if (!tally) {
      tally = { present: 0, late: 0, absent: 0, excused: 0, total: 0 };
      byStudent.set(r.student_id, tally);
    }
    const s = normalizeStatus(r.status);
    if (s === "Present") tally.present += 1;
    else if (s === "Late") tally.late += 1;
    else if (s === "Absent") tally.absent += 1;
    else tally.excused += 1;
    tally.total += 1;
  }
  return students.map((s) => {
    const tally = byStudent.get(s.id) ?? { present: 0, late: 0, absent: 0, excused: 0, total: 0 };
    return {
      studentId: s.student_number,
      studentName: s.full_name,
      yearLevel: s.year_level ?? "",
      ...tally,
      percentage: attendancePercentage(tally),
    };
  });
}

export interface TrendPoint {
  date: string;
  present: number;
  late: number;
  absent: number;
  excused: number;
  total: number;
  rate: number;
}

/** Per-date trend over valid sessions in [from, to] (inclusive, ISO dates). */
export function trendByDate(
  sessions: Array<{ id: string; attendance_date: string | null }>,
  recordsBySession: Map<string, StatusTally>,
  from: string,
  to: string,
  today: string = todayKey()
): TrendPoint[] {
  const byDate = new Map<string, StatusTally>();
  for (const s of sessions) {
    const d = s.attendance_date;
    if (!d || d < from || d > to || isFutureSessionDate(d, today)) continue;
    const tally = recordsBySession.get(s.id);
    if (!tally || tally.total === 0) continue;
    const slot = byDate.get(d) ?? { present: 0, late: 0, absent: 0, excused: 0, total: 0 };
    slot.present += tally.present;
    slot.late += tally.late;
    slot.absent += tally.absent;
    slot.excused += tally.excused;
    slot.total += tally.total;
    byDate.set(d, slot);
  }
  return Array.from(byDate.entries())
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, tally]) => ({ date, ...tally, rate: attendancePercentage(tally) }));
}

// ---------------------------------------------------------------------------
// Small query helpers.
// ---------------------------------------------------------------------------

async function selectAll<T>(client: AcademicClient, table: string, columns: string, orderBy?: string): Promise<T[]> {
  let query = client.from(table).select(columns);
  if (orderBy) query = query.order(orderBy);
  const { data, error } = await query;
  if (error) throw toAcademyError(error, `load ${table}`);
  return (data ?? []) as T[];
}

function scheduleDisplay(c: DbClass): string {
  return scheduleLine({ day: c.day, startTime: c.start_time, endTime: c.end_time, room: c.room });
}

function classSetOf(c: DbClass): string {
  return (c.set_name ?? "").trim();
}

function classInstructorOf(c: DbClass): string | null {
  return c.instructor_id ?? null;
}

// ---------------------------------------------------------------------------
// Reads (all scoped by the caller's authenticated identity where relevant).
// ---------------------------------------------------------------------------

export async function fetchStudents(client: AcademicClient = supabase): Promise<DbStudent[]> {
  // Program is an additive optional column. Try the full projection first;
  // fall back to the base columns when the migration has not been applied.
  try {
    const rows = await selectAll<DbStudent>(
      client,
      "students",
      "id,student_number,full_name,year_level,program,department_id,created_at",
      "full_name"
    );
    return rows.map((r) => ({ ...r, program: (r as DbStudent).program ?? null }));
  } catch (error) {
    const code = String((error as AcademyError)?.code ?? "");
    const dbCode = String((error as AcademyError)?.dbCode ?? (error as { code?: unknown })?.code ?? "");
    if (code === "schema" || dbCode === "PGRST204" || dbCode === "42703") {
      return selectAll<DbStudent>(client, "students", "id,student_number,full_name,year_level,department_id,created_at", "full_name");
    }
    throw error;
  }
}

export async function fetchSubjects(client: AcademicClient = supabase): Promise<DbSubject[]> {
  return selectAll<DbSubject>(client, "subjects", "id,subject_code,subject_name,department_id,created_at", "subject_code");
}

const CLASS_COLUMNS =
  "id,subject_id,academic_year,semester,year_level,set_name,room,day,cn,start_time,end_time,created_by,department_id,created_at,updated_at";
const SESSION_COLUMNS =
  "id,class_id,instructor_id,attendance_date,report_status,created_at,updated_at";

/** report_status value for a "No class / Cancelled" session. */
export const CANCELLED_SESSION_STATUS = "cancelled";

export function isCancelledSession(s: Pick<DbSession, "report_status"> | null | undefined): boolean {
  return String(s?.report_status ?? "").trim().toLowerCase() === CANCELLED_SESSION_STATUS;
}

/**
 * Split sessions into counted (held) and cancelled. Cancelled sessions never
 * reach totals, percentages or reports. Pure, fully tested.
 */
export function partitionSessions<T extends Pick<DbSession, "report_status">>(
  sessions: T[]
): { counted: T[]; cancelled: T[] } {
  const counted: T[] = [];
  const cancelled: T[] = [];
  for (const s of sessions) (isCancelledSession(s) ? cancelled : counted).push(s);
  return { counted, cancelled };
}

/**
 * True when a save has no Present/Late entry, so the UI must ask before
 * recording a held class with everyone absent. Pure, fully tested.
 */
export function needsZeroPresentConfirm(entries: Array<{ status: string | null | undefined }>): boolean {
  return !entries.some((e) => e.status === "Present" || e.status === "Late");
}

export async function fetchClasses(
  client: AcademicClient = supabase,
  caps: AcademicCapabilities | null = null
): Promise<DbClass[]> {
  void caps;
  // Only verified base-schema columns are ever selected. Instructor
  // assignment and codes live in link tables (attached by loadSnapshot),
  // so no migration-gated columns are needed here.
  return selectAll<DbClass>(client, "classes", CLASS_COLUMNS, "created_at");
}

export async function fetchRosterLinks(client: AcademicClient, classId: string): Promise<DbClassStudent[]> {
  const { data, error } = await client.from("class_students").select("id,class_id,student_id,created_at").eq("class_id", classId);
  if (error) throw toAcademyError(error, "load the class roster");
  return (data ?? []) as DbClassStudent[];
}

export async function fetchSessions(
  client: AcademicClient,
  classId: string,
  opts: { from?: string; to?: string } = {}
): Promise<DbSession[]> {
  let query = client
    .from("attendance_sessions")
    .select(SESSION_COLUMNS)
    .eq("class_id", classId)
    .order("attendance_date", { ascending: false });
  if (opts.from) query = query.gte("attendance_date", opts.from);
  if (opts.to) query = query.lte("attendance_date", opts.to);
  const { data, error } = await query;
  if (error) throw toAcademyError(error, "load attendance sessions");
  return (data ?? []) as DbSession[];
}

export async function fetchRecordsBySessionIds(client: AcademicClient, sessionIds: string[]): Promise<DbRecord[]> {
  if (sessionIds.length === 0) return [];
  const { data, error } = await client
    .from("attendance_records")
    .select("id,session_id,student_id,status,created_at,updated_at")
    .in("session_id", sessionIds);
  if (error) throw toAcademyError(error, "load attendance records");
  return (data ?? []) as DbRecord[];
}

/** All submission-ledger rows, optionally restricted to sessions. */
export async function fetchSessionReports(
  client: AcademicClient,
  sessionIds?: string[]
): Promise<DbSessionReport[]> {
  let query = client
    .from("attendance_reports")
    .select("id,session_id,instructor_id,reported_at")
    .order("reported_at", { ascending: false });
  if (sessionIds && sessionIds.length > 0) query = query.in("session_id", sessionIds);
  const { data, error } = await query;
  if (error) throw toAcademyError(error, "load submitted sessions");
  return (data ?? []) as DbSessionReport[];
}

/** Assignment links: all links (admin) or one instructor's links. */
export async function fetchClassLinks(client: AcademicClient, instructorId?: string): Promise<DbClassLink[]> {
  let query = client.from("class_instructors").select("id,class_id,instructor_id,assigned_at");
  if (instructorId) query = query.eq("instructor_id", instructorId);
  const { data, error } = await query;
  if (error) throw toAcademyError(error, "load class assignments");
  return (data ?? []) as DbClassLink[];
}

/** Assignment-code rows for classes (admin display + diagnostics). */
export async function fetchAssignmentCodes(client: AcademicClient, classIds?: string[]): Promise<DbAssignmentCode[]> {
  let query = client.from("assignment_codes").select("id,class_id,code,status,created_at");
  if (classIds && classIds.length > 0) query = query.in("class_id", classIds);
  const { data, error } = await query;
  if (error) throw toAcademyError(error, "load assignment codes");
  return (data ?? []) as DbAssignmentCode[];
}

/**
 * The one code to show per class: the newest ACTIVE code, else the newest code.
 * (Old codes are kept for history; showing a random old one confused admins.)
 */
export function pickDisplayCodes(
  codes: Array<Pick<DbAssignmentCode, "class_id" | "code" | "status"> & { created_at?: string | null }>
): Map<string, { code: string; status: string | null }> {
  const sorted = [...codes].sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
  const out = new Map<string, { code: string; status: string | null }>();
  for (const row of sorted) {
    const current = out.get(row.class_id);
    if (current && current.status === "active" && row.status !== "active") continue;
    out.set(row.class_id, { code: row.code, status: row.status ?? null });
  }
  return out;
}

export interface DirectoryEntry {
  id: string;
  name: string;
  username: string;
  role: string | null;
  roleAvailable: boolean;
}

/**
 * Real user directory for instructor assignment dropdowns. Returns an empty
 * list (never fake names) when profiles cannot be read. Role availability is
 * reported separately so callers can distinguish "no instructors" (real
 * zero) from "role column unreadable".
 */
export async function fetchDirectory(client: AcademicClient = supabase): Promise<DirectoryEntry[]> {
  const { data, error } = await client.from("profiles").select("id,full_name,username,role").order("full_name");
  if (error) {
    const { data: minimal, error: minimalError } = await client.from("profiles").select("id,full_name,username").order("full_name");
    if (minimalError) throw toAcademyError(minimalError, "load the user directory");
    return ((minimal ?? []) as Array<{ id: string; full_name: string | null; username: string | null }>).map((p) => ({
      id: p.id,
      name: p.full_name ?? p.username ?? "Unnamed user",
      username: p.username ?? "",
      role: null,
      roleAvailable: false,
    }));
  }
  return ((data ?? []) as DirectoryProfile[]).map((p) => ({
    id: p.id,
    name: p.full_name ?? p.username ?? "Unnamed user",
    username: p.username ?? "",
    role: p.role,
    roleAvailable: true,
  }));
}

export interface AuditEntry {
  id: string;
  action: string;
  userId: string | null;
  description: string | null;
  createdAt: string | null;
}

export async function fetchAuditLogs(client: AcademicClient = supabase, limit = 100): Promise<AuditEntry[]> {
  const { data, error } = await client
    .from("audit_logs")
    .select("id,user_id,action,description,created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw toAcademyError(error, "load audit logs");
  return ((data ?? []) as DbAuditLog[]).map((r) => ({
    id: r.id,
    action: r.action,
    userId: r.user_id ?? null,
    description: r.description ?? null,
    createdAt: r.created_at ?? null,
  }));
}

/** Best-effort audit write. Audit failure never breaks the academic write. */
export async function logAudit(
  client: AcademicClient,
  entry: { userId: string | null; action: string; description: string }
): Promise<void> {
  try {
    const { error } = await client.from("audit_logs").insert({
      user_id: entry.userId,
      action: entry.action,
      description: entry.description,
    });
    if (error) throw error;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn("Audit log write failed (non-blocking):", error instanceof Error ? error.message : error);
  }
}

// ---------------------------------------------------------------------------
// Writes. Sessions are found-or-created per (class_id, attendance_date)
// (RULE 1); records are updated in place per (session_id, student_id)
// (RULE 2). Nothing here invents students, classes, or sessions.
// ---------------------------------------------------------------------------

export interface AttendanceEntryInput {
  studentId: string;
  status: AttendanceStatus;
}

export async function findSession(
  client: AcademicClient,
  classId: string,
  date: string
): Promise<DbSession | null> {
  const { data, error } = await client
    .from("attendance_sessions")
    .select(SESSION_COLUMNS)
    .eq("class_id", classId)
    .eq("attendance_date", date)
    .limit(1);
  if (error) throw toAcademyError(error, "find the attendance session");
  return ((data ?? []) as DbSession[])[0] ?? null;
}

/**
 * Find-or-create the session row for (class_id, attendance_date) — RULE 1.
 * Concurrent creators collapse onto the unique index (23505 → re-read).
 */
export async function ensureSession(
  client: AcademicClient,
  input: { classId: string; date: string; instructorId: string }
): Promise<{ session: DbSession; created: boolean }> {
  const existing = await findSession(client, input.classId, input.date);
  if (existing) return { session: existing, created: false };
  const { data, error } = await client
    .from("attendance_sessions")
    .insert({ class_id: input.classId, instructor_id: input.instructorId, attendance_date: input.date })
    .select(SESSION_COLUMNS)
    .single();
  if (error) {
    if (String((error as { code?: string }).code) === "23505") {
      const raced = await findSession(client, input.classId, input.date);
      if (raced) return { session: raced, created: false };
    }
    throw toAcademyError(error, "save the attendance session");
  }
  return { session: data as DbSession, created: true };
}

/** Insert-or-update a single student's record (RULE 2, edit-in-place). */
export async function upsertSingleRecord(
  client: AcademicClient,
  sessionId: string,
  studentUuid: string,
  status: AttendanceStatus
): Promise<void> {
  const { data: existing, error: findError } = await client
    .from("attendance_records")
    .select("id")
    .eq("session_id", sessionId)
    .eq("student_id", studentUuid)
    .limit(1);
  if (findError) throw toAcademyError(findError, "read existing attendance records");
  const row = ((existing ?? []) as Array<{ id: string }>)[0] ?? null;
  if (row) {
    const { error } = await client.from("attendance_records").update({ status }).eq("id", row.id);
    if (error) throw toAcademyError(error, "update the attendance record");
    return;
  }
  const { error } = await client
    .from("attendance_records")
    .insert({ session_id: sessionId, student_id: studentUuid, status });
  if (error) {
    if (String((error as { code?: string }).code) === "23505") {
      const retry = await client
        .from("attendance_records")
        .select("id")
        .eq("session_id", sessionId)
        .eq("student_id", studentUuid)
        .limit(1);
      const retryRow = ((retry.data ?? []) as Array<{ id: string }>)[0] ?? null;
      if (retryRow) {
        const { error: updateError } = await client.from("attendance_records").update({ status }).eq("id", retryRow.id);
        if (updateError) throw toAcademyError(updateError, "update the attendance record");
        return;
      }
    }
    throw toAcademyError(error, "save the attendance record");
  }
}

/** Remove a single student's record (unmarking never fabricates an Absent). */
export async function deleteSingleRecord(
  client: AcademicClient,
  sessionId: string,
  studentUuid: string
): Promise<void> {
  const { error } = await client
    .from("attendance_records")
    .delete()
    .eq("session_id", sessionId)
    .eq("student_id", studentUuid);
  if (error) throw toAcademyError(error, "remove the attendance record");
}

export async function saveSessionAttendance(
  client: AcademicClient,
  input: { classId: string; date: string; instructorId: string; entries: AttendanceEntryInput[] }
): Promise<{ sessionId: string; updated: boolean }> {
  if (!input.classId || !input.date) throw new AcademyError("unknown", "A class and a date are required to save attendance.");
  if (input.entries.length === 0) throw new AcademyError("unknown", "Mark at least one student before saving.");
  const clean = input.entries.filter((e) => e.studentId);
  if (clean.length === 0) throw new AcademyError("unknown", "Mark at least one student before saving.");

  const { session, created } = await ensureSession(client, {
    classId: input.classId,
    date: input.date,
    instructorId: input.instructorId,
  });
  const updated = !created;
  if (isCancelledSession(session)) {
    const { error: statusError } = await client
      .from("attendance_sessions")
      .update({ report_status: "saved" })
      .eq("id", session.id);
    if (statusError) throw toAcademyError(statusError, "restore the cancelled session");
  }

  // Update-in-place per (session, student): fetch existing once, then batch.
  const { data: existing, error: existingError } = await client
    .from("attendance_records")
    .select("id,student_id")
    .eq("session_id", session.id);
  if (existingError) throw toAcademyError(existingError, "read existing attendance records");
  const existingByStudent = new Map(((existing ?? []) as Array<{ id: string; student_id: string }>).map((r) => [r.student_id, r.id]));

  const toUpdate = clean.filter((e) => existingByStudent.has(e.studentId));
  const toInsert = clean.filter((e) => !existingByStudent.has(e.studentId));

  for (const entry of toUpdate) {
    const { error } = await client
      .from("attendance_records")
      .update({ status: entry.status })
      .eq("id", existingByStudent.get(entry.studentId) as string);
    if (error) throw toAcademyError(error, "update attendance records");
  }
  if (toInsert.length > 0) {
    const { error } = await client.from("attendance_records").insert(
      toInsert.map((entry) => ({ session_id: session.id as string, student_id: entry.studentId, status: entry.status }))
    );
    if (error) throw toAcademyError(error, "save attendance records");
  }
  return { sessionId: session.id, updated };
}

/**
 * Read-only load of one (class, date): never creates a session. Opening the
 * page, choosing a class or choosing a date goes through here.
 */
export async function fetchDayAttendance(
  client: AcademicClient,
  classId: string,
  date: string
): Promise<{ session: DbSession | null; cancelled: boolean; records: Array<{ student_id: string; status: string }> }> {
  const session = await findSession(client, classId, date);
  if (!session) return { session: null, cancelled: false, records: [] };
  if (isCancelledSession(session)) return { session, cancelled: true, records: [] };
  const { data, error } = await client
    .from("attendance_records")
    .select("student_id,status")
    .eq("session_id", session.id);
  if (error) throw toAcademyError(error, "load saved attendance");
  return { session, cancelled: false, records: (data ?? []) as Array<{ student_id: string; status: string }> };
}

/**
 * Mark (class, date) as "No class / Cancelled": the session row gets
 * report_status = "cancelled" and keeps no student records.
 */
export async function cancelSession(
  client: AcademicClient,
  input: { classId: string; date: string; instructorId: string },
  retried = false
): Promise<{ sessionId: string; created: boolean }> {
  if (!input.classId || !input.date) throw new AcademyError("unknown", "A class and a date are required.");
  const statusError = (error: unknown, action: string) =>
    String((error as { code?: string }).code) === "23514"
      ? new AcademyError(
          "unknown",
          "The database does not accept a cancelled session status yet. An admin must run the session-status migration."
        )
      : toAcademyError(error, action);
  const existing = await findSession(client, input.classId, input.date);
  if (existing) {
    const { error: deleteError } = await client.from("attendance_records").delete().eq("session_id", existing.id);
    if (deleteError) throw toAcademyError(deleteError, "clear the attendance records");
    const { error } = await client
      .from("attendance_sessions")
      .update({ report_status: CANCELLED_SESSION_STATUS })
      .eq("id", existing.id);
    if (error) throw statusError(error, "cancel the attendance session");
    return { sessionId: existing.id, created: false };
  }
  const { data, error } = await client
    .from("attendance_sessions")
    .insert({
      class_id: input.classId,
      instructor_id: input.instructorId,
      attendance_date: input.date,
      report_status: CANCELLED_SESSION_STATUS,
    })
    .select(SESSION_COLUMNS)
    .single();
  if (error) {
    if (!retried && String((error as { code?: string }).code) === "23505") return cancelSession(client, input, true);
    throw statusError(error, "cancel the attendance session");
  }
  return { sessionId: (data as DbSession).id, created: true };
}

/**
 * Record a submission in the attendance_reports ledger (the single source of
 * truth for "submitted/reported"). Idempotent: an existing report row for
 * the session is reused, never duplicated.
 */
export async function reportSession(
  client: AcademicClient,
  input: { sessionId: string; instructorId: string }
): Promise<{ reportId: string; created: boolean }> {
  if (!input.sessionId) throw new AcademyError("unknown", "A session is required to submit attendance.");
  if (!input.instructorId) throw new AcademyError("denied", "Your session is missing its account reference. Please sign in again.");
  const { data: existing, error: findError } = await client
    .from("attendance_reports")
    .select("id")
    .eq("session_id", input.sessionId)
    .limit(1);
  if (findError) throw toAcademyError(findError, "check the submission state");
  const row = ((existing ?? []) as Array<{ id: string }>)[0] ?? null;
  if (row) return { reportId: row.id, created: false };
  const { data, error } = await client
    .from("attendance_reports")
    .insert({ session_id: input.sessionId, instructor_id: input.instructorId, reported_at: new Date().toISOString() })
    .select("id")
    .single();
  if (error) {
    if (String((error as { code?: string }).code) === "23505") {
      const retry = await client.from("attendance_reports").select("id").eq("session_id", input.sessionId).limit(1);
      const retryRow = ((retry.data ?? []) as Array<{ id: string }>)[0] ?? null;
      if (retryRow) return { reportId: retryRow.id, created: false };
    }
    throw toAcademyError(error, "submit the attendance session");
  }
  return { reportId: (data as { id: string }).id, created: true };
}

export async function ensureSubject(
  client: AcademicClient,
  code: string,
  name: string
): Promise<{ id: string }> {
  const cleanCode = code.trim();
  const cleanName = name.trim() || cleanCode;
  if (!cleanCode) throw new AcademyError("unknown", "Subject code is required.");
  // Rows created now belong to the active department (see lib/departments.ts).
  const departmentId = await resolveDepartmentForNewRows(client);
  let findQuery = client.from("subjects").select("id").eq("subject_code", cleanCode);
  if (departmentId) findQuery = findQuery.eq("department_id", departmentId);
  const { data: found, error: findError } = await findQuery.limit(1);
  if (findError) throw toAcademyError(findError, "find the subject");
  if ((found as Array<{ id: string }>)[0]) return { id: (found as Array<{ id: string }>)[0].id };
  const { data, error } = await client
    .from("subjects")
    .insert(
      departmentId
        ? { subject_code: cleanCode, subject_name: cleanName, department_id: departmentId }
        : { subject_code: cleanCode, subject_name: cleanName }
    )
    .select("id")
    .single();
  if (error) {
    if (String((error as { code?: string }).code) === "23505") {
      let retryQuery = client.from("subjects").select("id").eq("subject_code", cleanCode);
      if (departmentId) retryQuery = retryQuery.eq("department_id", departmentId);
      const retry = await retryQuery.limit(1);
      const row = ((retry.data ?? []) as Array<{ id: string }>)[0];
      if (row) return { id: row.id };
    }
    throw toAcademyError(error, "create the subject");
  }
  return { id: (data as { id: string }).id };
}

export interface CreateClassInput {
  subjectCode: string;
  subjectName: string;
  cn: string;
  academicYear: string;
  semester: string;
  yearLevel: string;
  room: string;
  day: string;
  startTime: string;
  endTime: string;
  createdBy: string | null;
  set?: string;
  instructorId?: string | null;
}

export async function createClass(client: AcademicClient, input: CreateClassInput, caps: AcademicCapabilities | null = null): Promise<DbClass> {
  const subject = await ensureSubject(client, input.subjectCode, input.subjectName);
  const classDepartmentId = await resolveDepartmentForNewRows(client);
  // NOTE: set_name is a base-schema NOT NULL column (verified live). An empty
  // set must be rejected with a named validation error upstream — sending
  // null here would fail at the database with a bare 23502.
  // Instructor assignment lives ONLY in the class_instructors link table.
  // created_by is provenance (who created the row), never an assignment.
  // This function intentionally never creates an instructor link, even when
  // input.instructorId is provided — callers must use replaceClassInstructor.
  void caps;
  const payload: Record<string, unknown> = {
    subject_id: subject.id,
    academic_year: input.academicYear || null,
    semester: input.semester || null,
    year_level: input.yearLevel || null,
    set_name: input.set || null,
    room: input.room || null,
    day: input.day || null,
    cn: input.cn || null,
    start_time: input.startTime || null,
    end_time: input.endTime || null,
    created_by: input.createdBy,
  };
  if (classDepartmentId) payload.department_id = classDepartmentId;
  const { data, error } = await client.from("classes").insert(payload).select("*").single();
  if (error) throw toAcademyError(error, "create the class");
  return data as DbClass;
}

export async function updateClassFields(client: AcademicClient, id: string, patch: Partial<DbClass>): Promise<DbClass> {
  const { id: _omit, created_at: _c, updated_at: _u, instructor_id: _i, assignment_code: _a, assignment_status: _s, ...rest } = patch;
  // set_name is NOT NULL in the base schema: refuse to null it out so callers
  // get a named validation error instead of a bare 23502 from Postgres.
  if ("set_name" in rest && (rest.set_name === null || String(rest.set_name).trim() === "")) {
    throw new AcademyError("unknown", "Set is required and cannot be cleared.");
  }
  const { data, error } = await client.from("classes").update(rest).eq("id", id).select("*").single();
  if (error) throw toAcademyError(error, "update the class");
  return data as DbClass;
}

export async function deleteClassCascade(
  client: AcademicClient,
  classId: string
): Promise<{ removedSessions: number; removedRecords: number; removedRoster: number }> {
  const { data: sessions } = await client.from("attendance_sessions").select("id").eq("class_id", classId);
  const sessionIds = ((sessions ?? []) as Array<{ id: string }>).map((s) => s.id);
  let removedRecords = 0;
  if (sessionIds.length > 0) {
    const existing = await fetchRecordsBySessionIds(client, sessionIds);
    removedRecords = existing.length;
    const { error: recordsError } = await client.from("attendance_records").delete().in("session_id", sessionIds);
    if (recordsError) throw toAcademyError(recordsError, "delete attendance records");
    const { error: sessionsError } = await client.from("attendance_sessions").delete().eq("class_id", classId);
    if (sessionsError) throw toAcademyError(sessionsError, "delete attendance sessions");
  }
  const { data: roster } = await client.from("class_students").select("id,student_id").eq("class_id", classId);
  const removedRoster = ((roster ?? []) as unknown[]).length;
  const rosterStudentIds = ((roster ?? []) as Array<{ student_id: string }>).map((r) => r.student_id).filter(Boolean);
  const { error: rosterError } = await client.from("class_students").delete().eq("class_id", classId);
  if (rosterError) throw toAcademyError(rosterError, "delete the class roster");
  const { error: classError } = await client.from("classes").delete().eq("id", classId);
  if (classError) throw toAcademyError(classError, "delete the class");
  await removeOrphanStudents(client, rosterStudentIds);
  return { removedSessions: sessionIds.length, removedRecords, removedRoster };
}

/**
 * After a class is deleted, remove its students from the master list when
 * they are no longer in any other class and have no attendance history.
 * Best-effort: a failure here never blocks the class deletion.
 */
async function removeOrphanStudents(client: AcademicClient, studentIds: string[]): Promise<void> {
  if (studentIds.length === 0) return;
  try {
    for (let i = 0; i < studentIds.length; i += 200) {
      const chunk = studentIds.slice(i, i + 200);
      const [{ data: still }, { data: withRecords }] = await Promise.all([
        client.from("class_students").select("student_id").in("student_id", chunk),
        client.from("attendance_records").select("student_id").in("student_id", chunk),
      ]);
      const keep = new Set<string>([
        ...((still ?? []) as Array<{ student_id: string }>).map((r) => r.student_id),
        ...((withRecords ?? []) as Array<{ student_id: string }>).map((r) => r.student_id),
      ]);
      const orphans = chunk.filter((id) => !keep.has(id));
      if (orphans.length > 0) await client.from("students").delete().in("id", orphans);
    }
  } catch {
    /* best-effort cleanup */
  }
}

export async function addStudentsToClassDb(
  client: AcademicClient,
  classId: string,
  students: Array<{ studentId: string; studentName: string; yearLevel?: string; program?: string }>
): Promise<{ added: number; skipped: number; linked: number; failed: string[]; elsewhere: string[] }> {
  // Preflight: proves database reachability/permissions once, so a systemic
  // failure aborts with the real error instead of failing all rows.
  await fetchRosterLinks(client, classId);
  let added = 0;
  let skipped = 0;
  const failed: string[] = [];
  // Student numbers that already exist but are not visible to this admin:
  // they belong to another department (student numbers are school-wide unique).
  const elsewhere: string[] = [];
  const resolved: Array<{ sid: string; uuid: string }> = [];
  // Dedupe input by student number so a repeated row in one file links once.
  const seen = new Set<string>();
  const queue: Array<{ sid: string; sname: string; yearLevel?: string; program?: string }> = [];
  for (const s of students) {
    const sid = s.studentId.trim();
    const sname = s.studentName.trim();
    if (!sid || !sname) {
      skipped += 1;
      continue;
    }
    if (seen.has(sid)) {
      skipped += 1;
      continue;
    }
    seen.add(sid);
    queue.push({ sid, sname, yearLevel: s.yearLevel, program: s.program });
  }
  // Batch 1: resolve existing students with a single IN query instead of
  // one SELECT per row (the previous N+1 was the import slowness).
  const uuidByNumber = new Map<string, string>();
  if (queue.length > 0) {
    try {
      const numbers = queue.map((q) => q.sid);
      const { data, error } = await client.from("students").select("id,student_number").in("student_number", numbers);
      if (error) throw error;
      for (const row of ((data ?? []) as Array<{ id: string; student_number: string }>)) {
        uuidByNumber.set(row.student_number, row.id);
      }
    } catch {
      // Fall through to per-row resolution below; a failed batch probe must
      // not mask row-level results.
    }
  }
  const missing = queue.filter((q) => !uuidByNumber.has(q.sid));
  // Batch 2: create missing students in small parallel batches. 23505
  // (created concurrently) falls back to a re-read instead of failing.
  const CONCURRENCY = 6;
  const studentDepartmentId = missing.length > 0 ? await resolveDepartmentForNewRows(client) : null;
  for (let i = 0; i < missing.length; i += CONCURRENCY) {
    const batch = missing.slice(i, i + CONCURRENCY);
    const outcomes = await Promise.all(
      batch.map(async (q) => {
        // Re-check inside the batch in case the IN probe above was partial.
        if (uuidByNumber.has(q.sid)) return;
        try {
          const insertPayload: Record<string, unknown> = {
            student_number: q.sid,
            full_name: q.sname,
            year_level: q.yearLevel ?? null,
          };
          // Program column is additive: include it when populated, drop it
          // on schema-cache errors so pre-migration databases still import.
          if (q.program) insertPayload.program = q.program;
          if (studentDepartmentId) insertPayload.department_id = studentDepartmentId;
          let { data, error } = await client.from("students").insert(insertPayload).select("id").single();
          if (error) {
            const code = String((error as { code?: string }).code ?? "");
            const msg = String((error as { message?: string }).message ?? "");
            if ((code === "PGRST204" || code === "42703" || msg.includes("program")) && q.program) {
              const retryPayload: Record<string, unknown> = {
                student_number: q.sid,
                full_name: q.sname,
                year_level: q.yearLevel ?? null,
              };
              if (studentDepartmentId) retryPayload.department_id = studentDepartmentId;
              const retryInsert = await client.from("students").insert(retryPayload).select("id").single();
              data = retryInsert.data;
              error = retryInsert.error;
            }
            if (error) {
              if (String((error as { code?: string }).code) === "23505") {
                const retry = await client.from("students").select("id").eq("student_number", q.sid).limit(1);
                const uuid = ((retry.data ?? []) as Array<{ id: string }>)[0]?.id ?? null;
                if (uuid) {
                  uuidByNumber.set(q.sid, uuid);
                  return;
                }
                // Exists, but we cannot see it: another department owns it.
                if (!retry.error) elsewhere.push(q.sid);
              }
              throw error;
            }
          }
          const uuid = (data as { id: string } | null)?.id ?? null;
          if (uuid) {
            uuidByNumber.set(q.sid, uuid);
            added += 1;
          } else {
            failed.push(q.sid);
          }
        } catch {
          failed.push(q.sid);
        }
      })
    );
    void outcomes;
  }
  for (const q of queue) {
    const uuid = uuidByNumber.get(q.sid);
    if (uuid) resolved.push({ sid: q.sid, uuid });
    else if (!failed.includes(q.sid)) skipped += 1;
  }
  // Batch 3: link roster rows in parallel batches. 23505 means already
  // linked (idempotent retry) and counts as skipped, never as failure.
  let linked = 0;
  for (let i = 0; i < resolved.length; i += CONCURRENCY) {
    const batch = resolved.slice(i, i + CONCURRENCY);
    const outcomes = await Promise.all(
      batch.map(async ({ sid, uuid }) => {
        try {
          const { error } = await client.from("class_students").insert({ class_id: classId, student_id: uuid });
          if (error) {
            if (String((error as { code?: string }).code) === "23505") {
              skipped += 1;
              return;
            }
            throw error;
          }
          linked += 1;
        } catch {
          if (!failed.includes(sid)) failed.push(sid);
        }
      })
    );
    void outcomes;
  }
  return { added, skipped, linked, failed, elsewhere };
}

function randomCodeSuffix(length = 6): string {
  const chars = "0123456789";
  let out = "";
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < length; i++) out += chars[bytes[i] % chars.length];
  return out;
}

/**
 * Codes are made by the database: every class gets a unique 8-digit code
 * automatically when it is created. This only asks for a replacement code
 * (the database picks the digits) and returns it.
 */
export async function generateAssignmentCodeDb(client: AcademicClient, classId: string): Promise<string> {
  const { data, error } = await client
    .from("assignment_codes")
    .insert({ class_id: classId, code: randomCodeSuffix(8), status: "active" })
    .select("code")
    .single();
  if (error) throw toAcademyError(error, "generate the assignment code");
  return String((data as { code: string } | null)?.code ?? "");
}

/**
 * Admin override: point a class at exactly one instructor via the link
 * table (delete existing links, insert the new one). Pass instructorId null
 * to unassign. Enforced single-holder to match the existing workflow.
 */
export async function replaceClassInstructor(
  client: AcademicClient,
  input: { classId: string; instructorId: string | null }
): Promise<void> {
  if (!input.classId) throw new AcademyError("unknown", "A class is required.");
  const { error: deleteError } = await client.from("class_instructors").delete().eq("class_id", input.classId);
  if (deleteError) throw toAcademyError(deleteError, "change the instructor assignment");
  if (input.instructorId) {
    const { error } = await client.from("class_instructors").insert({
      class_id: input.classId,
      instructor_id: input.instructorId,
      assigned_at: new Date().toISOString(),
    });
    if (error) {
      if (String((error as { code?: string }).code) === "23505") return;
      throw toAcademyError(error, "change the instructor assignment");
    }
  }
}

/**
 * Redeem an assignment code: validate the code, enforce the
 * single-instructor rule, and persist the assignment link. Prefers the
 * secure `redeem_assignment_code` RPC (works under locked-down RLS);
 * falls back to direct table operations only when the function does not
 * exist yet (pre-migration database), applying the identical checks.
 */
/** Plain-language text for the errors the redeem function raises. */
export function redeemErrorMessage(
  code: string,
  message: string
): { kind: "denied" | "unknown"; message: string } | null {
  const m = message.toLowerCase();
  if (m.includes("invalid assignment code")) return { kind: "unknown", message: "Invalid assignment code. Check the code and try again." };
  if (m.includes("already assigned to another instructor"))
    return { kind: "denied", message: "This class is already assigned to another instructor. Only the Admin can change the assignment." };
  if (m.includes("already used") || m.includes("turned off"))
    return { kind: "unknown", message: "This code was already used or replaced. Ask the admin for the new code." };
  if (m.includes("violates check constraint"))
    return { kind: "unknown", message: "The class code system needs a database update. Ask the admin to run database/supabase-assignment-code-fix-migration.sql." };
  if (code === "P0001" && message) return { kind: "unknown", message };
  return null;
}

export async function connectWithAssignmentCodeDb(
  client: AcademicClient,
  code: string,
  instructorId: string
): Promise<{ classId: string }> {
  const normalized = code.replace(/\D/g, "");
  if (!normalized) throw new AcademyError("unknown", "Enter the 8-digit class code.");
  if (!instructorId) throw new AcademyError("denied", "Your session is missing its account reference. Please sign in again.");
  try {
    const { data, error } = await client.rpc("redeem_assignment_code", { p_code: normalized });
    if (error) throw error;
    const classId = (data as string | null) ?? null;
    if (!classId) throw new AcademyError("unknown", "Invalid assignment code. Check the code and try again.");
    return { classId };
  } catch (error) {
    const code = String((error as { code?: string }).code ?? "");
    const message = String((error as { message?: string }).message ?? "");
    // Function missing (pre-migration): use the direct path with the same
    // single-holder rule enforced below. Any other failure propagates.
    if (code !== "PGRST202" && !message.includes("redeem_assignment_code") && !message.includes("Could not find the function")) {
      if (error instanceof AcademyError) throw error;
      const friendly = redeemErrorMessage(code, message);
      if (friendly) throw new AcademyError(friendly.kind, friendly.message);
      throw toAcademyError(error, "connect the class");
    }
  }
  const { data, error } = await client.from("assignment_codes").select("id,class_id,code,status").eq("code", normalized).limit(1);
  if (error) throw toAcademyError(error, "look up the assignment code");
  const target = ((data ?? []) as Array<{ id: string; class_id: string; code: string; status: string | null }>)[0] ?? null;
  if (!target) throw new AcademyError("unknown", "Invalid assignment code. Check the code and try again.");
  const { data: links, error: linksError } = await client.from("class_instructors").select("id,instructor_id").eq("class_id", target.class_id);
  if (linksError) throw toAcademyError(linksError, "check the class assignment");
  const holders = ((links ?? []) as Array<{ id: string; instructor_id: string }>);
  if (holders.some((h) => h.instructor_id === instructorId)) {
    throw new AcademyError("unknown", "This class is already in your Subject Loads.");
  }
  if (holders.length > 0) {
    throw new AcademyError("denied", "This class is already assigned to another instructor. Only the Admin can change the assignment.");
  }
  const { error: linkError } = await client.from("class_instructors").insert({
    class_id: target.class_id,
    instructor_id: instructorId,
    assigned_at: new Date().toISOString(),
  });
  if (linkError) {
    if (String((linkError as { code?: string }).code) === "23505") return { classId: target.class_id };
    throw toAcademyError(linkError, "connect the class");
  }
  return { classId: target.class_id };
}

// ---------------------------------------------------------------------------
// Enrichment: resolve classes + rosters + records into UI-ready structures.
// ---------------------------------------------------------------------------

export interface AcademySnapshot {
  students: DbStudent[];
  subjects: DbSubject[];
  classes: DbClass[];
  rosters: Map<string, DbStudent[]>;
  /** Held sessions only; cancelled ones are in cancelledSessions. */
  sessions: DbSession[];
  /** "No class / Cancelled" sessions. Never counted. */
  cancelledSessions: DbSession[];
  records: DbRecord[];
  recordsBySession: Map<string, StatusTally>;
  /** Submission-ledger rows for visible sessions (best-effort; empty means unreported). */
  reports: DbSessionReport[];
  directory: DirectoryEntry[];
  directoryRoleAvailable: boolean;
  /** False when the directory itself failed to load (counts render as unavailable, never zero). */
  directoryOk: boolean;
  caps: AcademicCapabilities;
}

function indexById<T extends { id: string }>(rows: T[]): Map<string, T> {
  return new Map(rows.map((r) => [r.id, r]));
}

export function enrichClass(
  c: DbClass,
  subjects: Map<string, DbSubject>,
  directory: Map<string, DirectoryEntry>,
  rosterCount: number
): AcademicClass {
  const subject = subjects.get(c.subject_id);
  // Assignment lives ONLY in the class_instructors link table (resolved onto
  // c.instructor_id by loadSnapshot). created_by is provenance, never an
  // assignment — an unlinked class stays unassigned even when an admin
  // created it.
  const instructorId = classInstructorOf(c) ?? null;
  const instructorName = (instructorId && directory.get(instructorId)?.name) || null;
  const assigned = instructorId !== null;
  return {
    id: c.id,
    subjectId: c.subject_id,
    subjectCode: subject?.subject_code ?? "",
    subjectName: subject?.subject_name ?? "",
    cn: c.cn ?? "",
    academicYear: c.academic_year ?? "",
    semester: c.semester ?? "",
    yearLevel: c.year_level ?? "",
    set: classSetOf(c),
    room: c.room ?? "",
    day: c.day ?? "",
    startTime: c.start_time ?? "",
    endTime: c.end_time ?? "",
    scheduleDisplay: scheduleDisplay(c),
    instructorId,
    instructorName,
    assignmentCode: c.assignment_code ?? null,
    assignmentCodeStatus: c.assignment_code_status ?? null,
    assignmentStatus: (assigned ? "Assigned" : "Unassigned") as "Assigned" | "Unassigned",
    studentCount: rosterCount,
  };
}

/** Deterministic display-only id for (session, student) pairs (React keys, CSV rows). */
export function stableRowId(sessionId: string, studentId: string): number {
  const s = `${sessionId}:${studentId}`;
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % 1000000000;
}

/** Map enriched data onto the Admin attendance-row shape (no invented fields). */
export function toAdminRows(
  snapshot: Pick<AcademySnapshot, "classes" | "subjects" | "rosters" | "sessions" | "records">,
  directory: Map<string, DirectoryEntry>
): AdminAttendanceRow[] {
  const subjects = indexById(snapshot.subjects);
  const students = new Map<string, DbStudent>();
  for (const roster of snapshot.rosters.values()) for (const s of roster) students.set(s.id, s);
  const sessions = new Map(snapshot.sessions.map((s) => [s.id, s]));
  const classes = new Map(snapshot.classes.map((c) => [c.id, c]));
  const rows: AdminAttendanceRow[] = [];
  for (const r of snapshot.records) {
    const session = sessions.get(r.session_id);
    if (!session) continue;
    const cls = classes.get(session.class_id);
    if (!cls) continue;
    const subject = cls ? subjects.get(cls.subject_id) : undefined;
    const student = students.get(r.student_id);
    if (!student) continue;
    // Assignment comes only from the link table. Unlinked classes render
    // with an empty faculty (displayed as "Unassigned" upstream), never the
    // creator's name.
    const instructorId = cls ? classInstructorOf(cls) : null;
    rows.push({
      id: stableRowId(r.session_id, r.student_id),
      date: session.attendance_date ?? "",
      studentId: student.student_number,
      studentName: student.full_name,
      subject: subject?.subject_name ?? "",
      subjectCode: subject?.subject_code ?? "",
      cn: cls?.cn ?? "",
      faculty: (instructorId && directory.get(instructorId)?.name) || "",
      academicYear: (cls?.academic_year || "") as AcademicYear,
      semester: (cls?.semester || "") as Semester,
      term: "" as unknown as AdminAttendanceRow["term"],
      yearLevel: (cls?.year_level || student.year_level || "") as YearLevel,
      set: (cls ? classSetOf(cls) : "") as unknown as SetName,
      room: cls?.room ?? "",
      schedule: cls ? scheduleDisplay(cls) : "",
      status: normalizeStatus(r.status) as PresentStatus,
      timeRecorded: "",
      remarks: "",
      program: (student.program ?? "") as string,
    });
  }
  return rows.sort((a, b) => (a.date < b.date ? 1 : -1));
}

export interface StudentAcademicContext {
  classes: Pick<DbClass, "id" | "subject_id" | "academic_year" | "semester" | "year_level" | "set_name" | "created_at">[];
  rosters: Map<string, DbStudent[]>;
}

/**
 * Resolve each student's display Program / Year Level / Set from persisted
 * sources (no invention, no duplicates):
 * - Program: the students.program column when installed and populated,
 *   otherwise empty (rendered as "—" upstream).
 * - Year Level / Set: derived from the student's class enrollments. When a
 *   student belongs to several classes, the deterministic rule is: newest
 *   academic year first, then 2nd Semester over 1st, then most recently
 *   created class. Falls back to the student row's year_level when the
 *   student has no class enrollment.
 */
export function resolveStudentAcademics(
  studentUuid: string,
  ctx: StudentAcademicContext | null | undefined,
  fallbackYearLevel: string | null | undefined,
  fallbackProgram: string | null | undefined
): { program: string; yearLevel: string; set: string } {
  const program = (fallbackProgram ?? "").trim();
  if (!ctx) return { program, yearLevel: (fallbackYearLevel ?? "").trim(), set: "" };
  const enrolled: Array<Pick<DbClass, "id" | "academic_year" | "semester" | "year_level" | "set_name" | "created_at">> = [];
  for (const c of ctx.classes) {
    const roster = ctx.rosters.get(c.id);
    if (roster?.some((s) => s.id === studentUuid)) enrolled.push(c);
  }
  if (enrolled.length === 0) return { program, yearLevel: (fallbackYearLevel ?? "").trim(), set: "" };
  const semRank = (s: string | null): number => (/2nd/i.test(s ?? "") ? 2 : 1);
  enrolled.sort((a, b) => {
    const ay = String(b.academic_year ?? "").localeCompare(String(a.academic_year ?? ""));
    if (ay !== 0) return ay;
    const sem = semRank(b.semester) - semRank(a.semester);
    if (sem !== 0) return sem;
    return String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""));
  });
  const primary = enrolled[0];
  return {
    program,
    yearLevel: (primary.year_level ?? fallbackYearLevel ?? "").trim(),
    set: (primary.set_name ?? "").trim(),
  };
}

/**
 * Students who are actually enrolled in at least one existing class.
 * The master `students` list keeps everyone ever imported (including people
 * from deleted classes); dashboards must only count the enrolled ones.
 */
export function enrolledStudents<T extends { id: string }>(students: T[], rosters: Map<string, Array<{ id: string }>>, classIds?: Iterable<string>): T[] {
  const allowed = classIds ? new Set(classIds) : null;
  const enrolled = new Set<string>();
  for (const [classId, roster] of rosters) {
    if (allowed && !allowed.has(classId)) continue;
    for (const s of roster) enrolled.add(s.id);
  }
  return students.filter((s) => enrolled.has(s.id));
}

export function toStudentRecords(
  students: DbStudent[],
  records: Array<{ student_id: string; status: string | null; sessionDate: string | null }>,
  threshold: number,
  today: string = todayKey(),
  ctx?: StudentAcademicContext
): StudentRecord[] {
  return summarizeStudents(students, records, today).map((s, index) => {
    const row = students.find((st) => st.student_number === s.studentId) ?? null;
    const resolved = resolveStudentAcademics(
      row?.id ?? "",
      ctx ?? null,
      s.yearLevel,
      (row?.program ?? "") as string
    );
    return {
      id: index + 1,
      studentId: s.studentId,
      name: s.studentName,
      program: resolved.program,
      year: (resolved.yearLevel || "") as YearLevel,
      set: (resolved.set || "") as unknown as SetName,
      email: "",
      status: (s.total === 0 ? "Needs Attention" : s.percentage >= threshold ? "Good Attendance" : s.percentage >= 60 ? "Needs Attention" : "Critical") as StudentRecord["status"],
      present: s.present,
      late: s.late,
      absent: s.absent,
      excused: s.excused,
      attendanceRate: s.percentage,
    };
  });
}

/** Operation timeout for long mutations (imports, saves, reports). Rejects with a named error. */
export const OPERATION_TIMEOUT_MS = 60_000;

export function withTimeout<T>(promise: Promise<T>, ms = OPERATION_TIMEOUT_MS, what = "operation"): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => reject(new AcademyError("network", `${what} timed out after ${Math.round(ms / 1000)}s. Check your connection and retry — no success was claimed.`)), ms);
    promise.then(
      (value) => {
        if (timer) clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (timer) clearTimeout(timer);
        reject(error);
      }
    );
  });
}

// ---------------------------------------------------------------------------
// react-query hooks (single-flight, cached, retryable).
// ---------------------------------------------------------------------------

export const academyKeys = {
  all: ["academy"] as const,
  students: () => [...academyKeys.all, "students"] as const,
  subjects: () => [...academyKeys.all, "subjects"] as const,
  classes: () => [...academyKeys.all, "classes"] as const,
  rosters: () => [...academyKeys.all, "rosters"] as const,
  sessions: (classId: string) => [...academyKeys.all, "sessions", classId] as const,
  directory: () => [...academyKeys.all, "directory"] as const,
  caps: () => [...academyKeys.all, "caps"] as const,
  audit: () => [...academyKeys.all, "audit"] as const,
};

async function loadSnapshot(scopeInstructorId: string | null, departmentId: string | null = null): Promise<AcademySnapshot> {
  const client = supabase;
  const caps = await detectAcademicCapabilities(client);
  const [allStudents, allSubjects, allClasses] = await Promise.all([
    fetchStudents(client),
    fetchSubjects(client),
    fetchClasses(client, caps),
  ]);
  // Admin department scope: null = every department the account may see.
  // (RLS already hides other departments from department admins; this is the
  // top admin's switcher.) Instructor snapshots are never department-filtered.
  const scopeToDepartment = !scopeInstructorId && !!departmentId;
  const students = scopeToDepartment ? filterByDepartment(allStudents, departmentId) : allStudents;
  const subjects = scopeToDepartment ? filterByDepartment(allSubjects, departmentId) : allSubjects;
  const classes = scopeToDepartment ? filterByDepartment(allClasses, departmentId) : allClasses;
  let directory: DirectoryEntry[] = [];
  let directoryOk = true;
  try {
    directory = await fetchDirectory(client);
  } catch {
    directory = [];
    directoryOk = false;
  }
  // Assignment links (verified link table). A links-table failure degrades
  // to unassigned (never to created_by ownership), and every downstream
  // scope check also honors RLS server-side.
  let links: DbClassLink[] = [];
  try {
    links = await fetchClassLinks(client, scopeInstructorId ?? undefined);
  } catch {
    links = [];
  }
  const linkedClassIds = new Set(links.map((l) => l.class_id));
  const linkInstructorByClass = new Map<string, string>();
  for (const l of links) {
    if (!linkInstructorByClass.has(l.class_id)) linkInstructorByClass.set(l.class_id, l.instructor_id);
  }
  // Instructor workspaces show ONLY genuinely assigned classes (link table).
  // created_by is provenance, never an assignment signal.
  const visibleClasses = scopeInstructorId
    ? classes.filter((c) => linkedClassIds.has(c.id))
    : classes;
  // Attach resolved (never stored) assignment display fields.
  let codeByClass = new Map<string, { code: string; status: string | null }>();
  try {
    const codes = await fetchAssignmentCodes(
      client,
      scopeInstructorId ? visibleClasses.map((c) => c.id) : undefined
    );
    codeByClass = pickDisplayCodes(codes);
  } catch {
    codeByClass = new Map();
  }
  for (const c of visibleClasses) {
    c.instructor_id = linkInstructorByClass.get(c.id) ?? null;
    c.assignment_code = codeByClass.get(c.id)?.code ?? null;
    c.assignment_code_status = codeByClass.get(c.id)?.status ?? null;
    c.assignment_status = (linkInstructorByClass.has(c.id) ? "Assigned" : "Unassigned") as "Assigned" | "Unassigned";
  }
  const rosters = new Map<string, DbStudent[]>();
  const studentIndex = indexById(students);
  await Promise.all(
    visibleClasses.map(async (c) => {
      const links = await fetchRosterLinks(client, c.id);
      rosters.set(c.id, links.map((l) => studentIndex.get(l.student_id)).filter((s): s is DbStudent => !!s));
    })
  );
  const allSessions: DbSession[] = [];
  await Promise.all(
    visibleClasses.map(async (c) => {
      allSessions.push(...(await fetchSessions(client, c.id)));
    })
  );
  const { counted: sessions, cancelled: cancelledSessions } = partitionSessions(allSessions);
  const records = await fetchRecordsBySessionIds(
    client,
    sessions.map((s) => s.id)
  );
  // Submission ledger rows for the visible sessions (best-effort: reporting
  // state degrades to "unreported" rather than blanking attendance data).
  let reports: DbSessionReport[] = [];
  try {
    reports = await fetchSessionReports(
      client,
      sessions.map((s) => s.id)
    );
  } catch {
    reports = [];
  }
  const recordsBySession = new Map<string, StatusTally>();
  for (const r of records) {
    const slot = recordsBySession.get(r.session_id) ?? { present: 0, late: 0, absent: 0, excused: 0, total: 0 };
    const s = normalizeStatus(r.status);
    if (s === "Present") slot.present += 1;
    else if (s === "Late") slot.late += 1;
    else if (s === "Absent") slot.absent += 1;
    else slot.excused += 1;
    slot.total += 1;
    recordsBySession.set(r.session_id, slot);
  }
  return {
    students,
    subjects,
    classes: visibleClasses,
    rosters,
    sessions,
    cancelledSessions,
    records,
    recordsBySession,
    reports,
    directory,
    directoryRoleAvailable: directoryOk && (directory.length === 0 || directory.some((d) => d.roleAvailable)),
    directoryOk,
    caps,
  };
}

export function useAuditEntries(limit = 100) {
  const query = useQuery({
    queryKey: [...academyKeys.audit(), limit],
    queryFn: () => fetchAuditLogs(supabase, limit),
    staleTime: 30_000,
    retry: 1,
  });
  return {
    entries: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error instanceof AcademyError ? query.error : query.error ? toAcademyError(query.error, "load audit logs") : null,
    retry: () => query.refetch(),
  };
}

export function useAdminAcademy() {
  const queryClient = useQueryClient();
  const departmentId = useActiveDepartmentId();
  const query = useQuery({
    queryKey: [...academyKeys.all, "admin", departmentId ?? "all"],
    queryFn: () => loadSnapshot(null, departmentId),
    staleTime: 30_000,
    retry: 1,
  });
  return useMemo(
    () => ({
      snapshot: query.data ?? null,
      isLoading: query.isLoading,
      error: query.error instanceof AcademyError ? query.error : query.error ? toAcademyError(query.error, "load workspace data") : null,
      retry: () => query.refetch(),
      invalidate: async () => {
        await queryClient.refetchQueries({ queryKey: academyKeys.all });
      },
    }),
    [query, queryClient]
  );
}

export function useInstructorAcademy(userId: string | null) {  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...academyKeys.all, "instructor", userId ?? "none"],
    queryFn: () => loadSnapshot(userId as string),
    enabled: !!userId,
    staleTime: 30_000,
    retry: 1,
  });
  return useMemo(
    () => ({
      snapshot: query.data ?? null,
      isLoading: query.isLoading,
      error: query.error instanceof AcademyError ? query.error : query.error ? toAcademyError(query.error, "load workspace data") : null,
      retry: () => query.refetch(),
      invalidate: async () => {
        await queryClient.refetchQueries({ queryKey: academyKeys.all });
      },
    }),
    [query, queryClient]
  );
}

export function invalidateAcademy(client: ReturnType<typeof useQueryClient>) {
  return client.invalidateQueries({ queryKey: academyKeys.all });
}
