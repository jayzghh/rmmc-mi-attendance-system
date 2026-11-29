import { describe, expect, it } from "vitest";
import {
  cancelSession,
  fetchDayAttendance,
  needsZeroPresentConfirm,
  partitionSessions,
  saveSessionAttendance,
} from "./academic";
import { countClassDates } from "./attendance-reports";

type Row = Record<string, unknown>;

/** In-memory PostgREST stub for the session/record chains used by academic.ts. */
function makeClient(seed: { sessions?: Row[]; records?: Row[] } = {}) {
  const db: Record<string, Row[]> = {
    attendance_sessions: [...(seed.sessions ?? [])],
    attendance_records: [...(seed.records ?? [])],
  };
  const writes: Array<{ table: string; op: string; payload?: unknown }> = [];
  let seq = 1;
  const match = (rows: Row[], filters: Array<[string, unknown]>) =>
    rows.filter((r) => filters.every(([c, v]) => r[c] === v));
  const client = {
    from: (table: string) => {
      const rows = (db[table] ??= []);
      return {
        select: () => {
          const filters: Array<[string, unknown]> = [];
          const chain: Record<string, unknown> = {
            eq: (c: string, v: unknown) => {
              filters.push([c, v]);
              return chain;
            },
            order: () => chain,
            limit: async () => ({ data: match(rows, filters), error: null }),
            then: (resolve: (v: unknown) => unknown) => resolve({ data: match(rows, filters), error: null }),
          };
          return chain;
        },
        insert: (payload: Row | Row[]) => {
          writes.push({ table, op: "insert", payload });
          const list = (Array.isArray(payload) ? payload : [payload]).map((r) => ({ id: `${table}-${seq++}`, ...r }));
          rows.push(...list);
          const result = { data: list, error: null };
          return {
            select: () => ({ single: async () => ({ data: list[0], error: null }) }),
            then: (resolve: (v: unknown) => unknown) => resolve(result),
          };
        },
        update: (patch: Row) => ({
          eq: async (c: string, v: unknown) => {
            writes.push({ table, op: "update", payload: patch });
            for (const r of match(rows, [[c, v]])) Object.assign(r, patch);
            return { data: [], error: null };
          },
        }),
        delete: () => ({
          eq: async (c: string, v: unknown) => {
            writes.push({ table, op: "delete" });
            for (const r of match(rows, [[c, v]])) rows.splice(rows.indexOf(r), 1);
            return { data: [], error: null };
          },
        }),
      };
    },
  };
  return { client: client as never, db, writes };
}

describe("session counting: explicit save only", () => {
  it("opening the page / choosing a class or date creates no session", async () => {
    const { client, db, writes } = makeClient();
    const day = await fetchDayAttendance(client, "class-1", "2026-10-20");
    await fetchDayAttendance(client, "class-1", "2026-10-19");
    expect(day.session).toBeNull();
    expect(day.records).toEqual([]);
    expect(writes).toEqual([]);
    expect(db.attendance_sessions).toHaveLength(0);
    expect(countClassDates(db.attendance_sessions as never, "class-1", "2026-10-20")).toBe(0);
  });

  it("explicit save creates exactly one counted session", async () => {
    const { client, db } = makeClient();
    await saveSessionAttendance(client, {
      classId: "class-1",
      date: "2026-10-20",
      instructorId: "inst-1",
      entries: [{ studentId: "stu-1", status: "Present" }],
    });
    expect(db.attendance_sessions).toHaveLength(1);
    expect(countClassDates(db.attendance_sessions as never, "class-1", "2026-10-20")).toBe(1);
  });
});

describe("session counting: zero-present confirm", () => {
  it("requires confirm when nobody is Present or Late", () => {
    expect(needsZeroPresentConfirm([{ status: "Absent" }, { status: "Absent" }])).toBe(true);
    expect(needsZeroPresentConfirm([])).toBe(true);
  });

  it("does not require confirm when someone is Present or Late", () => {
    expect(needsZeroPresentConfirm([{ status: "Absent" }, { status: "Late" }])).toBe(false);
    expect(needsZeroPresentConfirm([{ status: "Present" }])).toBe(false);
  });

  it("confirmed all-absent save records a held session with every student Absent", async () => {
    const { client, db } = makeClient();
    await saveSessionAttendance(client, {
      classId: "class-1",
      date: "2026-10-20",
      instructorId: "inst-1",
      entries: [
        { studentId: "stu-1", status: "Absent" },
        { studentId: "stu-2", status: "Absent" },
      ],
    });
    expect(partitionSessions(db.attendance_sessions).counted).toHaveLength(1);
    expect(db.attendance_records.map((r) => r.status)).toEqual(["Absent", "Absent"]);
  });
});

describe("session counting: cancelled sessions", () => {
  it("cancelled session has no records and is excluded from totals", async () => {
    const { client, db } = makeClient({
      sessions: [{ id: "s-held", class_id: "class-1", attendance_date: "2026-10-19", report_status: "saved" }],
    });
    await cancelSession(client, { classId: "class-1", date: "2026-10-20", instructorId: "inst-1" });
    expect(db.attendance_sessions).toHaveLength(2);
    const { counted, cancelled } = partitionSessions(db.attendance_sessions);
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0].report_status).toBe("cancelled");
    expect(countClassDates(counted as never, "class-1", "2026-10-20")).toBe(1);
    expect(db.attendance_records).toHaveLength(0);
  });

  it("cancelling an already-saved date removes its records and stops counting it", async () => {
    const { client, db } = makeClient({
      sessions: [{ id: "s-1", class_id: "class-1", attendance_date: "2026-10-20", report_status: "saved" }],
      records: [{ id: "r-1", session_id: "s-1", student_id: "stu-1", status: "Present" }],
    });
    await cancelSession(client, { classId: "class-1", date: "2026-10-20", instructorId: "inst-1" });
    expect(db.attendance_records).toHaveLength(0);
    expect(partitionSessions(db.attendance_sessions).counted).toHaveLength(0);
    const day = await fetchDayAttendance(client, "class-1", "2026-10-20");
    expect(day.cancelled).toBe(true);
  });

  it("saving attendance on a cancelled date restores it as held", async () => {
    const { client, db } = makeClient({
      sessions: [{ id: "s-1", class_id: "class-1", attendance_date: "2026-10-20", report_status: "cancelled" }],
    });
    await saveSessionAttendance(client, {
      classId: "class-1",
      date: "2026-10-20",
      instructorId: "inst-1",
      entries: [{ studentId: "stu-1", status: "Present" }],
    });
    expect(db.attendance_sessions[0].report_status).toBe("saved");
    expect(partitionSessions(db.attendance_sessions).counted).toHaveLength(1);
  });
});
