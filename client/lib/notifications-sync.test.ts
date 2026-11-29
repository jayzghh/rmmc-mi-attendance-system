import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSupabaseNotificationAdapter,
  loadMergedNotifications,
  mergeNotificationLists,
  notifyUserWithRemoteBackup,
} from "./notifications-remote";
import type { NotificationRow } from "./notifications-remote";
import type { NotificationItem } from "./communications";

function installStorageStub() {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
  });
  vi.stubGlobal("window", { dispatchEvent: () => true });
  return store;
}

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";

function localItem(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: `ntf-local-${Math.random().toString(36).slice(2, 8)}`,
    userId: SESSION_ID,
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

function remoteRow(overrides: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    user_id: SESSION_ID,
    title: "Remote",
    message: "From Supabase.",
    type: "report",
    is_read: false,
    created_at: "2026-10-02T10:00:00.000Z",
    ...overrides,
  };
}

function depsMock(sessionId: string | null, rows: NotificationRow[] = []) {
  const selectOwn = vi.fn(async (authUserId: string) => ({
    rows: rows.filter((r) => r.user_id === authUserId),
    error: null as string | null,
  }));
  const insertOwn = vi.fn(async () => ({ row: remoteRow(), error: null as string | null }));
  return {
    deps: {
      getSessionUserId: async () => sessionId,
      selectOwn,
      insertOwn,
    },
    selectOwn,
    insertOwn,
  };
}

describe("mergeNotificationLists (pure, no storage side effects)", () => {
  it("unions local and remote by id, newest first", () => {
    const local = [localItem({ id: "a", createdAt: "2026-10-01T10:00:00.000Z" })];
    const remote = [
      {
        id: "b",
        userId: SESSION_ID,
        type: "report",
        title: "R",
        message: "M",
        relatedEntityType: null,
        relatedEntityId: null,
        link: null,
        dedupeKey: null,
        isRead: true,
        createdAt: "2026-10-03T10:00:00.000Z",
      } as NotificationItem,
    ];
    const merged = mergeNotificationLists(local, remote);
    expect(merged.map((n) => n.id)).toEqual(["b", "a"]);
  });

  it("is idempotent: re-syncing never duplicates", () => {
    const local = [localItem({ id: "a" })];
    const remote = [localItem({ id: "b" })];
    const once = mergeNotificationLists(local, remote);
    const twice = mergeNotificationLists(once, remote);
    expect(twice.map((n) => n.id).sort()).toEqual(once.map((n) => n.id).sort());
    expect(twice).toHaveLength(once.length);
  });

  it("collapses same-owner/same-dedupeKey repeats to the newest only", () => {
    const old = localItem({ id: "old", dedupeKey: "att:1", createdAt: "2026-10-01T10:00:00.000Z" });
    const young = localItem({ id: "new", dedupeKey: "att:1", createdAt: "2026-10-05T10:00:00.000Z" });
    const merged = mergeNotificationLists([old], [young]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.id).toBe("new");
  });

  it("keeps the same dedupeKey for different owners separate", () => {
    const mine = localItem({ id: "m", userId: SESSION_ID, dedupeKey: "att:1" });
    const theirs = localItem({ id: "t", userId: OTHER_ID, dedupeKey: "att:1" });
    expect(mergeNotificationLists([mine], [theirs])).toHaveLength(2);
  });
});

describe("loadMergedNotifications (opt-in dual read, local fallback)", () => {
  it("merges remote into local for the authenticated owner", async () => {
    const { deps, selectOwn } = depsMock(SESSION_ID, [remoteRow()]);
    const readLocal = vi.fn(() => [localItem({ id: "local-1" })]);
    const result = await loadMergedNotifications(deps, readLocal, SESSION_ID);
    expect(selectOwn).toHaveBeenCalledWith(SESSION_ID);
    expect(result.source).toBe("merged");
    expect(result.remoteAttempted).toBe(true);
    expect(result.remoteOk).toBe(true);
    expect(result.remoteError).toBeNull();
    expect(result.items.map((n) => n.id).sort()).toEqual(["aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", "local-1"]);
  });

  it("isolates ownership: requesting another user never queries remote", async () => {
    const { deps, selectOwn } = depsMock(SESSION_ID, [remoteRow()]);
    const mine = [localItem({ id: "local-1" })];
    const result = await loadMergedNotifications(deps, () => mine, OTHER_ID);
    expect(selectOwn).not.toHaveBeenCalled();
    expect(result).toMatchObject({ source: "local-only", remoteAttempted: false, remoteOk: false });
    expect(result.items).toEqual(mine);
    expect(result.remoteError).toMatch(/mismatch/i);
  });

  it("falls back to local when unauthenticated without querying", async () => {
    const { deps, selectOwn } = depsMock(null, [remoteRow({ user_id: OTHER_ID })]);
    const mine = [localItem({ id: "local-1" })];
    const result = await loadMergedNotifications(deps, () => mine, SESSION_ID);
    expect(selectOwn).not.toHaveBeenCalled();
    expect(result.items).toEqual(mine);
    expect(result.source).toBe("local-only");
    expect(result.remoteError).toMatch(/not authenticated/i);
  });

  it("falls back to local on remote errors and records the reason", async () => {
    const mine = [localItem({ id: "local-1" })];
    const result = await loadMergedNotifications(
      {
        getSessionUserId: async () => SESSION_ID,
        selectOwn: async () => ({ rows: [], error: "policy denied" }),
        insertOwn: vi.fn(async () => ({ row: null, error: null as string | null })),
      },
      () => mine,
      SESSION_ID,
    );
    expect(result.items).toEqual(mine);
    expect(result).toMatchObject({ source: "local-only", remoteAttempted: true, remoteError: "policy denied" });
  });

  it("survives a throwing local reader and still returns remote", async () => {
    const { deps } = depsMock(SESSION_ID, [remoteRow()]);
    const result = await loadMergedNotifications(
      deps,
      () => {
        throw new Error("storage unavailable");
      },
      SESSION_ID,
    );
    expect(result.source).toBe("merged");
    expect(result.items).toHaveLength(1);
  });
});

