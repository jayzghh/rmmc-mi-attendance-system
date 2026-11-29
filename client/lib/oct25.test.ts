import { describe, expect, it, vi } from "vitest";
import { enrolledStudents } from "./academic";
import { createSupabaseMessageAdapter, type MessageRemoteDeps } from "./messages-remote";

describe("enrolledStudents", () => {
  const students = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("keeps only students who are in a class", () => {
    const rosters = new Map([["k1", [{ id: "a" }]], ["k2", [{ id: "b" }]]]);
    expect(enrolledStudents(students, rosters).map((s) => s.id)).toEqual(["a", "b"]);
  });
  it("ignores rosters of classes that no longer exist", () => {
    const rosters = new Map([["k1", [{ id: "a" }]], ["gone", [{ id: "c" }]]]);
    expect(enrolledStudents(students, rosters, ["k1"]).map((s) => s.id)).toEqual(["a"]);
  });
});

describe("message delete", () => {
  function deps(over: Partial<MessageRemoteDeps> = {}): MessageRemoteDeps {
    return {
      getSessionUserId: async () => "me",
      selectReceived: async () => ({ rows: [], error: null }),
      selectSent: async () => ({ rows: [], error: null }),
      insertOwn: async () => ({ row: null, error: null }),
      ...over,
    };
  }
  it("sends only real database ids to the server", async () => {
    const deleteOwn = vi.fn(async () => ({ error: null }));
    const adapter = createSupabaseMessageAdapter(deps({ deleteOwn }));
    await adapter.deleteForMe(["msg-local-1", "0b6c3a52-9b7e-4c1e-a3a1-2f6f0e9d7a11"]);
    expect(deleteOwn).toHaveBeenCalledWith(["0b6c3a52-9b7e-4c1e-a3a1-2f6f0e9d7a11"]);
  });
  it("refuses when signed out", async () => {
    const adapter = createSupabaseMessageAdapter(deps({ getSessionUserId: async () => null, deleteOwn: async () => ({ error: null }) }));
    await expect(adapter.deleteForMe(["0b6c3a52-9b7e-4c1e-a3a1-2f6f0e9d7a11"])).rejects.toThrow();
  });
  it("reports server errors", async () => {
    const adapter = createSupabaseMessageAdapter(deps({ deleteOwn: async () => ({ error: "nope" }) }));
    await expect(adapter.deleteForMe(["0b6c3a52-9b7e-4c1e-a3a1-2f6f0e9d7a11"])).rejects.toThrow("nope");
  });
});
