import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { createAuthMiddleware, extractBearerToken, isAdminClaim } from "./auth";

function mockRes() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number; body: unknown };
}

function mockReq(authorization?: string) {
  return { headers: authorization ? { authorization } : {} } as Request;
}

describe("extractBearerToken", () => {
  it("extracts the token from a Bearer header", () => {
    expect(extractBearerToken("Bearer abc123")).toBe("abc123");
    expect(extractBearerToken("bearer abc123")).toBe("abc123");
    expect(extractBearerToken("Bearer   spaced  ")).toBe("spaced");
  });

  it("returns null when absent or malformed", () => {
    expect(extractBearerToken(undefined)).toBeNull();
    expect(extractBearerToken("")).toBeNull();
    expect(extractBearerToken("Token abc")).toBeNull();
    expect(extractBearerToken("Bearer ")).toBeNull();
    expect(extractBearerToken("Bearer")).toBeNull();
  });
});

describe("isAdminClaim", () => {
  it("accepts only an exact app_metadata.role of 'admin'", () => {
    expect(isAdminClaim({ app_metadata: { role: "admin" } })).toBe(true);
    expect(isAdminClaim(null)).toBe(false);
    expect(isAdminClaim(undefined)).toBe(false);
    expect(isAdminClaim({})).toBe(false);
    expect(isAdminClaim({ app_metadata: null })).toBe(false);
    expect(isAdminClaim({ app_metadata: { role: "instructor" } })).toBe(false);
    expect(isAdminClaim({ app_metadata: { role: "Admin" } })).toBe(false);
  });

  it("ignores self-asserted user_metadata.role", () => {
    const spoof: {
      app_metadata: Record<string, unknown>;
      user_metadata: Record<string, unknown>;
    } = { app_metadata: { provider: "email" }, user_metadata: { role: "admin" } };
    expect(isAdminClaim(spoof)).toBe(false);
  });
});

describe("requireAuth / requireAdmin", () => {
  const instructor = { id: "user-1", email: "a@rmmc.edu.ph", app_metadata: { role: "instructor" } };
  const admin = { id: "user-2", email: "admin@rmmc.edu.ph", app_metadata: { role: "admin" } };

  it("requireAuth returns 401 without a token and never calls next", async () => {
    const { requireAuth } = createAuthMiddleware(async () => null);
    const res = mockRes();
    const next = vi.fn();
    await requireAuth(mockReq(), res, next);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("requireAuth returns 401 for an unverifiable token", async () => {
    const { requireAuth } = createAuthMiddleware(async () => null);
    const res = mockRes();
    const next = vi.fn();
    await requireAuth(mockReq("Bearer bad"), res, next);
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("requireAuth attaches the verified user and calls next", async () => {
    const { requireAuth } = createAuthMiddleware(async () => instructor);
    const req = mockReq("Bearer good");
    const res = mockRes();
    const next = vi.fn();
    await requireAuth(req, res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(req.authUser).toEqual(instructor);
  });

  it("requireAdmin returns 403 for a verified non-admin", async () => {
    const { requireAdmin } = createAuthMiddleware(async () => instructor);
    const req = mockReq("Bearer good");
    const res = mockRes();
    const next = vi.fn();
    await requireAdmin(req, res, next);
    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
    expect(req.authUser).toBeUndefined();
  });

  it("requireAdmin allows a verified admin claim", async () => {
    const { requireAdmin } = createAuthMiddleware(async () => admin);
    const req = mockReq("Bearer good");
    const res = mockRes();
    const next = vi.fn();
    await requireAdmin(req, res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(req.authUser).toEqual(admin);
  });
});
