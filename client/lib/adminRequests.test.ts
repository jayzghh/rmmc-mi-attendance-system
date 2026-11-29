import { describe, expect, it } from "vitest";
import {
  approveRequest,
  fetchMyLatestRequest,
  fetchPendingRequests,
  rejectRequest,
  requestDepartmentHead,
  requestJoinsExistingDepartment,
} from "./adminRequests";

type Client = Parameters<typeof requestDepartmentHead>[1];

describe("requestJoinsExistingDepartment", () => {
  it("matches names ignoring case and extra spaces", () => {
    expect(requestJoinsExistingDepartment("  bs   information technology ", ["BS Information Technology"])).toBe(true);
    expect(requestJoinsExistingDepartment("BS Criminology", ["BS Information Technology"])).toBe(false);
    expect(requestJoinsExistingDepartment("   ", ["BS Information Technology"])).toBe(false);
  });
});

describe("requestDepartmentHead", () => {
  it("rejects a too-short name without calling the database", async () => {
    let called = false;
    const client = { rpc: async () => { called = true; return { data: null, error: null }; } } as unknown as Client;
    await expect(requestDepartmentHead(" a ", client)).rejects.toThrow("Enter your department name.");
    expect(called).toBe(false);
  });

  it("sends the cleaned name and returns the request id", async () => {
    let sent: unknown;
    const client = { rpc: async (_fn: string, args: unknown) => { sent = args; return { data: "req-1", error: null }; } } as unknown as Client;
    await expect(requestDepartmentHead("  BS   Criminology ", client)).resolves.toBe("req-1");
    expect(sent).toEqual({ p_department_name: "BS Criminology" });
  });

  it("shows a safe message for unexpected database errors", async () => {
    const client = { rpc: async () => ({ data: null, error: { message: 'relation "x" does not exist at line 4' } }) } as unknown as Client;
    await expect(requestDepartmentHead("BS Criminology", client)).rejects.toThrow("Could not send your request. Please try again.");
  });

  it("keeps the readable message when the database explains the rule", async () => {
    const client = { rpc: async () => ({ data: null, error: { message: "You already have admin access" } }) } as unknown as Client;
    await expect(requestDepartmentHead("BS Criminology", client)).rejects.toThrow("You already have admin access");
  });
});

describe("decisions", () => {
  it("approve calls the approve function with the request id", async () => {
    let call: unknown;
    const client = { rpc: async (fn: string, args: unknown) => { call = [fn, args]; return { data: {}, error: null }; } } as unknown as Client;
    await approveRequest("r1", client);
    expect(call).toEqual(["approve_admin_request", { p_request_id: "r1" }]);
  });

  it("reject sends a null note when empty", async () => {
    let call: unknown;
    const client = { rpc: async (fn: string, args: unknown) => { call = [fn, args]; return { data: null, error: null }; } } as unknown as Client;
    await rejectRequest("r1", "  ", client);
    expect(call).toEqual(["reject_admin_request", { p_request_id: "r1", p_note: null }]);
  });

  it("a non-top-admin gets the readable refusal", async () => {
    const client = { rpc: async () => ({ data: null, error: { message: "Only the top admin can approve requests" } }) } as unknown as Client;
    await expect(approveRequest("r1", client)).rejects.toThrow("Only the top admin can approve requests");
  });
});

describe("loading requests", () => {
  const chain = (rows: unknown[]) => {
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "order", "in"]) q[k] = () => q;
    q.limit = async () => ({ data: rows, error: null });
    q.then = (resolve: (v: unknown) => void) => resolve({ data: rows, error: null });
    return q;
  };

  it("returns the latest request or null", async () => {
    const some = { from: () => chain([{ id: "r1", status: "pending" }]) } as unknown as Client;
    const none = { from: () => chain([]) } as unknown as Client;
    expect((await fetchMyLatestRequest("u1", some))?.id).toBe("r1");
    expect(await fetchMyLatestRequest("u1", none)).toBeNull();
  });

  it("adds the requester's name and email to pending requests", async () => {
    const client = {
      from: (table: string) =>
        table === "admin_requests"
          ? chain([{ id: "r1", user_id: "u1", department_name: "BS Criminology", status: "pending" }])
          : chain([{ id: "u1", full_name: "Maria Cruz", email: "maria@example.com" }]),
    } as unknown as Client;
    const rows = await fetchPendingRequests(client);
    expect(rows[0]).toMatchObject({ person_name: "Maria Cruz", person_email: "maria@example.com" });
  });

  it("returns an empty list when nothing is pending", async () => {
    const client = { from: () => chain([]) } as unknown as Client;
    await expect(fetchPendingRequests(client)).resolves.toEqual([]);
  });
});

import { sendDecisionEmail } from "./adminRequests";
describe("sendDecisionEmail", () => {
  it("reports the address on success", async () => {
    const client = { functions: { invoke: async () => ({ data: { sent: true, to: "a@gmail.com" }, error: null }) } } as never;
    expect(await sendDecisionEmail("x", client)).toEqual({ sent: true, to: "a@gmail.com" });
  });
  it("never throws and passes on the function's reason", async () => {
    const response = { json: async () => ({ error: "Email is not set up yet" }) };
    const client = { functions: { invoke: async () => ({ data: null, error: { message: "non-2xx", context: response } }) } } as never;
    expect(await sendDecisionEmail("x", client)).toEqual({ sent: false, reason: "Email is not set up yet" });
    const broken = { functions: { invoke: async () => { throw new Error("offline"); } } } as never;
    expect(await sendDecisionEmail("x", broken)).toEqual({ sent: false, reason: "offline" });
  });
});
