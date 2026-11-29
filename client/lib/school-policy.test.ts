import { describe, expect, it } from "vitest";
import { DEFAULT_SCHOOL_POLICY, saveSchoolPolicy, validatePolicy } from "./school-policy";

function stubClient(row: Record<string, unknown> | null, error: { message: string } | null = null) {
  const calls: Array<Record<string, unknown>> = [];
  const chain = {
    update: (payload: Record<string, unknown>) => {
      calls.push(payload);
      return chain;
    },
    eq: () => chain,
    select: () => chain,
    maybeSingle: async () => ({ data: row, error }),
  };
  return { client: { from: () => chain } as never, calls };
}

describe("school policy", () => {
  it("defaults to the school rule: 4 absences, 3 in a row, 75%", () => {
    expect(DEFAULT_SCHOOL_POLICY).toMatchObject({ maxAbsences: 4, maxConsecutive: 3, targetRate: 75 });
  });

  it("explains invalid values", () => {
    expect(validatePolicy({ maxAbsences: 4, maxConsecutive: 3, targetRate: 75 })).toBe("");
    expect(validatePolicy({ maxAbsences: 0, maxConsecutive: 3, targetRate: 75 })).not.toBe("");
    expect(validatePolicy({ maxAbsences: 4, maxConsecutive: 5, targetRate: 75 })).toMatch(/in a row/);
    expect(validatePolicy({ maxAbsences: 4, maxConsecutive: 3, targetRate: 101 })).not.toBe("");
    expect(validatePolicy({ maxAbsences: 4.5, maxConsecutive: 3, targetRate: 75 })).not.toBe("");
  });

  it("saves and returns the stored values", async () => {
    const { client, calls } = stubClient({ max_absences: 5, max_consecutive: 3, target_rate: 80, updated_at: "2026-11-08T00:00:00Z" });
    const saved = await saveSchoolPolicy(client, { maxAbsences: 5, maxConsecutive: 3, targetRate: 80 }, "u1");
    expect(saved).toMatchObject({ maxAbsences: 5, maxConsecutive: 3, targetRate: 80 });
    expect(calls[0]).toMatchObject({ max_absences: 5, max_consecutive: 3, target_rate: 80, updated_by: "u1" });
  });

  it("reports when the account is not allowed to change it (0 rows updated)", async () => {
    const { client } = stubClient(null);
    await expect(saveSchoolPolicy(client, { maxAbsences: 4, maxConsecutive: 3, targetRate: 75 }, "u2")).rejects.toThrow(/super admin/);
  });

  it("never sends invalid values", async () => {
    const { client, calls } = stubClient(null);
    await expect(saveSchoolPolicy(client, { maxAbsences: 2, maxConsecutive: 3, targetRate: 75 }, "u3")).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});
