import { describe, expect, it, vi } from "vitest";
import {
  addStudentsToClassDb,
  attendancePercentage,
  enrichClass,
  resolveStudentAcademics,
  saveSessionAttendance,
  toStudentRecords,
  upsertSingleRecord,
  withTimeout,
} from "./academic";

/** Minimal PostgREST stub supporting select/insert/update/delete chains used by academic.ts. */
function makeClient(opts: {
  students?: Array<{ id: string; student_number: string; full_name: string; year_level?: string | null; program?: string | null }>;
  sessions?: Array<{ id: string; class_id: string; attendance_date: string; instructor_id: string }>;
  records?: Array<{ id: string; session_id: string; student_id: string; status: string }>;
  failProgramColumn?: boolean;
} = {}) {
  const students = [...(opts.students ?? [])];
  const sessions = [...(opts.sessions ?? [])];
  const records = [...(opts.records ?? [])];
  let seq = 100;
  return {
    _db: { students, sessions, records },
    from: (table: string) => {
      const api: Record<string, unknown> = {};
      (api as Record<string, unknown>).select = (..._a: unknown[]) => {
        const filters: Array<[string, unknown]> = [];
        const inFilters: Array<[string, unknown[]]> = [];
        const chain: Record<string, unknown> = {};
        chain.eq = (c: string, v: unknown) => {
          filters.push([c, v]);
          return chain;
        };
        chain.in = (c: string, v: unknown[]) => {
          inFilters.push([c, v]);
          return chain;
        };
        chain.order = () => chain;
        chain.gte = () => chain;
        chain.lte = () => chain;
        chain.limit = async () => {
          if (table === "students" && opts.failProgramColumn) {
            return { data: null, error: { code: "PGRST204", message: "Could not find the 'program' column" } };
          }
          let rows: Array<Record<string, unknown>> = [];
          if (table === "students") rows = students as unknown as Array<Record<string, unknown>>;
          if (table === "class_students") rows = [];
          if (table === "attendance_sessions") rows = sessions as unknown as Array<Record<string, unknown>>;
          if (table === "attendance_records") rows = records as unknown as Array<Record<string, unknown>>;
          for (const [c, v] of filters) rows = rows.filter((r) => r[c] === v);
          for (const [c, vs] of inFilters) rows = rows.filter((r) => (vs as unknown[]).includes(r[c]));
          return { data: rows, error: null };
        };
        return chain;
      };
      (api as Record<string, unknown>).insert = (payload: unknown) => {
        const list = (Array.isArray(payload) ? payload : [payload]) as Array<Record<string, unknown>>;
        if (table === "students") {
          for (const row of list) {
            if (students.some((s) => s.student_number === row.student_number)) {
              return { select: () => ({ single: async () => ({ data: null, error: { code: "23505", message: "duplicate" } }) }) };
            }
          }
          const created = list.map((row) => ({ id: `stu-${seq++}`, ...row }));
          students.push(...(created as typeof students));
          return { select: () => ({ single: async () => ({ data: created[0], error: null }) }) };
        }
        if (table === "class_students") {
          return { select: undefined, then: undefined, error: undefined, insertOk: true } as unknown as never;
        }
        if (table === "attendance_sessions") {
          for (const row of list) {
            if (sessions.some((s) => s.class_id === row.class_id && s.attendance_date === row.attendance_date)) {
              return { select: () => ({ single: async () => ({ data: null, error: { code: "23505", message: "duplicate" } }) }) };
            }
          }
          const created = list.map((row) => ({ id: `ses-${seq++}`, ...row }));
          sessions.push(...(created as typeof sessions));
          return { select: () => ({ single: async () => ({ data: created[0], error: null }) }) };
        }
        if (table === "attendance_records") {
          for (const row of list) {
            if (records.some((r) => r.session_id === row.session_id && r.student_id === row.student_id)) {
              return { select: () => ({ single: async () => ({ data: null, error: { code: "23505", message: "duplicate" } }) }) };
            }
          }
          const created = list.map((row) => ({ id: `rec-${seq++}`, ...row }));
          records.push(...(created as typeof records));
          return { select: () => ({ single: async () => ({ data: created[0], error: null }) }) };
        }
        return { select: () => ({ single: async () => ({ data: { id: `x-${seq++}` }, error: null }) }) };
      };
      // class_students insert path (link table) — simplified: always succeeds once.
      if (table === "class_students") {
        (api as Record<string, unknown>).insert = (payload: unknown) => {
          return Promise.resolve({ data: null, error: null }) as unknown as never;
        };
      }
      (api as Record<string, unknown>).update = (patch: Record<string, unknown>) => ({
        eq: (_c: string, _v: unknown) => {
          if (table === "attendance_records") {
            for (const r of records) {
              if ((r as Record<string, unknown>)[_c] === _v) Object.assign(r, patch);
            }
          }
          return Promise.resolve({ data: [], error: null });
        },
      });
      (api as Record<string, unknown>).delete = () => ({
        eq: (c: string, v: unknown) => ({
          eq: (c2: string, v2: unknown) => {
            for (let i = records.length - 1; i >= 0; i--) {
              const r = records[i] as unknown as Record<string, unknown>;
              if (r[c] === v && r[c2] === v2) records.splice(i, 1);
            }
            return Promise.resolve({ data: [], error: null });
          },
        }),
      });
      return api;
    },
  };
}

