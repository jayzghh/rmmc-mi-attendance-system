import { describe, expect, it, vi } from "vitest";
import {
  AcademyError,
  attendancePercentage,
  deleteSingleRecord,
  detectAcademicCapabilities,
  ensureSession,
  fetchClasses,
  isFutureSessionDate,
  normalizeStatus,
  saveSessionAttendance,
  reportSession,
  summarizeStudents,
  tallyStatuses,
  toAcademyError,
  todayKey,
  trendByDate,
  upsertSingleRecord,
} from "./academic";

// Minimal stub of the PostgREST chain: from(table).select().limit() -> {error}
function stubClient(columnsPresent: Set<string>) {
  return {
    from: (table: string) => ({
      select: (columns: string) => ({
        limit: async () => {
          const first = columns.split(",")[0].trim();
          const key = `${table}.${first}`;
          if (columnsPresent.has(key)) return { data: [], error: null };
          return { data: null, error: { code: "42703", message: `column ${key} does not exist` } };
        },
      }),
    }),
  };
}

describe("attendance counting rules", () => {
  it("normalizes unknown/empty statuses to Present (explicit mark required upstream)", () => {
    expect(normalizeStatus("Present")).toBe("Present");
    expect(normalizeStatus("late")).toBe("Late");
    expect(normalizeStatus("ABSENT")).toBe("Absent");
    expect(normalizeStatus("excused")).toBe("Excused");
    expect(normalizeStatus("")).toBe("Present");
    expect(normalizeStatus(null)).toBe("Present");
    expect(normalizeStatus("Whatever")).toBe("Present");
  });

  it("counts only Present and Late as attended: % = (present+late)/total", () => {
    expect(attendancePercentage({ present: 8, late: 1, absent: 1, excused: 0, total: 10 })).toBe(90);
    // Legacy Excused rows are excluded from the attended numerator.
    expect(attendancePercentage({ present: 0, late: 0, absent: 0, excused: 2, total: 2 })).toBe(0);
    expect(attendancePercentage({ present: 0, late: 0, absent: 3, excused: 0, total: 3 })).toBe(0);
    expect(attendancePercentage({ present: 0, late: 0, absent: 0, excused: 0, total: 0 })).toBe(0);
    // 1-decimal rounding: 6/9 = 66.666... -> 66.7 (Excused excluded)
    expect(attendancePercentage({ present: 5, late: 1, absent: 2, excused: 1, total: 9 })).toBe(66.7);
  });

  it("tallies each record once with no silent coercion of Absent", () => {
    const tally = tallyStatuses(["Present", "Late", "Absent", "Excused", "Absent"]);
    expect(tally).toEqual({ present: 1, late: 1, absent: 2, excused: 1, total: 5 });
  });

  it("excludes future-dated sessions from per-student summaries", () => {
    const students = [{ id: "u1", student_number: "202600001", full_name: "Ana Santos", year_level: "3rd Year" }];
    const out = summarizeStudents(
      students,
      [
        { student_id: "u1", status: "Present", sessionDate: "2026-09-11" },
        { student_id: "u1", status: "Absent", sessionDate: "2099-01-01" },
      ],
      "2026-10-16"
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ present: 1, absent: 0, total: 1, percentage: 100 });
  });

  it("dates without a saved session are never counted as absences", () => {
    const students = [{ id: "u9", student_number: "202600009", full_name: "No Record", year_level: null }];
    const out = summarizeStudents(students, [], "2026-10-16");
    expect(out[0]).toMatchObject({ total: 0, percentage: 0 });
  });

  it("isFutureSessionDate compares ISO dates lexically against today", () => {
    expect(isFutureSessionDate("2026-10-17", "2026-10-16")).toBe(true);
    expect(isFutureSessionDate("2026-10-16", "2026-10-16")).toBe(false);
    expect(isFutureSessionDate("2026-09-11", "2026-10-16")).toBe(false);
    expect(isFutureSessionDate(null)).toBe(false);
    expect(todayKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("trendByDate aggregates per day within range and skips empty/future sessions", () => {
    const sessions = [
      { id: "s1", attendance_date: "2026-09-11" },
      { id: "s2", attendance_date: "2026-09-12" },
      { id: "s3", attendance_date: "2099-01-01" },
      { id: "s4", attendance_date: "2026-09-12" },
    ];
    const bySession = new Map([
      ["s1", { present: 2, late: 0, absent: 1, excused: 0, total: 3 }],
      ["s2", { present: 1, late: 1, absent: 0, excused: 0, total: 2 }],
      ["s3", { present: 9, late: 0, absent: 0, excused: 0, total: 9 }],
    ]);
    const points = trendByDate(sessions, bySession, "2026-09-01", "2026-10-16", "2026-10-16");
    expect(points.map((p) => p.date)).toEqual(["2026-09-11", "2026-09-12"]);
    expect(points[1]).toMatchObject({ present: 1, late: 1, total: 2, rate: 100 });
    expect(points[0].rate).toBe(66.7);
  });
});

describe("error model: zero is never confused with failure", () => {
  it("maps missing tables/columns to schema errors (setup notice, not zero)", () => {
    expect(toAcademyError({ code: "PGRST205", message: "Could not find the table" }, "load students").code).toBe("schema");
    expect(toAcademyError({ code: "PGRST204", message: "Could not find the 'x' column" }, "load classes").code).toBe("schema");
  });

  it("maps policy denials to denied errors (permission message + retry)", () => {
    expect(toAcademyError({ code: "42501", message: "permission denied" }, "load rosters").code).toBe("denied");
    expect(toAcademyError({ message: "new row violates row-level security policy" }, "save").code).toBe("denied");
  });

  it("maps transport failures to network errors and keeps AcademyError identity", () => {
    const err = toAcademyError(new TypeError("fetch failed"), "load workspace data");
    expect(err).toBeInstanceOf(AcademyError);
    expect(err.code).toBe("network");
  });
});

describe("session persistence: one session per class+date, edits update in place", () => {
  interface MemDb {
    sessions: Array<{ id: string; class_id: string; attendance_date: string; instructor_id: string }>;
    records: Array<{ id: string; session_id: string; student_id: string; status: string }>;
    reports: Array<{ id: string; session_id: string; instructor_id: string }>;
    failNext?: string;
  }

  function memClient(db: MemDb) {
    let seq = 100;
    const matches = (row: Record<string, unknown>, filters: Array<[string, unknown]>) =>
      filters.every(([c, v]) => row[c] === v);
    const table = (name: string) =>
      name === "attendance_sessions" ? db.sessions : name === "attendance_reports" ? db.reports : db.records;
    return {
      from: (t: string) => ({
        select: (..._args: unknown[]) => {
          const filters: Array<[string, unknown]> = [];
          const chain = {
            eq: (c: string, v: unknown) => {
              filters.push([c, v]);
              return chain;
            },
            in: () => chain,
            order: () => chain,
            gte: () => chain,
            lte: () => chain,
            limit: async (_n?: number) => {
              if (db.failNext === "select") {
                db.failNext = undefined;
                return { data: null, error: { code: "42501", message: "denied" } };
              }
              return { data: table(t).filter((r) => matches(r as Record<string, unknown>, filters)), error: null };
            },
          };
          return chain;
        },
        insert: (rows: unknown) => {
          const list = (Array.isArray(rows) ? rows : [rows]) as Array<Record<string, unknown>>;
          // Enforce the migration's unique indexes in-memory.
          for (const row of list) {
            if (t === "attendance_sessions") {
              const clash = db.sessions.some(
                (s) => s.class_id === row.class_id && s.attendance_date === row.attendance_date
              );
              if (clash) return { select: () => ({ single: async () => ({ data: null, error: { code: "23505", message: "duplicate" } }) }) };
            }
            if (t === "attendance_records") {
              const clash = db.records.some(
                (r) => r.session_id === row.session_id && r.student_id === row.student_id
              );
              if (clash) return { select: () => ({ single: async () => ({ data: null, error: { code: "23505", message: "duplicate" } }) }) };
            }
          }
          const created = list.map((row) => ({ id: `n${seq++}`, ...row }));
          if (t === "attendance_sessions") db.sessions.push(...(created as MemDb["sessions"]));
          else if (t === "attendance_reports") db.reports.push(...(created as MemDb["reports"]));
          else db.records.push(...(created as MemDb["records"]));
          return {
            select: (..._a: unknown[]) => ({
              single: async () => ({ data: created[0] ?? null, error: null }),
            }),
          };
        },
        update: (patch: Record<string, unknown>) => ({
          eq: (c: string, v: unknown) => {
            table(t).forEach((r) => {
              if ((r as Record<string, unknown>)[c] === v) Object.assign(r, patch);
            });
            return Promise.resolve({ data: [], error: null });
          },
        }),
        delete: () => ({
          eq: (c: string, v: unknown) => ({
            eq: (c2: string, v2: unknown) => {
              const arr = table(t);
              for (let i = arr.length - 1; i >= 0; i--) {
                const r = arr[i] as Record<string, unknown>;
                if (r[c] === v && r[c2] === v2) arr.splice(i, 1);
              }
              return Promise.resolve({ data: [], error: null });
            },
          }),
        }),
      }),
    };
  }

  it("reuses the session row when saving the same class+date twice", async () => {
    const db: MemDb = { sessions: [], records: [], reports: [] };
    const client = memClient(db) as never;
    const first = await saveSessionAttendance(client, {
      classId: "c1",
      date: "2026-09-11",
      instructorId: "u1",
      entries: [{ studentId: "s1", status: "Present" }],
    });
    const second = await saveSessionAttendance(client, {
      classId: "c1",
      date: "2026-09-11",
      instructorId: "u1",
      entries: [{ studentId: "s2", status: "Late" }],
    });
    expect(first.sessionId).toBe(second.sessionId);
    expect(db.sessions).toHaveLength(1);
    expect(db.records).toHaveLength(2);
  });

  it("editing a student's status updates the row instead of duplicating", async () => {
    const db: MemDb = { sessions: [], records: [], reports: [] };
    const client = memClient(db) as never;
    await saveSessionAttendance(client, {
      classId: "c1",
      date: "2026-09-11",
      instructorId: "u1",
      entries: [{ studentId: "s1", status: "Absent" }],
    });
    await upsertSingleRecord(client, db.sessions[0].id, "s1", "Present");
    const rows = db.records.filter((r) => r.student_id === "s1");
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("Present");
  });

  it("unmarking deletes the record instead of fabricating an Absent", async () => {
    const db: MemDb = { sessions: [], records: [], reports: [] };
    const client = memClient(db) as never;
    const { session } = await ensureSession(client, { classId: "c1", date: "2026-09-11", instructorId: "u1" });
    await upsertSingleRecord(client, session.id, "s1", "Present");
    await deleteSingleRecord(client, session.id, "s1");
    expect(db.records).toHaveLength(0);
    expect(db.sessions).toHaveLength(1);
  });

  it("submit writes a ledger row without touching record counts", async () => {
    const db: MemDb = { sessions: [], records: [], reports: [] };
    const client = memClient(db) as never;
    await saveSessionAttendance(client, {
      classId: "c1",
      date: "2026-09-11",
      instructorId: "u1",
      entries: [
        { studentId: "s1", status: "Present" },
        { studentId: "s2", status: "Absent" },
      ],
    });
    const first = await reportSession(client, { sessionId: db.sessions[0].id, instructorId: "u1" });
    expect(first.created).toBe(true);
    const second = await reportSession(client, { sessionId: db.sessions[0].id, instructorId: "u1" });
    expect(second.created).toBe(false);
    expect(db.reports).toHaveLength(1);
    expect(db.records).toHaveLength(2);
  });

  it("submit requires a signed-in instructor identity", async () => {
    const db: MemDb = { sessions: [], records: [], reports: [] };
    await expect(reportSession(memClient(db) as never, { sessionId: "s1", instructorId: "" })).rejects.toThrow();
  });

  it("refuses to save with zero marked students instead of inventing rows", async () => {
    const db: MemDb = { sessions: [], records: [], reports: [] };
    await expect(
      saveSessionAttendance(memClient(db) as never, { classId: "c1", date: "2026-09-11", instructorId: "u1", entries: [] })
    ).rejects.toThrow("Mark at least one student");
    expect(db.sessions).toHaveLength(0);
  });

  it("surfaces permission failures as denied errors, never as empty success", async () => {
    const db: MemDb = { sessions: [], records: [], reports: [], failNext: "select" };
    const err = await saveSessionAttendance(memClient(db) as never, {
      classId: "c1",
      date: "2026-09-11",
      instructorId: "u1",
      entries: [{ studentId: "s1", status: "Present" }],
    }).catch((e) => e);
    expect(err).toBeInstanceOf(AcademyError);
    expect((err as AcademyError).code).toBe("denied");
    expect(db.sessions).toHaveLength(0);
  });
});

describe("class creation sends verified snake_case columns", () => {
  function classStub(seen: { payload?: Record<string, unknown> }) {
    return {
      from: (t: string) => ({
        select: (..._a: unknown[]) => ({
          eq: () => ({ limit: async () => ({ data: [], error: null }) }),
        }),
        insert: (payload: Record<string, unknown>) => {
          if (t === "classes") seen.payload = { ...(payload as object) };
          return {
            select: (..._a: unknown[]) => ({
              single: async () => ({
                data: { id: t === "subjects" ? "sub-1" : "cls-1", ...(payload as object) },
                error: null,
              }),
            }),
          };
        },
      }),
    };
  }

  it("includes set_name/year_level and never camelCase or unmigrated keys", async () => {
    const seen: { payload?: Record<string, unknown> } = {};
    const { createClass } = await import("./academic");
    await createClass(classStub(seen) as never, {
      subjectCode: "IT305",
      subjectName: "Database Management Systems",
      cn: "CN-2027-004",
      academicYear: "2026–2027",
      semester: "1st Semester",
      yearLevel: "3rd Year",
      room: "LAB1",
      day: "Friday",
      startTime: "1:00 PM",
      endTime: "4:00 PM",
      createdBy: "admin-uuid",
      set: "C",
    });
    expect(seen.payload).toMatchObject({
      subject_id: "sub-1",
      set_name: "C",
      year_level: "3rd Year",
      cn: "CN-2027-004",
    });
    expect(seen.payload).not.toHaveProperty("yearLevel");
    expect(seen.payload).not.toHaveProperty("student_set");
  });
});

describe("capability detection gates migration-only columns", () => {
  it("reports all false on the base schema", async () => {
    const caps = await detectAcademicCapabilities(stubClient(new Set()) as never);
    expect(caps).toEqual({ classInstructorColumn: false, assignmentCodeColumn: false, classSetColumn: false, classActiveColumn: false });
  });

  it("reports true only for installed columns", async () => {
    const caps = await detectAcademicCapabilities(
      stubClient(new Set(["class_instructors.instructor_id", "classes.set_name"])) as never
    );
    expect(caps).toEqual({ classInstructorColumn: true, assignmentCodeColumn: false, classSetColumn: true, classActiveColumn: false });
  });

  it("treats Postgres undefined-column errors as schema gaps", async () => {
    const caps = await detectAcademicCapabilities(stubClient(new Set()) as never);
    expect(caps.classInstructorColumn).toBe(false);
    const { toAcademyError } = await import("./academic");
    expect(toAcademyError({ code: "42703", message: 'column "classes.instructor_id" does not exist' }, "load classes").code).toBe("schema");
    expect(toAcademyError({ code: "42P01", message: 'relation "public.enrollments" does not exist' }, "load rosters").code).toBe("schema");
  });

  it("fetchClasses never selects migration-only class columns", async () => {
    const seen: string[] = [];
    const stub = {
      from: (t: string) => ({
        select: (cols: string) => {
          seen.push(t + ":" + cols);
          return { order: async () => ({ data: [], error: null }) };
        },
      }),
    };
    await fetchClasses(stub as never, {
      classInstructorColumn: true,
      assignmentCodeColumn: true,
      classSetColumn: true,
      classActiveColumn: true,
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toContain("instructor_id");
    expect(seen[0]).toContain("set_name");
  });

  it("never throws when detection itself fails", async () => {
    const broken = { from: () => { throw new Error("offline"); } };
    const caps = await detectAcademicCapabilities(broken as never);
    expect(caps.classInstructorColumn).toBe(false);
    expect(vi.fn().mock.calls.length).toBe(0);
  });
});
