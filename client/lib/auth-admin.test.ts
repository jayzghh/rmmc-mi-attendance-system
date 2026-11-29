import { describe, expect, it, vi } from "vitest";

// auth.tsx pulls the browser Supabase client at module load; it is irrelevant
// to the pure claim check and must not be constructed in unit tests.
vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { isTrustedAdmin } from "./auth";

describe("isTrustedAdmin (Stage 1 admin claim)", () => {
  it("returns true only for app_metadata.role === 'admin'", () => {
    expect(isTrustedAdmin({ app_metadata: { role: "admin" } })).toBe(true);
  });

  it("returns false for missing users and non-admin claims", () => {
    expect(isTrustedAdmin(null)).toBe(false);
    expect(isTrustedAdmin(undefined)).toBe(false);
    expect(isTrustedAdmin({})).toBe(false);
    expect(isTrustedAdmin({ app_metadata: null })).toBe(false);
    expect(isTrustedAdmin({ app_metadata: {} })).toBe(false);
    expect(isTrustedAdmin({ app_metadata: { role: "instructor" } })).toBe(false);
    expect(isTrustedAdmin({ app_metadata: { role: "Admin" } })).toBe(false);
    expect(isTrustedAdmin({ app_metadata: { role: "" } })).toBe(false);
  });

  it("never trusts self-asserted user_metadata.role", () => {
    const spoof: {
      app_metadata: Record<string, unknown>;
      user_metadata: Record<string, unknown>;
    } = { app_metadata: { provider: "email" }, user_metadata: { role: "admin" } };
    expect(isTrustedAdmin(spoof)).toBe(false);
  });
});
