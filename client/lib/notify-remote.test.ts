import { describe, expect, it, vi } from "vitest";
import {
  deliverOrFallback,
  notifyRemoteAdmins,
  notifyRemoteUser,
  type RpcClient,
} from "./notify-remote";

const UID = "123e4567-e89b-12d3-a456-426614174000";

function mockClient(result: { data?: unknown; error?: { message?: string } | null } = {}) {
  const rpc = vi.fn(async (_fn: string, _args: Record<string, unknown>) => ({
    data: result.data ?? null,
    error: result.error ?? null,
  }));
  return { client: { rpc } as RpcClient, rpc };
}

describe("notifyRemoteUser", () => {
  it("calls notify_user with trimmed, clipped args", async () => {
    const { client, rpc } = mockClient({ data: "new-id" });
    const res = await notifyRemoteUser(client, {
      userId: UID,
      title: `  ${"t".repeat(250)}  `,
      message: "m".repeat(2100),
      type: "assignment",
    });
    expect(res).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledTimes(1);
    const [fn, args] = rpc.mock.calls[0];
    expect(fn).toBe("notify_user");
    expect(args.p_user_id).toBe(UID);
    expect((args.p_title as string).length).toBe(200);
    expect((args.p_message as string).length).toBe(2000);
    expect(args.p_type).toBe("assignment");
  });

  it("does not call the network for a local id", async () => {
    const { client, rpc } = mockClient();
    const res = await notifyRemoteUser(client, { userId: "instructor:jane", title: "Hi" });
    expect(res.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns ok:false on a DB error without throwing", async () => {
    const { client } = mockClient({ error: { message: "boom" } });
    await expect(notifyRemoteUser(client, { userId: UID, title: "Hi" })).resolves.toEqual({
      ok: false,
      error: "boom",
    });
  });

  it("returns ok:false when rpc rejects", async () => {
    const client = { rpc: () => Promise.reject(new Error("net")) } as unknown as RpcClient;
    const res = await notifyRemoteUser(client, { userId: UID, title: "Hi" });
    expect(res.ok).toBe(false);
  });

  it("returns ok:false for a client without rpc", async () => {
    const res = await notifyRemoteUser({} as unknown as RpcClient, { userId: UID, title: "Hi" });
    expect(res.ok).toBe(false);
  });

  it("does not call for an empty title", async () => {
    const { client, rpc } = mockClient();
    const res = await notifyRemoteUser(client, { userId: UID, title: "   " });
    expect(res.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("notifyRemoteAdmins", () => {
  it("calls notify_admins and returns the count", async () => {
    const { client, rpc } = mockClient({ data: 2 });
    const res = await notifyRemoteAdmins(client, {
      title: "x".repeat(300),
      message: "y".repeat(2500),
      type: "attendance",
    });
    expect(res).toEqual({ ok: true, count: 2 });
    const [fn, args] = rpc.mock.calls[0];
    expect(fn).toBe("notify_admins");
    expect((args.p_title as string).length).toBe(200);
    expect((args.p_message as string).length).toBe(2000);
    expect(args.p_type).toBe("attendance");
  });

  it("returns ok:false on error, missing rpc, or empty title", async () => {
    const err = mockClient({ error: { message: "nope" } });
    expect(await notifyRemoteAdmins(err.client, { title: "Hi" })).toEqual({ ok: false, error: "nope", count: 0 });
    expect((await notifyRemoteAdmins({} as unknown as RpcClient, { title: "Hi" })).ok).toBe(false);
    const empty = mockClient();
    expect((await notifyRemoteAdmins(empty.client, { title: " " })).ok).toBe(false);
    expect(empty.rpc).not.toHaveBeenCalled();
  });
});

describe("deliverOrFallback", () => {
  it("skips the fallback on success", async () => {
    const fb = vi.fn();
    await deliverOrFallback(Promise.resolve({ ok: true }), fb);
    expect(fb).not.toHaveBeenCalled();
  });

  it("runs the fallback on ok:false", async () => {
    const fb = vi.fn();
    await deliverOrFallback(Promise.resolve({ ok: false }), fb);
    expect(fb).toHaveBeenCalledTimes(1);
  });

  it("runs the fallback when the remote rejects, and never throws", async () => {
    const fb = vi.fn(() => {
      throw new Error("fallback broke");
    });
    await expect(deliverOrFallback(Promise.reject(new Error("x")), fb)).resolves.toBeUndefined();
    expect(fb).toHaveBeenCalledTimes(1);
  });
});