describe("notifyUserWithRemoteBackup (opt-in dual write, local first)", () => {
  const input = {
    userId: SESSION_ID,
    type: "attendance" as const,
    title: "Attendance",
    message: "Saved.",
  };

  it("writes locally and backs up remotely on success", async () => {
    const { deps, insertOwn } = depsMock(SESSION_ID);
    const saved = localItem({ title: "Attendance", message: "Saved." });
    const writeLocal = vi.fn(() => saved);
    const result = await notifyUserWithRemoteBackup(deps, writeLocal, input);
    expect(writeLocal).toHaveBeenCalledWith(input);
    expect(insertOwn).toHaveBeenCalledTimes(1);
    const sent = (insertOwn.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(sent).toMatchObject({ user_id: SESSION_ID, title: "Attendance" });
    expect(sent).not.toHaveProperty("dedupeKey");
    expect(sent).not.toHaveProperty("relatedEntityType");
    expect(result).toMatchObject({ local: saved, remoteAttempted: true, remoteOk: true });
  });

  it("preserves the local write but skips remote on owner mismatch", async () => {
    const { deps, insertOwn } = depsMock(SESSION_ID);
    const saved = localItem({ userId: OTHER_ID });
    const writeLocal = vi.fn(() => saved);
    const result = await notifyUserWithRemoteBackup(deps, writeLocal, { ...input, userId: OTHER_ID });
    expect(writeLocal).toHaveBeenCalled();
    expect(insertOwn).not.toHaveBeenCalled();
    expect(result).toMatchObject({ local: saved, remoteAttempted: false, remoteOk: false });
  });

  it("preserves the local write when unauthenticated", async () => {
    const { deps, insertOwn } = depsMock(null);
    const saved = localItem();
    const result = await notifyUserWithRemoteBackup(deps, vi.fn(() => saved), input);
    expect(insertOwn).not.toHaveBeenCalled();
    expect(result.local).toBe(saved);
    expect(result.remoteAttempted).toBe(false);
  });

  it("preserves the local write when remote fails", async () => {
    const saved = localItem();
    const result = await notifyUserWithRemoteBackup(
      {
        getSessionUserId: async () => SESSION_ID,
        selectOwn: vi.fn(async () => ({ rows: [], error: null as string | null })),
        insertOwn: async () => ({ row: null, error: "insert denied" }),
      },
      vi.fn(() => saved),
      input,
    );
    expect(result.local).toBe(saved);
    expect(result).toMatchObject({ remoteAttempted: true, remoteOk: false, remoteError: "insert denied" });
  });

  it("does not touch remote when nothing new was saved locally", async () => {
    const { deps, insertOwn } = depsMock(SESSION_ID);
    const result = await notifyUserWithRemoteBackup(deps, vi.fn(() => null), input);
    expect(insertOwn).not.toHaveBeenCalled();
    expect(result).toMatchObject({ local: null, remoteAttempted: false });
  });
});

describe("remote surface exposes no delete path", () => {
  it("adapter offers list/save only", () => {
    const { deps } = depsMock(SESSION_ID);
    const adapter = createSupabaseNotificationAdapter(deps);
    expect(Object.keys(adapter).sort()).toEqual(["list", "name", "save"]);
  });
});

describe("existing local behavior unchanged (gate still closed)", () => {
  beforeEach(() => {
    installStorageStub();
    vi.resetModules();
  });

  it("sync flows stay local-only end to end", async () => {
    const comms = await import("./communications");
    expect(comms.isNotificationRemoteEnabled()).toBe(false);
    expect(comms.getNotificationRemoteAdapter()).toBeNull();
    expect(comms.getNotificationPersistenceStatus()).toMatchObject({ enabled: false, mode: "local" });

    const item = comms.notifyUser({ userId: "admin:e2e", type: "report", title: "R", message: "M" });
    expect(item).not.toBeNull();
    expect(comms.getNotifications("admin:e2e")).toHaveLength(1);

    // The opt-in loader composes with the real local reader without storage writes.
    const remote = await import("./notifications-remote");
    const merged = await remote.loadMergedNotifications(
      {
        getSessionUserId: async () => null,
        selectOwn: vi.fn(async () => ({ rows: [], error: null as string | null })),
        insertOwn: vi.fn(async () => ({ row: null, error: null as string | null })),
      },
      comms.getNotifications,
      "admin:e2e",
    );
    expect(merged.source).toBe("local-only");
    expect(merged.items).toHaveLength(1);
  });
});
