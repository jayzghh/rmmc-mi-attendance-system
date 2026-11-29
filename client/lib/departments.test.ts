import { beforeEach, describe, expect, it } from "vitest";
import {
  DepartmentRequiredError,
  __resetDepartmentStore,
  adminDepartmentId,
  cleanDepartmentName,
  createDepartment,
  filterByDepartment,
  getActiveDepartmentId,
  isTopAdminUser,
  resolveDepartmentForNewRows,
  setActiveDepartmentId,
  setDepartmentsCache,
  setLockedDepartment,
} from "./departments";

const IT = { id: "dep-it", name: "BS Information Technology" };
const CRIM = { id: "dep-crim", name: "BS Criminology" };

type Client = Parameters<typeof createDepartment>[0];

function listClient(rows: Array<{ id: string; name: string }>) {
  return {
    from: () => ({
      select: () => ({ order: async () => ({ data: rows, error: null }) }),
    }),
  } as unknown as Client;
}

function insertClient(result: { data?: unknown; error?: { code?: string; message?: string } | null }) {
  return {
    from: () => ({
      insert: () => ({ select: () => ({ single: async () => ({ data: result.data ?? null, error: result.error ?? null }) }) }),
      select: () => ({ order: async () => ({ data: [IT, CRIM], error: null }) }),
    }),
  } as unknown as Client;
}

beforeEach(() => {
  __resetDepartmentStore();
});

describe("claim helpers", () => {
  it("reads the department from the trusted admin claim", () => {
    expect(adminDepartmentId({ app_metadata: { role: "admin", department_id: " dep-it " } })).toBe("dep-it");
    expect(adminDepartmentId({ app_metadata: { role: "admin" } })).toBeNull();
    expect(adminDepartmentId({ app_metadata: { department_id: "" } })).toBeNull();
    expect(adminDepartmentId(null)).toBeNull();
  });

  it("an admin with no department is the top admin; with one it is a department admin", () => {
    expect(isTopAdminUser({ app_metadata: { role: "admin" } })).toBe(true);
    expect(isTopAdminUser({ app_metadata: { role: "admin", department_id: "dep-it" } })).toBe(false);
    expect(isTopAdminUser({ app_metadata: { role: "instructor" } })).toBe(false);
    expect(isTopAdminUser(undefined)).toBe(false);
  });
});

describe("filterByDepartment", () => {
  const rows = [
    { id: "a", department_id: "dep-it" },
    { id: "b", department_id: "dep-crim" },
    { id: "c", department_id: null },
    { id: "d" },
  ];
  it("returns everything for All departments", () => {
    expect(filterByDepartment(rows, null)).toHaveLength(4);
  });
  it("keeps only the chosen department and hides unlabeled rows", () => {
    expect(filterByDepartment(rows, "dep-it").map((r) => r.id)).toEqual(["a"]);
  });
});

describe("cleanDepartmentName", () => {
  it("trims, collapses spaces and caps the length", () => {
    expect(cleanDepartmentName("  BS   Criminology  ")).toBe("BS Criminology");
    expect(cleanDepartmentName("x".repeat(200))).toHaveLength(80);
  });
});

describe("active department store", () => {
  it("defaults to All and remembers a choice", () => {
    expect(getActiveDepartmentId()).toBeNull();
    setActiveDepartmentId("dep-it");
    expect(getActiveDepartmentId()).toBe("dep-it");
  });

  it("a locked (department admin) scope wins and cannot be switched away", () => {
    setLockedDepartment("dep-crim");
    expect(getActiveDepartmentId()).toBe("dep-crim");
    setActiveDepartmentId("dep-it");
    expect(getActiveDepartmentId()).toBe("dep-crim");
    setLockedDepartment(null);
    expect(getActiveDepartmentId()).toBeNull();
  });

  it("forgets a stored choice that is not in the loaded list", () => {
    setActiveDepartmentId("dep-gone");
    setDepartmentsCache([IT, CRIM]);
    expect(getActiveDepartmentId()).toBeNull();
    setActiveDepartmentId("dep-crim");
    setDepartmentsCache([IT, CRIM]);
    expect(getActiveDepartmentId()).toBe("dep-crim");
  });
});

describe("resolveDepartmentForNewRows", () => {
  it("uses the active department", async () => {
    setActiveDepartmentId("dep-crim");
    await expect(resolveDepartmentForNewRows(listClient([IT, CRIM]))).resolves.toBe("dep-crim");
  });

  it("uses the only department when there is exactly one", async () => {
    await expect(resolveDepartmentForNewRows(listClient([IT]))).resolves.toBe("dep-it");
  });

  it("refuses to create unlabeled rows when several departments exist and none is chosen", async () => {
    await expect(resolveDepartmentForNewRows(listClient([IT, CRIM]))).rejects.toBeInstanceOf(DepartmentRequiredError);
  });

  it("returns null when no departments exist yet", async () => {
    await expect(resolveDepartmentForNewRows(listClient([]))).resolves.toBeNull();
  });

  it("never throws when the department list cannot be loaded", async () => {
    const broken = { from: () => { throw new Error("offline"); } } as unknown as Client;
    await expect(resolveDepartmentForNewRows(broken)).resolves.toBeNull();
  });
});

describe("createDepartment", () => {
  it("rejects an empty name without a request", async () => {
    await expect(createDepartment(insertClient({}), "   ")).rejects.toThrow("Enter a department name.");
  });

  it("explains a duplicate name", async () => {
    await expect(createDepartment(insertClient({ error: { code: "23505", message: "dup" } }), "BS Criminology")).rejects.toThrow(
      'A department named "BS Criminology" already exists.'
    );
  });

  it("returns the new department and refreshes the cache", async () => {
    const created = await createDepartment(insertClient({ data: CRIM }), " BS Criminology ");
    expect(created).toEqual(CRIM);
    await expect(resolveDepartmentForNewRows(listClient([]))).rejects.toBeInstanceOf(DepartmentRequiredError);
  });
});

import { canEditDepartment, homeDepartmentId, writableDepartmentId } from "./departments";
describe("top admin is view only outside their home department", () => {
  const top = { app_metadata: { role: "admin", home_department_id: "it" } };
  const head = { app_metadata: { role: "admin", department_id: "crim" } };
  it("reads the claims", () => {
    expect(homeDepartmentId(top)).toBe("it");
    expect(writableDepartmentId(top)).toBe("it");
    expect(writableDepartmentId(head)).toBe("crim");
  });
  it("decides who may edit", () => {
    expect(canEditDepartment(top, "it")).toBe(true);
    expect(canEditDepartment(top, "crim")).toBe(false);
    expect(canEditDepartment(top, null)).toBe(false);
    expect(canEditDepartment(head, "crim")).toBe(true);
    expect(canEditDepartment({ app_metadata: { role: "admin" } }, "it")).toBe(false);
    expect(canEditDepartment({ app_metadata: { role: "instructor" } }, "it")).toBe(false);
  });
});