describe("import: success, partial failure, duplicate prevention", () => {
  it("links new students and reports added count", async () => {
    const client = makeClient();
    // class_students insert stub resolves success; roster preflight returns []
    const linked: Array<{ class_id: string; student_id: string }> = [];
    const raw = client.from.bind(client);
    (client as Record<string, unknown>).from = ((table: string) => {
      const api = raw(table) as Record<string, (...args: never[]) => unknown>;
      if (table === "class_students") {
        return {
          select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
          insert: (row: { class_id: string; student_id: string }) => {
            linked.push(row);
            return Promise.resolve({ data: null, error: null });
          },
        };
      }
      return api;
    }) as never;
    const result = await addStudentsToClassDb(client as never, "class-1", [
      { studentId: "202600001", studentName: "Ana Santos", yearLevel: "3rd Year" },
      { studentId: "202600002", studentName: "Jose Reyes", yearLevel: "3rd Year" },
    ]);
    expect(result.linked).toBe(2);
    expect(result.failed).toEqual([]);
    expect(linked).toHaveLength(2);
  });

  it("dedupes repeated student numbers in one import without failing", async () => {
    const client = makeClient();
    const linked: unknown[] = [];
    const raw = client.from.bind(client);
    (client as Record<string, unknown>).from = ((table: string) => {
      const api = raw(table) as Record<string, unknown>;
      if (table === "class_students") {
        return {
          select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
          insert: (row: unknown) => {
            linked.push(row);
            return Promise.resolve({ data: null, error: null });
          },
        };
      }
      return api;
    }) as never;
    const result = await addStudentsToClassDb(client as never, "class-1", [
      { studentId: "202600001", studentName: "Ana Santos" },
      { studentId: "202600001", studentName: "Ana Santos" },
    ]);
    expect(result.linked).toBe(1);
    expect(result.skipped).toBeGreaterThanOrEqual(1);
    expect(result.failed).toEqual([]);
  });

  it("propagates row-level failures instead of hiding them", async () => {
    const client = makeClient();
    const raw = client.from.bind(client);
    (client as Record<string, unknown>).from = ((table: string) => {
      if (table === "class_students") {
        return {
          select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
          insert: () => Promise.resolve({ data: null, error: { code: "42501", message: "denied" } }),
        };
      }
      return raw(table);
    }) as never;
    const result = await addStudentsToClassDb(client as never, "class-1", [
      { studentId: "202600007", studentName: "Ghost Row" },
    ]);
    expect(result.linked).toBe(0);
    expect(result.failed).toContain("202600007");
  });

  it("reports student numbers that belong to another department", async () => {
    const client = makeClient();
    const raw = client.from.bind(client);
    (client as Record<string, unknown>).from = ((table: string) => {
      if (table === "students") {
        // The number exists (unique violation) but RLS hides the row.
        const empty = { data: [], error: null };
        const chain: Record<string, unknown> = {};
        chain.in = () => Promise.resolve(empty);
        chain.eq = () => chain;
        chain.limit = () => Promise.resolve(empty);
        return {
          select: () => chain,
          insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: "23505", message: "duplicate" } }) }) }),
        };
      }
      return raw(table);
    }) as never;
    const result = await addStudentsToClassDb(client as never, "class-1", [
      { studentId: "26-203-001", studentName: "Visiting Student" },
    ]);
    expect(result.linked).toBe(0);
    expect(result.failed).toContain("26-203-001");
    expect(result.elsewhere).toEqual(["26-203-001"]);
  });
});

describe("assignment: unassigned by default, explicit links preserved", () => {
  const subjects = new Map([["sub-1", { id: "sub-1", subject_code: "CC106", subject_name: "AppDev" }]]);
  const dir = new Map([["inst-1", { id: "inst-1", name: "Jane Doe", username: "jane", role: "instructor", roleAvailable: true }]]);

  it("leaves classes unassigned when no instructor link exists (never the creator)", () => {
    const enriched = enrichClass(
      {
        id: "c1",
        subject_id: "sub-1",
        academic_year: "2026–2027",
        semester: "1st Semester",
        year_level: "3rd Year",
        set_name: "C",
        room: null,
        day: null,
        cn: "CN-1",
        start_time: null,
        end_time: null,
        created_by: "admin-uuid-facardo",
      },
      subjects as never,
      dir as never,
      0
    );
    expect(enriched.instructorId).toBeNull();
    expect(enriched.instructorName).toBeNull();
    expect(enriched.assignmentStatus).toBe("Unassigned");
  });

  it("shows the actual assigned instructor when a link exists", () => {
    const enriched = enrichClass(
      {
        id: "c2",
        subject_id: "sub-1",
        academic_year: "2026–2027",
        semester: "1st Semester",
        year_level: "3rd Year",
        set_name: "C",
        room: null,
        day: null,
        cn: "CN-2",
        start_time: null,
        end_time: null,
        created_by: "admin-uuid-facardo",
        instructor_id: "inst-1",
        assignment_status: "Assigned",
      } as never,
      subjects as never,
      dir as never,
      3
    );
    expect(enriched.instructorId).toBe("inst-1");
    expect(enriched.instructorName).toBe("Jane Doe");
    expect(enriched.assignmentStatus).toBe("Assigned");
  });
});

