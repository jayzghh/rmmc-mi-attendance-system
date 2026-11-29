import { describe, expect, it, vi } from "vitest";
import {
  NotificationScopeError,
  createLiveSupabaseNotificationDeps,
  markRemoteNotificationRead,
  mergeNotificationLists,
} from "./notifications-remote";
import type { LiveSupabaseClient, NotificationRemoteDeps } from "./notifications-remote";
import type { NotificationItem } from "./communications";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";

function localItem(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: "ntf-local-1",
    userId: "admin:test",
    type: "attendance",
    title: "Local",
    message: "Local only.",
    relatedEntityType: null,
    relatedEntityId: null,
    link: null,
    dedupeKey: null,
    isRead: false,
    createdAt: "2026-10-01T10:00:00.000Z",
    ...overrides,
  };
}

function remoteItem(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    userId: SESSION_ID,
    type: "report",
    title: "Remote",
    message: "From Supabase.",
    relatedEntityType: null,
    relatedEntityId: null,
    link: null,
    dedupeKey: null,
    isRead: false,
    createdAt: "2026-10-02T10:00:00.000Z",
    ...overrides,
  };
}

function depsMock(sessionId: string | null) {
  const updateOwnRead = vi.fn(
    async (_id: string, _uid: string): Promise<{ error: string | null }> => ({ error: null }),
  );
  const deps: NotificationRemoteDeps = {
    getSessionUserId: async () => sessionId,
    selectOwn: async () => ({ rows: [], error: null as string | null }),
    insertOwn: async () => ({ row: null, error: null as string | null }),
    updateOwnRead,
  };
  return { deps, updateOwnRead };
}

describe("markRemoteNotificationRead (bell, session-scoped, never delete)", () => {
  it("updates the owned row and nothing else", async () => {
    const { deps, updateOwnRead } = depsMock(SESSION_ID);
    await markRemoteNotificationRead(deps, "row-id-1");
    expect(updateOwnRead).toHaveBeenCalledTimes(1);
    expect(updateOwnRead).toHaveBeenCalledWith("row-id-1", SESSION_ID);
  });

  it("refuses without a session and never touches the table", async () => {
    const { deps, updateOwnRead } = depsMock(null);
    await expect(markRemoteNotificationRead(deps, "row-id-1")).rejects.toThrow(NotificationScopeError);
    expect(updateOwnRead).not.toHaveBeenCalled();
  });

  it("refuses a missing id without touching the table", async () => {
    const { deps, updateOwnRead } = depsMock(SESSION_ID);
    await expect(markRemoteNotificationRead(deps, "  ")).rejects.toThrow("Missing notification id.");
    expect(updateOwnRead).not.toHaveBeenCalled();
  });

  it("fails clearly when the update path is unavailable", async () => {
    const deps: NotificationRemoteDeps = {
      getSessionUserId: async () => SESSION_ID,
      selectOwn: async () => ({ rows: [], error: null as string | null }),
      insertOwn: async () => ({ row: null, error: null as string | null }),
    };
    await expect(markRemoteNotificationRead(deps, "row-id-1")).rejects.toThrow("not available");
  });

  it("surfaces remote errors", async () => {
    const { deps } = depsMock(SESSION_ID);
    const failing: NotificationRemoteDeps = {
      ...deps,
      updateOwnRead: async () => ({ error: "policy denied" }),
    };
    await expect(markRemoteNotificationRead(failing, "row-id-1")).rejects.toThrow("policy denied");
  });
});

describe("live wiring updateOwnRead (confirmed columns, owner-scoped)", () => {
  function mockClient(updateError: string | null) {
    const eqUser = vi.fn(async () => ({ error: updateError ? { message: updateError } : null }));
    const eqId = vi.fn(() => ({ eq: eqUser }));
    const update = vi.fn(() => ({ eq: eqId }));
    const from = vi.fn(() => ({
      update,
      select: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }),
      insert: () => ({ select: () => ({ single: async () => ({ data: null, error: null }) }) }),
    }));
    const client = {
      auth: { getUser: async () => ({ data: { user: { id: SESSION_ID } }, error: null }) },
      from,
    } as unknown as LiveSupabaseClient;
    return { client, from, update, eqId, eqUser };
  }

  it("updates is_read scoped to id + session user", async () => {
    const { client, from, update, eqId, eqUser } = mockClient(null);
    const deps = createLiveSupabaseNotificationDeps(client);
    const result = await deps.updateOwnRead?.("row-id-9", SESSION_ID);
    expect(result).toEqual({ error: null });
    expect(from).toHaveBeenCalledWith("notifications");
    expect(update).toHaveBeenCalledWith({ is_read: true });
    expect(eqId).toHaveBeenCalledWith("id", "row-id-9");
    expect(eqUser).toHaveBeenCalledWith("user_id", SESSION_ID);
  });

  it("returns the remote error message", async () => {
    const { client } = mockClient("row-level security denied");
    const deps = createLiveSupabaseNotificationDeps(client);
    const result = await deps.updateOwnRead?.("row-id-9", SESSION_ID);
    expect(result).toEqual({ error: "row-level security denied" });
  });
});

describe("bell display merge (local + remote namespaces stay separate)", () => {
  it("shows both layers without duplication or cross-writes", () => {
    const merged = mergeNotificationLists([localItem()], [remoteItem()]);
    expect(merged).toHaveLength(2);
    expect(merged.filter((n) => !n.isRead)).toHaveLength(2);
    // Newest first regardless of layer.
    expect(merged[0]?.id).toBe("aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee");
    // Re-merging (refresh twice) never duplicates.
    expect(mergeNotificationLists(merged, [remoteItem()])).toHaveLength(2);
  });
});
