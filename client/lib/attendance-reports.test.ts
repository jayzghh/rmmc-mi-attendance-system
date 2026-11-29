import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  isSessionSubmitted,
  reportedSessionIds,
  sessionsForScope,
  submitSessions,
} from "./attendance-reports";

type Row = Record<string, unknown>;

const S = (id: string, classId: string, date: string) => ({
  id,
  class_id: classId,
  instructor_id: "u1",
  attendance_date: date,
});

describe("submitted-session reporting (real sessions, no local store)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("keys submitted sessions from ledger rows only", () => {
    const reports = [
      { session_id: "a" },
      { session_id: "c" },
    ];
    expect(reportedSessionIds(reports)).toEqual(new Set(["a", "c"]));
    expect(isSessionSubmitted(reports, "a")).toBe(true);
    expect(isSessionSubmitted(reports, "b")).toBe(false);
    expect(isSessionSubmitted(reports, "")).toBe(false);
  });

  it("scopes report coverage to today or all class sessions", () => {
    const sessions = [
      S("a", "c1", "2026-09-11"),
      S("b", "c1", "2026-09-12"),
      S("c", "c2", "2026-09-12"),
    ];
    expect(sessionsForScope(sessions, "c1", "today", "2026-09-12").map((s) => s.id)).toEqual(["b"]);
    expect(sessionsForScope(sessions, "c1", "all", "2026-09-12").map((s) => s.id)).toEqual(["b", "a"]);
    expect(sessionsForScope(sessions, "c9", "all", "2026-09-12")).toEqual([]);
  });

  it("submits only unsubmitted sessions and never duplicates ledger rows", async () => {
    const reported = new Set<string>(["s2"]);
    let seq = 0;
    const stateful = {
      from: (table: string) => ({
        select: () => ({
          eq: (_c: string, v: unknown) => ({
            limit: async () => {
              if (table === "attendance_reports") {
                return reported.has(String(v))
                  ? { data: [{ id: "r-" + String(v) }], error: null }
                  : { data: [], error: null };
              }
              return { data: [], error: null };
            },
          }),
        }),
        update: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
        insert: (row: Row) => ({
          select: () => ({
            single: async () => {
              if (table === "attendance_reports") {
                if (reported.has(String((row as Row).session_id))) {
                  return { data: null, error: { code: "23505", message: "duplicate" } };
                }
                reported.add(String((row as Row).session_id));
                seq += 1;
                return { data: [{ id: "r-new-" + seq }], error: null };
              }
              return { data: [{ id: "audit-1" }], error: null };
            },
          }),
        }),
        delete: () => ({ eq: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) }),
      }),
    };
    const result = await submitSessions(stateful as never, { sessionIds: ["s1", "s2", "s1", ""], actorId: "u1", label: "CC106" });
    expect(result).toEqual({ submitted: 1, alreadySubmitted: 1 });
    expect(reported.has("s1")).toBe(true);
    expect(reported.has("s2")).toBe(true);
  });

  it("audit failure never fails the submission", async () => {
    const stateful = {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            limit: async () => {
              if (table === "attendance_reports") return { data: [], error: null };
              return { data: [], error: null };
            },
          }),
        }),
        update: () => ({ eq: () => Promise.resolve({ data: [{ id: "s9" }], error: null }) }),
        insert: (row: Row) => {
          if (table === "audit_logs") {
            return Promise.resolve({ data: null, error: { code: "42501", message: "denied" } });
          }
          return {
            select: () => ({
              single: async () => ({ data: { id: "r-9", ...(row as object) }, error: null }),
            }),
          };
        },
        delete: () => ({ eq: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }) }),
      }),
    };
    const result = await submitSessions(stateful as never, { sessionIds: ["s9"], actorId: "u1", label: "CC106" });
    expect(result.submitted).toBe(1);
  });

  it("rejects empty submission lists instead of inventing work", async () => {
    const stateful = { from: () => ({}) };
    await expect(submitSessions(stateful as never, { sessionIds: [], actorId: "u1", label: "X" })).rejects.toThrow("No attendance sessions to submit.");
  });
});