describe("student Program / Year / Set mapping", () => {
  it("derives year/set from the newest enrollment and program from the student row", () => {
    const rosters = new Map([
      ["old-class", [{ id: "s-1", student_number: "202600001", full_name: "Ana", year_level: "2nd Year", program: "BSIT" }]],
      ["new-class", [{ id: "s-1", student_number: "202600001", full_name: "Ana", year_level: "2nd Year", program: "BSIT" }]],
    ]);
    const resolved = resolveStudentAcademics(
      "s-1",
      {
        classes: [
          { id: "old-class", subject_id: "sub", academic_year: "2026–2027", semester: "1st Semester", year_level: "2nd Year", set_name: "A", created_at: "2026-01-01" },
          { id: "new-class", subject_id: "sub", academic_year: "2027–2028", semester: "1st Semester", year_level: "3rd Year", set_name: "C", created_at: "2026-09-01" },
        ],
        rosters: rosters as never,
      },
      "2nd Year",
      "BSIT"
    );
    expect(resolved).toEqual({ program: "BSIT", yearLevel: "3rd Year", set: "C" });
  });

  it("maps one row per student (no duplicates) with year/set populated", () => {
    const students = [
      { id: "s-1", student_number: "202600001", full_name: "Ana Santos", year_level: "2nd Year", program: "BSIT" },
    ];
    const out = toStudentRecords(
      students as never,
      [{ student_id: "s-1", status: "Present", sessionDate: "2026-09-11" }],
      75,
      "2026-10-16",
      {
        classes: [
          { id: "c1", subject_id: "sub", academic_year: "2026–2027", semester: "1st Semester", year_level: "3rd Year", set_name: "C", created_at: "" },
        ],
        rosters: new Map([["c1", students as never]]),
      }
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ studentId: "202600001", program: "BSIT", year: "3rd Year", set: "C" });
  });

  it("renders empty program as empty (UI shows —) without inventing values", () => {
    const out = toStudentRecords(
      [{ id: "s-9", student_number: "202600009", full_name: "No Program", year_level: null } as never],
      [],
      75,
      "2026-10-16"
    );
    expect(out[0].program).toBe("");
    expect(out[0].set).toBe("");
  });
});

describe("attendance marking: checkbox semantics, Late persistence, submit Absent", () => {
  it("submit converts remaining unmarked students to Absent while Late is preserved", async () => {
    const db = makeClient();
    const client = db as never;
    // Simulate form state: one checked (Present), one Late, one unmarked.
    const formStatuses: Record<string, string> = { "stu-a": "Present", "stu-b": "Late" };
    const roster = [
      { uuid: "stu-a", id: "r-a" },
      { uuid: "stu-b", id: "r-b" },
      { uuid: "stu-c", id: "r-c" },
    ];
    const entries = roster.map((s) => ({
      studentId: s.uuid,
      status: ((formStatuses[s.uuid] ?? "Absent") as "Present" | "Late" | "Absent"),
    }));
    expect(entries.find((e) => e.studentId === "stu-c")?.status).toBe("Absent");
    expect(entries.find((e) => e.studentId === "stu-b")?.status).toBe("Late");
    const { sessionId } = await saveSessionAttendance(client, {
      classId: "c1",
      date: "2026-09-11",
      instructorId: "u1",
      entries,
    });
    expect(sessionId).toBeTruthy();
    expect(db._db.records).toHaveLength(3);
    // Resubmit with an edit updates in place without duplicates.
    await upsertSingleRecord(client, sessionId, "stu-c", "Late");
    const rows = db._db.records.filter((r) => r.student_id === "stu-c");
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("Late");
  });

  it("uses only Present and Late as attended in analytics", () => {
    expect(attendancePercentage({ present: 2, late: 1, absent: 1, excused: 4, total: 8 })).toBe(37.5);
  });
});

describe("operation timeouts", () => {
  it("rejects a hung operation with a clear timeout error", async () => {
    vi.useFakeTimers();
    try {
      const pending = withTimeout(new Promise(() => {}), 1000, "Class import");
      const assertion = expect(pending).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(1001);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
