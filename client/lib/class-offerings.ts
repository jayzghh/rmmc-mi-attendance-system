/**
 * Class offerings service — Supabase-backed with a synchronous read cache.
 *
 * This module keeps the SAME exported API the workspace pages already call,
 * but every row now comes from Supabase (`students, subjects, classes,
 * class_students`) instead of localStorage. There is NO seed data: an empty
 * database yields empty lists and honest empty states, never fake classes
 * or invented students.
 *
 * Read pattern: pages load data once through react-query (`useAdminAcademy`
 * / `useInstructorAcademy` in `@/lib/academic`) and push the snapshot into
 * `syncClassOfferingsCache()`. All sync getters below then read that cache,
 * so existing render paths keep working without rewrites. Mutations are
 * async (they hit Supabase) and refresh the cache + notify listeners.
 */

import { getAdminUser, instructorUserForName, notifyUser } from "@/lib/communications";
import { supabase } from "@/lib/supabase";
import {
  addStudentsToClassDb,
  connectWithAssignmentCodeDb,
  createClass as createClassDb,
  deleteClassCascade,
  detectAcademicCapabilities,
  enrichClass,
  fetchClasses,
  fetchRosterLinks,
  fetchSessions,
  fetchRecordsBySessionIds,
  fetchStudents,
  fetchSubjects,
  generateAssignmentCodeDb,
  replaceClassInstructor,
  updateClassFields,
  type AcademicCapabilities,
  type AcademicClass,
  type DbClass,
  type DbStudent,
  type DbSubject,
  type DirectoryEntry,
} from "@/lib/academic";
import { useQueryClient } from "@tanstack/react-query";
import { academyKeys } from "@/lib/academic";
import { currentAcademicYear } from "@/lib/academic-years";
import { deliverOrFallback, notifyRemoteAdmins, notifyRemoteUser, type RpcClient } from "@/lib/notify-remote";

export type AssignmentStatus = "Assigned" | "Unassigned";

export type ClassOffering = {
  id: string;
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
  studentIds: string[];
  instructorId: string | null;
  instructorName: string | null;
  assignmentCode: string | null;
  /** active = can still be redeemed; used / inactive = cannot. */
  assignmentCodeStatus?: string | null;
  assignmentStatus: AssignmentStatus;
};

export type ClassStudent = {
  /** internal row id: `${classId}:${studentId}` */
  id: string;
  classId: string;
  studentId: string;
  studentName: string;
  /** Supabase students.id (uuid) when known; absent for legacy rows. */
  uuid?: string;
};

export type CreateClassInput = {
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
};

export type ImportRow = Record<string, string>;

export type ImportPreviewClass = {
  key: string;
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
  students: Array<{ studentId: string; studentName: string; program?: string }>;
  isNew: boolean;
  existingClassId: string | null;
};

export type ImportPreview = {
  classes: ImportPreviewClass[];
  totalStudents: number;
  errors: string[];
  warnings: string[];
};

export const classOfferingsUpdatedEvent = "rmmc-class-offerings-updated";

// ---------------------------------------------------------------------------
// Sync read cache (populated from the react-query academy snapshot).
// ---------------------------------------------------------------------------

interface OfferingsCache {
  offerings: ClassOffering[];
  students: ClassStudent[];
  subjects: DbSubject[];
  caps: AcademicCapabilities;
  loaded: boolean;
}

const cache: OfferingsCache = {
  offerings: [],
  students: [],
  subjects: [],
  caps: { classInstructorColumn: false, assignmentCodeColumn: false, classSetColumn: false, classActiveColumn: false },
  loaded: false,
};

// ---------------------------------------------------------------------------
// Academy refresh bridge: class-offerings mutations run outside react-query
// hooks, so pages register their queryClient invalidator here. refreshAll()
// then both notifies sync-cache listeners AND busts the academy queries, so
// imported/created/edited data appears immediately without navigation.
// ---------------------------------------------------------------------------

// A Set (not one slot) so several mounted pages can register without the
// first unmount wiping the others' refresher.
const academyRefreshers = new Set<() => void | Promise<void>>();

/** Register a queryClient invalidator. Returns the unregister function. */
export function registerAcademyRefresher(fn: () => void | Promise<void>): () => void {
  academyRefreshers.add(fn);
  return () => {
    academyRefreshers.delete(fn);
  };
}

function notifyUpdated() {
  try {
    window.dispatchEvent(new Event(classOfferingsUpdatedEvent));
  } catch {
    /* ignore */
  }
}

export function getAcademicCapabilities(): AcademicCapabilities {
  return { ...cache.caps };
}

export function isOfferingsCacheLoaded(): boolean {
  return cache.loaded;
}

export interface CacheSyncInput {
  classes: DbClass[];
  subjects: DbSubject[];
  rosters: Map<string, DbStudent[]>;
  directory: Map<string, DirectoryEntry>;
  caps: AcademicCapabilities;
}

/** Push a loaded academy snapshot into the sync cache. Dispatches update event. */
export function syncClassOfferingsCache(input: CacheSyncInput): void {
  const subjectsById = new Map(input.subjects.map((s) => [s.id, s]));
  const offerings: ClassOffering[] = input.classes.map((c) => {
    const roster = input.rosters.get(c.id) ?? [];
    const enriched: AcademicClass = enrichClass(
      c,
      subjectsById as Map<string, DbSubject>,
      input.directory,
      roster.length
    );
    return {
      id: enriched.id,
      subjectCode: enriched.subjectCode,
      subjectName: enriched.subjectName,
      cn: enriched.cn,
      academicYear: enriched.academicYear,
      semester: enriched.semester,
      yearLevel: enriched.yearLevel,
      set: enriched.set,
      room: enriched.room,
      day: enriched.day,
      startTime: enriched.startTime,
      endTime: enriched.endTime,
      studentIds: roster.map((s) => s.student_number),
      instructorId: enriched.instructorId,
      instructorName: enriched.instructorName,
      assignmentCode: enriched.assignmentCode,
      assignmentStatus: enriched.assignmentStatus,
    };
  });
  const students: ClassStudent[] = [];
  for (const [classId, roster] of input.rosters) {
    for (const s of roster) {
      students.push({
        id: `${classId}:${s.student_number}`,
        classId,
        studentId: s.student_number,
        studentName: s.full_name,
        uuid: s.id,
      });
    }
  }
  cache.offerings = offerings;
  cache.students = students;
  cache.subjects = input.subjects;
  cache.caps = { ...input.caps };
  cache.loaded = true;
  notifyUpdated();
}

function requireCaps(): AcademicCapabilities {
  return { ...cache.caps };
}

// ---------------------------------------------------------------------------
// Sync readers (cache only — never invent rows).
// ---------------------------------------------------------------------------

export function getClasses(): ClassOffering[] {
  return [...cache.offerings];
}

export function getClassById(id: string): ClassOffering | null {
  return cache.offerings.find((c) => c.id === id) ?? null;
}

export function getClassByAssignmentCode(code: string): ClassOffering | null {
  const normalized = normalize(code).toUpperCase();
  if (!normalized) return null;
  return cache.offerings.find((c) => (c.assignmentCode ?? "").toUpperCase() === normalized) ?? null;
}

export function getStudentsForClass(classId: string): ClassStudent[] {
  return cache.students.filter((s) => s.classId === classId);
}

export function getStudentCount(classId: string): number {
  const offering = getClassById(classId);
  if (offering) return offering.studentIds.length;
  return cache.students.filter((s) => s.classId === classId).length;
}

function normalize(value: unknown): string {
  return String(value ?? "").trim();
}

function normalizeKeyPart(value: unknown): string {
  return normalize(value).toUpperCase();
}

/**
 * Canonicalize filter fields so imported/typed variants match the
 * Take Attendance selections (e.g. "2026-2027" → "2026–2027",
 * "1st" → "1st Semester", "Set A" → "A").
 */
export function normalizeAcademicYearValue(value: unknown): string {
  const raw = normalize(value);
  if (!raw) return "";
  const m = raw.match(/(\d{4})\D+(\d{2,4})/);
  if (m) {
    const y2 = m[2].length === 2 ? m[1].slice(0, 2) + m[2] : m[2];
    return `${m[1]}–${y2}`;
  }
  return raw;
}

export function normalizeSemesterValue(value: unknown): string {
  const raw = normalize(value);
  if (!raw) return "";
  const lower = raw.toLowerCase();
  if (lower.includes("2nd") || lower.includes("second") || /(^|\D)2(\D|$)/.test(lower)) return "2nd Semester";
  if (lower.includes("1st") || lower.includes("first") || /(^|\D)1(\D|$)/.test(lower)) return "1st Semester";
  return raw;
}

export function normalizeYearLevelValue(value: unknown): string {
  const raw = normalize(value);
  if (!raw) return "";
  const m = raw.match(/[1-4]/);
  if (m) {
    const ordinals: Record<string, string> = { "1": "1st", "2": "2nd", "3": "3rd", "4": "4th" };
    return `${ordinals[m[0]]} Year`;
  }
  return raw;
}

export function normalizeSetValue(value: unknown): string {
  const raw = normalize(value);
  if (!raw) return "";
  const upper = raw.toUpperCase();
  const m = upper.match(/\b([A-D])\b/);
  if (m) return m[1];
  return raw;
}

/** Grouping key so rows for one class become ONE class offering. */
export function buildClassKey(parts: {
  subjectCode: string;
  cn?: string;
  academicYear?: string;
  semester?: string;
  yearLevel?: string;
  set?: string;
}): string {
  return [
    normalizeKeyPart(parts.subjectCode),
    normalizeKeyPart(parts.cn ?? ""),
    normalizeKeyPart(normalizeAcademicYearValue(parts.academicYear ?? "")),
    normalizeKeyPart(normalizeSemesterValue(parts.semester ?? "")),
    normalizeKeyPart(normalizeYearLevelValue(parts.yearLevel ?? "")),
    normalizeKeyPart(normalizeSetValue(parts.set ?? "")),
  ].join("|");
}

function normalizeInstructorKey(value: string): string {
  return normalize(value).toLowerCase();
}

export function getInstructorClasses(instructorIdOrName: string): ClassOffering[] {
  const key = normalizeInstructorKey(instructorIdOrName);
  if (!key) return [];
  return cache.offerings.filter((c) => {
    const idMatch = c.instructorId ? normalizeInstructorKey(c.instructorId) === key : false;
    const nameMatch = c.instructorName ? normalizeInstructorKey(c.instructorName) === key : false;
    return idMatch || nameMatch;
  });
}

/** Helper for Take Attendance: assigned classes matching Academic Year / Semester / Year / Set. */
export function getInstructorClassesForFilters(
  instructorIdOrName: string,
  filters: { academicYear?: string; semester?: string; yearLevel?: string; set?: string }
): ClassOffering[] {
  const ay = normalizeAcademicYearValue(filters.academicYear ?? "");
  const sem = normalizeSemesterValue(filters.semester ?? "");
  const yl = normalizeYearLevelValue(filters.yearLevel ?? "");
  const st = normalizeSetValue(filters.set ?? "");
  return getInstructorClasses(instructorIdOrName).filter((c) => {
    if (filters.academicYear && filters.academicYear !== "All" && normalizeAcademicYearValue(c.academicYear) !== ay) return false;
    if (filters.semester && filters.semester !== "All" && normalizeSemesterValue(c.semester) !== sem) return false;
    if (filters.yearLevel && filters.yearLevel !== "All" && normalizeYearLevelValue(c.yearLevel) !== yl) return false;
    if (filters.set && filters.set !== "All" && normalizeSetValue(c.set) !== st) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// Async mutations (Supabase). Callers MUST await these and refresh queries.
// ---------------------------------------------------------------------------

/**
 * Single refresh entry point after ANY academic mutation (generate code,
 * assign/unassign, import, save/toggle attendance, report, redeem code):
 * refetches the academy queries, then emits the change events so listeners
 * and the sync cache update without a page reload.
 */
export async function refreshAcademyData(): Promise<void> {
  await Promise.all(
    [...academyRefreshers].map(async (fn) => {
      try {
        await fn();
      } catch {
        /* ignore */
      }
    })
  );
  notifyUpdated();
  try {
    window.dispatchEvent(new Event("rmmc-attendance-updated"));
  } catch {
    /* ignore */
  }
}

export async function createClass(input: CreateClassInput, createdBy: string | null): Promise<ClassOffering> {
  const caps = requireCaps();
  const created = await createClassDb(
    supabase,
    {
      subjectCode: input.subjectCode,
      subjectName: input.subjectName,
      cn: input.cn,
      academicYear: normalizeAcademicYearValue(input.academicYear) || "",
      semester: normalizeSemesterValue(input.semester) || "",
      yearLevel: normalizeYearLevelValue(input.yearLevel),
      room: input.room,
      day: input.day,
      startTime: input.startTime,
      endTime: input.endTime,
      createdBy,
      set: normalizeSetValue(input.set),
    },
    caps
  );
  await refreshAcademyData();
  try {
    const admin = getAdminUser();
    notifyUser({
      userId: admin.id,
      type: "class",
      title: "Class created",
      message: `${input.subjectCode} – ${input.subjectName} was created.`,
      relatedEntityType: "class",
      relatedEntityId: created.id,
      link: "/courses",
    });
  } catch {
    /* ignore */
  }
  const fresh = getClassById(created.id);
  if (fresh) return fresh;
  // Cache may not have refreshed yet (query invalidation is async): map directly.
  const subjects = await fetchSubjects(supabase);
  const subject = subjects.find((s) => s.id === created.subject_id);
  return {
    id: created.id,
    subjectCode: subject?.subject_code ?? input.subjectCode,
    subjectName: subject?.subject_name ?? input.subjectName,
    cn: created.cn ?? "",
    academicYear: created.academic_year ?? "",
    semester: created.semester ?? "",
    yearLevel: created.year_level ?? "",
    set: (created.set_name ?? "") as string,
    room: created.room ?? "",
    day: created.day ?? "",
    startTime: created.start_time ?? "",
    endTime: created.end_time ?? "",
    studentIds: [],
    instructorId: created.instructor_id ?? null,
    instructorName: null,
    assignmentCode: created.assignment_code ?? null,
    assignmentStatus: "Unassigned",
  };
}

export async function updateClass(id: string, patch: Partial<ClassOffering>): Promise<ClassOffering | null> {
  // NOTE: instructor assignment and codes live in link tables, never as
  // class columns — assignment changes go through assignInstructorToClass /
  // connectInstructorWithAssignmentCode, not this patch path.
  const dbPatch: Partial<DbClass> = {};
  if (patch.room !== undefined) dbPatch.room = patch.room || null;
  if (patch.day !== undefined) dbPatch.day = patch.day || null;
  if (patch.startTime !== undefined) dbPatch.start_time = patch.startTime || null;
  if (patch.endTime !== undefined) dbPatch.end_time = patch.endTime || null;
  if (patch.cn !== undefined) dbPatch.cn = patch.cn || null;
  if (patch.academicYear !== undefined) dbPatch.academic_year = patch.academicYear || null;
  if (patch.semester !== undefined) dbPatch.semester = patch.semester || null;
  if (patch.yearLevel !== undefined) dbPatch.year_level = patch.yearLevel || null;
  if (patch.set !== undefined) dbPatch.set_name = patch.set || null;
  await updateClassFields(supabase, id, dbPatch);
  await refreshAcademyData();
  return getClassById(id);
}

/** Count attendance sessions/records linked to a class (real Supabase rows). Used to warn before deletion. */
export async function getClassAttendanceUsage(classId: string): Promise<{ recordCount: number; sessionCount: number; total: number }> {
  const sessions = await fetchSessions(supabase, classId);
  const records = await fetchRecordsBySessionIds(
    supabase,
    sessions.map((s) => s.id)
  );
  return { recordCount: records.length, sessionCount: sessions.length, total: records.length + sessions.length };
}

/**
 * Permanently remove a class and its class-specific records:
 * - the class row (including instructor assignment + assignment code)
 * - its roster links (global student rows are untouched)
 * - its attendance sessions + records
 * Other classes and unrelated data are left unchanged.
 */
export async function deleteClass(classId: string): Promise<{
  ok: boolean;
  message: string;
  removedAttendanceRecords: number;
  removedAttendanceSessions: number;
}> {
  const offering = getClassById(classId);
  const usage = await deleteClassCascade(supabase, classId);
  await refreshAcademyData();
  try {
    const admin = getAdminUser();
    notifyUser({
      userId: admin.id,
      type: "class",
      title: "Class deleted",
      message: `${offering?.subjectCode ?? "The class"} was deleted.`,
      relatedEntityType: "class",
      relatedEntityId: classId,
      link: "/courses",
    });
  } catch {
    /* ignore */
  }
  return {
    ok: true,
    message: "Class deleted.",
    removedAttendanceRecords: usage.removedRecords,
    removedAttendanceSessions: usage.removedSessions,
  };
}

export async function addStudentsToClass(
  classId: string,
  students: Array<{ studentId: string; studentName: string; program?: string; yearLevel?: string }>
): Promise<{ added: number; skipped: number; failed: string[]; elsewhere: string[] }> {
  const offering = getClassById(classId);
  const result = await addStudentsToClassDb(
    supabase,
    classId,
    students.map((s) => ({
      studentId: s.studentId,
      studentName: s.studentName,
      yearLevel: s.yearLevel ?? offering?.yearLevel ?? "",
      program: s.program,
    }))
  );
  await refreshAcademyData();
  return { added: result.linked, skipped: result.skipped, failed: result.failed, elsewhere: result.elsewhere ?? [] };
}

export async function assignInstructorToClass(
  classId: string,
  instructorId: string,
  instructorName: string
): Promise<{ ok: boolean; message: string; classOffering?: ClassOffering }> {
  const name = normalize(instructorName) || normalize(instructorId);
  const id = normalize(instructorId) || name;
  if (!name) return { ok: false, message: "Select an instructor first." };
  const previous = getClassById(classId);
  if (!previous) return { ok: false, message: "Class not found." };
  // Single-holder assignment persisted in the class_instructors link table.
  await replaceClassInstructor(supabase, { classId, instructorId: id });
  await refreshAcademyData();
  const updated = getClassById(classId) ?? undefined;
  try {
    const instructor = instructorUserForName(name);
    const assignTitle = "New Subject Assigned";
    const assignMessage = `You have been assigned to ${previous.subjectCode} – ${previous.subjectName}.`;
    void deliverOrFallback(
      notifyRemoteUser(supabase as unknown as RpcClient, {
        userId: id,
        title: assignTitle,
        message: assignMessage,
        type: "assignment",
      }),
      () =>
        notifyUser({
          userId: instructor.id,
          type: "assignment",
          title: assignTitle,
          message: assignMessage,
          relatedEntityType: "assignment",
          relatedEntityId: classId,
          link: "/instructor/loads",
          dedupeKey: `assign:${classId}:${instructor.id}`,
        }),
    );
    const admin = getAdminUser();
    const changed = previous && previous.instructorName && previous.instructorName !== name;
    notifyUser({
      userId: admin.id,
      type: "assignment",
      title: changed ? "Instructor assignment changed" : "Instructor assigned",
      message: `${previous.subjectCode} – ${previous.subjectName} was assigned to ${name}.`,
      relatedEntityType: "assignment",
      relatedEntityId: classId,
      link: "/courses",
      dedupeKey: `admin-assign:${classId}:${instructor.id}`,
    });
  } catch {
    /* ignore */
  }
  return { ok: true, message: `Assigned to ${name}.`, classOffering: updated };
}

export async function unassignInstructor(classId: string): Promise<ClassOffering | null> {
  await replaceClassInstructor(supabase, { classId, instructorId: null });
  await refreshAcademyData();
  return getClassById(classId);
}

export async function generateAssignmentCode(classId: string): Promise<string> {
  const code = await generateAssignmentCodeDb(supabase, classId);
  await refreshAcademyData();
  return code;
}

export async function connectInstructorWithAssignmentCode(
  code: string,
  instructorId: string,
  instructorName: string
): Promise<{ ok: boolean; message: string; classOffering?: ClassOffering }> {
  const name = normalize(instructorName) || normalize(instructorId);
  const id = normalize(instructorId) || name;
  if (!name) return { ok: false, message: "Instructor account not found. Please sign in again." };
  try {
    const { classId: connectedId } = await connectWithAssignmentCodeDb(supabase, code, id);
    await refreshAcademyData();
    const offering = getClassById(connectedId) ?? undefined;
    try {
      const instructor = instructorUserForName(name);
      notifyUser({
        userId: instructor.id,
        type: "assignment-code",
        title: "Subject Connected",
        message: `A class has been successfully connected to your account.`,
        relatedEntityType: "assignment",
        relatedEntityId: connectedId,
        link: "/instructor/loads",
        dedupeKey: `connect:${connectedId}:${instructor.id}`,
      });
      const admin = getAdminUser();
      const connectedTitle = "Instructor Connected";
      const connectedMessage = `${name} has connected to a class using an Assignment Code.`;
      void deliverOrFallback(
        notifyRemoteAdmins(supabase as unknown as RpcClient, {
          title: connectedTitle,
          message: connectedMessage,
          type: "assignment-code",
        }),
        () =>
          notifyUser({
            userId: admin.id,
            type: "assignment-code",
            title: connectedTitle,
            message: connectedMessage,
            relatedEntityType: "assignment",
            relatedEntityId: connectedId,
            link: "/courses",
            dedupeKey: `admin-connect:${connectedId}:${instructor.id}`,
          }),
      );
    } catch {
      /* ignore */
    }
    return { ok: true, message: "Class successfully added to your Subject Loads.", classOffering: offering };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Unable to connect. Please try again." };
  }
}

// ---------- Import helpers (no instructor column by design) ----------

const HEADER_ALIASES: Record<string, string[]> = {
  subjectCode: ["subject code", "subjectcode", "subject_code", "code"],
  subjectName: ["subject name", "subjectname", "subject_name", "subject", "subject title", "title"],
  cn: ["cn", "class number", "classnumber", "course number"],
  academicYear: ["academic year", "academicyear", "academic_year", "session", "school year", "ay"],
  semester: ["semester", "sem"],
  yearLevel: ["year level", "yearlevel", "year_level", "year", "level"],
  set: ["set", "section set", "class set"],
  room: ["room"],
  day: ["day", "schedule day"],
  startTime: ["start time", "starttime", "start_time", "time start", "start"],
  endTime: ["end time", "endtime", "end_time", "time end", "end"],
  studentId: ["student id", "studentid", "student_id", "id", "learner id", "student number", "student_number", "studentno", "student no", "student no."],
  studentName: ["student name", "studentname", "student_name", "name", "full name", "fullname", "student", "learner name"],
  program: ["program", "course", "degree", "program name", "course name"],
};

export function normalizeHeader(h: string): string {
  return normalize(h).toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

export function mapRowKeys(row: ImportRow): ImportRow {
  const mapped: ImportRow = {};
  for (const [rawKey, value] of Object.entries(row)) {
    const nk = normalizeHeader(rawKey);
    let field: string | null = null;
    for (const [target, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(nk)) {
        field = target;
        break;
      }
    }
    if (field) mapped[field] = normalize(value);
    else mapped[rawKey] = normalize(value);
  }
  // Explicitly drop any instructor/term column if present — instructors are assigned after import,
  // and Term is not part of the class structure (Academic Year → Semester → Year Level → Set → Subject).
  for (const k of Object.keys(mapped)) {
    const nk = normalizeHeader(k);
    if (["instructor", "faculty", "teacher", "instructor name", "faculty name", "term"].includes(nk)) {
      delete mapped[k];
    }
  }
  return mapped;
}

export function buildImportPreview(rows: ImportRow[]): ImportPreview {
  const errors: string[] = [];
  const warnings: string[] = [];
  const groups = new Map<string, ImportPreviewClass>();

  const existing = getClasses();
  const existingByKey = new Map<string, ClassOffering>();
  for (const c of existing) {
    existingByKey.set(
      buildClassKey({
        subjectCode: c.subjectCode,
        cn: c.cn,
        academicYear: c.academicYear,
        semester: c.semester,
        yearLevel: c.yearLevel,
        set: c.set,
      }),
      c
    );
  }

  rows.forEach((raw, index) => {
    const rowNo = index + 2; // header is row 1
    const row = mapRowKeys(raw);
    const subjectCode = normalize(row.subjectCode);
    const subjectName = normalize(row.subjectName);
    const studentId = normalize(row.studentId);
    const studentName = normalize(row.studentName);

    if (!subjectCode) {
      errors.push(`Row ${rowNo}: Missing Subject Code.`);
      return;
    }
    if (!subjectName) {
      errors.push(`Row ${rowNo}: Missing Subject Name.`);
      return;
    }
    if (!studentId) {
      errors.push(`Row ${rowNo}: Missing Student ID.`);
      return;
    }
    if (!studentName) {
      errors.push(`Row ${rowNo}: Missing Student Name.`);
      return;
    }

    const cn = normalize(row.cn);
    const academicYear = normalizeAcademicYearValue(row.academicYear) || currentAcademicYear();
    const semester = normalizeSemesterValue(row.semester) || "1st Semester";
    const yearLevel = normalizeYearLevelValue(row.yearLevel);
    const set = normalizeSetValue(row.set);
    if (!yearLevel) {
      errors.push(`Row ${rowNo}: Missing Year Level.`);
      return;
    }
    // set_name is a NOT NULL database column: reject early with the exact
    // row instead of failing at the database with a bare 23502.
    if (!set) {
      errors.push(`Row ${rowNo}: Missing Set.`);
      return;
    }
    const room = normalize(row.room);
    const day = normalize(row.day);
    const startTime = normalize(row.startTime);
    const endTime = normalize(row.endTime);

    const key = buildClassKey({ subjectCode, cn, academicYear, semester, yearLevel, set });
    let group = groups.get(key);
    if (!group) {
      const match = existingByKey.get(key) ?? null;
      group = {
        key,
        subjectCode,
        subjectName,
        cn,
        academicYear,
        semester,
        yearLevel,
        set,
        room,
        day,
        startTime,
        endTime,
        students: [],
        isNew: !match,
        existingClassId: match ? match.id : null,
      };
      groups.set(key, group);
    }
    if (group.students.some((s) => s.studentId === studentId)) {
      warnings.push(`Row ${rowNo}: Duplicate student ${studentId} in ${subjectCode} skipped in preview.`);
      return;
    }
    const program = normalize((row as ImportRow).program);
    group.students.push({ studentId, studentName, program: program || undefined });
  });

  const classes = Array.from(groups.values());
  const totalStudents = classes.reduce((n, c) => n + c.students.length, 0);
  if (classes.length === 0 && errors.length === 0) errors.push("No valid rows found in the file.");
  return { classes, totalStudents, errors, warnings };
}

export type ImportStage =
  | "validating"
  | "saving-class"
  | "saving-students"
  | "verifying"
  | "refreshing";

export async function confirmImportPreview(
  preview: ImportPreview,
  createdBy: string | null,
  onStage?: (stage: ImportStage, detail: string) => void
): Promise<{ classesCreated: number; classesUpdated: number; studentsAdded: number; studentsFailed: string[]; studentsElsewhere: string[] }> {
  let classesCreated = 0;
  let classesUpdated = 0;
  let studentsAdded = 0;
  const studentsFailed: string[] = [];
  // Student numbers that already belong to another department.
  const studentsElsewhere: string[] = [];
  const createdOfferings: ClassOffering[] = [];
  const updatedOfferings: ClassOffering[] = [];

  // Fresh class list for idempotent retry: a previous attempt may have
  // created the class but failed before roster linking finished. Matching
  // by natural key means retrying reuses the class instead of duplicating it.
  // No transaction spans these requests (PostgREST has no multi-statement
  // transaction for client calls), so every step below is itself idempotent.
  onStage?.("validating", "Checking saved classes");
  const caps = await detectAcademicCapabilities(supabase).catch(() => getAcademicCapabilities());
  Object.assign(cache.caps, caps);
  const liveClasses = await fetchClasses(supabase, caps);
  const subjectsById = new Map((await fetchSubjects(supabase)).map((s) => [s.id, s]));
  const liveByKey = new Map<string, string>();
  for (const c of liveClasses) {
    liveByKey.set(
      buildClassKey({
        subjectCode: subjectsById.get(c.subject_id)?.subject_code ?? "",
        cn: c.cn ?? "",
        academicYear: c.academic_year ?? "",
        semester: c.semester ?? "",
        yearLevel: c.year_level ?? "",
        set: c.set_name ?? "",
      }),
      c.id
    );
  }
  // Build a lookup map for student numbers that appear in the import preview.
  // Previously this fetched the entire student table (full table scan), which
  // was the second import bottleneck. Now we only query student numbers that
  // actually appear in the file, and fall back to a per-row create when needed.
  const importStudentNumbers = new Set<string>();
  for (const group of preview.classes) {
    for (const s of group.students) importStudentNumbers.add(s.studentId);
  }
  let verifyNumberByUuid = new Map<string, string>();
  // Targeted lookup for only the student numbers in this import (avoids the
  // full-table scan that fetchStudents would do). Falls back to the full
  // student directory when the targeted query returns nothing (e.g. all
  // students are new, or in test environments where supabase is not mocked).
  try {
    const numbers = Array.from(importStudentNumbers);
    if (numbers.length > 0) {
      const { data, error } = await supabase
        .from("students")
        .select("id,student_number")
        .in("student_number", numbers);
      if (!error) {
        verifyNumberByUuid = new Map(
          ((data ?? []) as Array<{ id: string; student_number: string }>).map(
            (r) => [r.id, r.student_number]
          )
        );
      }
    }
  } catch {
    /* targeted query failed — fall back to full directory below */
  }
  if (verifyNumberByUuid.size === 0) {
    try {
      const allStudents = await fetchStudents(supabase);
      for (const s of allStudents) {
        if (importStudentNumbers.has(s.student_number)) {
          verifyNumberByUuid.set(s.id, s.student_number);
        }
      }
    } catch {
      verifyNumberByUuid = new Map();
    }
  }

  for (const group of preview.classes) {
    // Idempotent retry: the preview was built before any writes, so a class
    // created by a previous failed attempt would otherwise be duplicated.
    // Re-resolve by natural key first.
    let classId =
      group.existingClassId ??
      liveByKey.get(
        buildClassKey({
          subjectCode: group.subjectCode,
          cn: group.cn,
          academicYear: group.academicYear,
          semester: group.semester,
          yearLevel: group.yearLevel,
          set: group.set,
        })
      ) ??
      null;
    if (!classId) {
      onStage?.("saving-class", `${group.subjectCode} — saving subject and class`);
      const created = await createClassDb(supabase, {
        subjectCode: group.subjectCode,
        subjectName: group.subjectName,
        cn: group.cn,
        academicYear: group.academicYear,
        semester: group.semester,
        yearLevel: group.yearLevel,
        room: group.room,
        day: group.day,
        startTime: group.startTime,
        endTime: group.endTime,
        createdBy,
        set: group.set,
      }, caps);
      classId = created.id;
      createdOfferings.push({
        id: classId,
        subjectCode: group.subjectCode,
        subjectName: group.subjectName,
        cn: group.cn,
        academicYear: group.academicYear,
        semester: group.semester,
        yearLevel: group.yearLevel,
        set: group.set,
        room: group.room,
        day: group.day,
        startTime: group.startTime,
        endTime: group.endTime,
        studentIds: [],
        instructorId: null,
        instructorName: null,
        assignmentCode: null,
        assignmentStatus: "Unassigned",
      });
      classesCreated += 1;
    } else {
      const existing = getClassById(classId);
      if (existing) updatedOfferings.push(existing);
      classesUpdated += 1;
    }
    onStage?.("saving-students", `${group.subjectCode} — saving ${group.students.length} students`);
    const result = await addStudentsToClassDb(
      supabase,
      classId,
      group.students.map((s) => ({ studentId: s.studentId, studentName: s.studentName, program: s.program, yearLevel: group.yearLevel }))
    );
    studentsAdded += result.added;
    studentsFailed.push(...result.failed);
    studentsElsewhere.push(...(result.elsewhere ?? []));
    // Verification: every expected student number must now resolve to a
    // roster link. Anything missing is reported — success is only claimed
    // for rows proven present.
    onStage?.("verifying", `${group.subjectCode} — verifying saved records`);
    try {
      const links = await fetchRosterLinks(supabase, classId);
      const present = new Set(links.map((l) => verifyNumberByUuid.get(l.student_id)).filter(Boolean));
      // Refresh the verify index with any students created by this group so
      // later groups verify against fresh data without a full refetch.
      if (present.size < group.students.length) {
        try {
          // Build a targeted lookup for any student numbers still missing,
          // instead of fetching the entire student table.
          const missing = group.students.filter(
            (s) => !present.has(s.studentId)
          ).map((s) => s.studentId);
          if (missing.length > 0) {
            const numbers = Array.from(new Set(missing));
            const { data, error } = await supabase.from("students").select("id,student_number").in("student_number", numbers);
            if (error) throw error;
            const freshMap = new Map(
              ((data ?? []) as Array<{ id: string; student_number: string }>).map(
                (r) => [r.id, r.student_number]
              )
            );
            // Merge with existing map: new lookups override, existing keep their slots.
            for (const [uuid, num] of freshMap) {
              verifyNumberByUuid.set(uuid, num);
            }
          }
          present.clear();
          for (const l of links) {
            const num = verifyNumberByUuid.get(l.student_id);
            if (num) present.add(num);
          }
        } catch {
          /* keep the earlier index */
        }
      }
      for (const s of group.students) {
        if (!present.has(s.studentId) && !studentsFailed.includes(s.studentId)) {
          studentsFailed.push(s.studentId);
        }
      }
    } catch {
      // Verification read failed: do not claim these rows. Mark the whole
      // group unverified so the caller reports it instead of success.
      for (const s of group.students) {
        if (!studentsFailed.includes(s.studentId)) studentsFailed.push(s.studentId);
      }
    }
  }
  onStage?.("refreshing", "Refreshing workspace");
  await refreshAcademyData();
  try {
    const admin = getAdminUser();
    const parts = [...createdOfferings, ...updatedOfferings];
    const names = parts.slice(0, 3).map((c) => `${c.subjectCode} – ${c.subjectName}`).join("; ");
    notifyUser({
      userId: admin.id,
      type: "class",
      title: "Classes imported",
      message: `Imported ${studentsAdded} student${studentsAdded === 1 ? "" : "s"} into ${parts.length} class${parts.length === 1 ? "" : "es"}${names ? `: ${names}` : ""}.`,
      relatedEntityType: "class",
      relatedEntityId: createdOfferings[0]?.id ?? updatedOfferings[0]?.id ?? null,
      link: "/courses",
    });
    for (const offering of updatedOfferings) {
      if (!offering.instructorId || !offering.instructorName) continue;
      const instructor = instructorUserForName(offering.instructorName);
      const loadTitle = "Subject Load Updated";
      const loadMessage = `New students were added to ${offering.subjectCode} – ${offering.subjectName}.`;
      void deliverOrFallback(
        notifyRemoteUser(supabase as unknown as RpcClient, {
          userId: offering.instructorId,
          title: loadTitle,
          message: loadMessage,
          type: "class",
        }),
        () =>
          notifyUser({
            userId: instructor.id,
            type: "class",
            title: loadTitle,
            message: loadMessage,
            relatedEntityType: "assignment",
            relatedEntityId: offering.id,
            link: "/instructor/loads",
          }),
      );
    }
  } catch {
    /* ignore */
  }
  return { classesCreated, classesUpdated, studentsAdded, studentsFailed, studentsElsewhere };
}

export function parseCSVText(text: string): ImportRow[] {
  const rows: string[][] = [];
  let current = "";
  let row: string[] = [];
  let inQuotes = false;
  const clean = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      row.push(current);
      current = "";
    } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(current);
      rows.push(row);
      row = [];
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.length > 0 || row.length > 0) {
    row.push(current);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((c) => normalize(c) !== ""));
  if (nonEmpty.length < 2) return [];
  const headers = nonEmpty[0].map((h) => normalize(h));
  return nonEmpty.slice(1).map((cells) => {
    const obj: ImportRow = {};
    headers.forEach((h, idx) => {
      obj[h || `column_${idx}`] = normalize(cells[idx] ?? "");
    });
    return obj;
  });
}

/** Read .csv / .xlsx / .xls into row objects. XLSX uses the `xlsx` package. */
export async function importClassesFromFile(file: File): Promise<{ rows: ImportRow[] }> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) {
    const text = await file.text();
    const rows = parseCSVText(text);
    if (rows.length === 0) throw new Error("Invalid file format: no data rows found in CSV.");
    return { rows };
  }
  if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
    let XLSX: any;
    try {
      XLSX = await import("xlsx");
    } catch {
      throw new Error("Excel support library is missing. Please save the file as CSV and try again.");
    }
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: "array" });
    const sheetName = wb.SheetNames[0];
    if (!sheetName) throw new Error("Invalid file format: no worksheet found.");
    const ws = wb.Sheets[sheetName];
    const json = XLSX.utils.sheet_to_json(ws, { defval: "" }) as ImportRow[];
    if (!json || json.length === 0) throw new Error("Invalid file format: no data rows found in Excel sheet.");
    const normalized = json.map((r) => {
      const out: ImportRow = {};
      for (const [k, v] of Object.entries(r)) out[k] = normalize(v);
      return out;
    });
    return { rows: normalized };
  }
  throw new Error("Invalid file format. Supported files: .xlsx, .xls, .csv");
}

export function downloadCSVTemplate(): void {
  const headers = [
    "Subject Code", "Subject Name", "CN", "Academic Year", "Semester",
    "Year Level", "Set", "Room", "Day", "Start Time", "End Time", "Student ID", "Student Name", "Program",
  ];
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(",")].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "class-import-template.csv";
  link.click();
  URL.revokeObjectURL(url);
}

/** React hook helper: invalidate academy queries after a mutation done outside hooks. */
export function useInvalidateAcademy() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: academyKeys.all });
}
