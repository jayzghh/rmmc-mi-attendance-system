import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  NotificationScopeError,
  assertNotificationOwner,
  createSupabaseNotificationAdapter,
  mapNotificationItemToInsert,
  mapNotificationRowToItem,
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
}

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";

function makeItem(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: "local-1",
    userId: SESSION_ID,
    type: "attendance",
    title: "Attendance Recorded",
    message: "Recorded.",
    relatedEntityType: "attendance",
    relatedEntityId: "att-1",
    link: "/monitoring",
    dedupeKey: "att:1",
    isRead: false,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeRow(overrides: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    user_id: SESSION_ID,
    title: "Attendance Recorded",
    message: "Recorded.",
    type: "attendance",
    is_read: false,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("notifications-remote mapping (confirmed columns only)", () => {
  it("maps a full row to the UI item and drops UI-only persistence claims", () => {
    const item = mapNotificationRowToItem(makeRow());
    expect(item).toMatchObject({
      userId: SESSION_ID,
      type: "attendance",
      title: "Attendance Recorded",
      message: "Recorded.",
      isRead: false,
    });
    expect(item.relatedEntityType).toBeNull();
    expect(item.relatedEntityId).toBeNull();
    expect(item.link).toBeNull();
    expect(item.dedupeKey).toBeNull();
  });

  it("handles NULL message/type and unknown types safely", () => {
    const nulls = mapNotificationRowToItem(makeRow({ message: null, type: null }));
    expect(nulls.message).toBe("");
    expect(nulls.type).toBe("message");

    const unknown = mapNotificationRowToItem(makeRow({ type: "invented-type" }));
    expect(unknown.type).toBe("message");

    const read = mapNotificationRowToItem(makeRow({ is_read: true }));
    expect(read.isRead).toBe(true);
  });

  it("maps an item to an insert with only confirmed columns", () => {
    const input = mapNotificationItemToInsert(makeItem(), SESSION_ID);
    expect(input).toEqual({
      user_id: SESSION_ID,
      title: "Attendance Recorded",
      message: "Recorded.",
      type: "attendance",
      is_read: false,
    });
    expect(input).not.toHaveProperty("relatedEntityType");
    expect(input).not.toHaveProperty("dedupeKey");
    expect(input).not.toHaveProperty("link");
  });
});

describe("notifications-remote scoping (never trust caller ID)", () => {
  it("returns the session ID on match", () => {
    expect(assertNotificationOwner(SESSION_ID, SESSION_ID)).toBe(SESSION_ID);
  });

  it("fails safely when unauthenticated or IDs mismatch", () => {
    expect(() => assertNotificationOwner(SESSION_ID, null)).toThrow(NotificationScopeError);
    expect(() => assertNotificationOwner(SESSION_ID, "")).toThrow(NotificationScopeError);
    expect(() => assertNotificationOwner("", SESSION_ID)).toThrow(NotificationScopeError);
    expect(() => assertNotificationOwner(OTHER_ID, SESSION_ID)).toThrow(NotificationScopeError);
  });

  it("insert mapping enforces ownership", () => {
    expect(() => mapNotificationItemToInsert(makeItem(), null)).toThrow(NotificationScopeError);
    expect(() => mapNotificationItemToInsert(makeItem({ userId: OTHER_ID }), SESSION_ID)).toThrow(
      NotificationScopeError,
    );
  });
});

describe("notifications-remote adapter (session-scoped, safe failures)", () => {
  it("list() requires auth and never queries another user", async () => {
    const selectOwn = vi.fn(async () => ({ rows: [] as NotificationRow[], error: null as string | null }));
    const adapter = createSupabaseNotificationAdapter({
      getSessionUserId: async () => null,
      selectOwn,
      insertOwn: vi.fn(async () => ({ row: null, error: null as string | null })),
    });
    await expect(adapter.list(SESSION_ID)).rejects.toThrow(NotificationScopeError);
    expect(selectOwn).not.toHaveBeenCalled();

    const mismatch = createSupabaseNotificationAdapter({
      getSessionUserId: async () => SESSION_ID,
      selectOwn,
      insertOwn: vi.fn(async () => ({ row: null, error: null as string | null })),
    });
    await expect(mismatch.list(OTHER_ID)).rejects.toThrow(NotificationScopeError);
    expect(selectOwn).not.toHaveBeenCalled();
  });

  it("list() queries only the session owner and maps rows", async () => {
    const selectOwn = vi.fn(async (authUserId: string) => ({
      rows: [makeRow({ user_id: authUserId })],
      error: null as string | null,
    }));
    const adapter = createSupabaseNotificationAdapter({
      getSessionUserId: async () => SESSION_ID,
      selectOwn,
      insertOwn: vi.fn(async () => ({ row: null, error: null as string | null })),
    });
    const items = await adapter.list(SESSION_ID);
    expect(selectOwn).toHaveBeenCalledWith(SESSION_ID);
    expect(items).toHaveLength(1);
    expect(items[0].userId).toBe(SESSION_ID);
    expect(items[0].dedupeKey).toBeNull();
  });

  it("list() surfaces remote errors without leaking rows", async () => {
    const adapter = createSupabaseNotificationAdapter({
      getSessionUserId: async () => SESSION_ID,
      selectOwn: async () => ({ rows: [], error: "row-level security: denied" }),
      insertOwn: vi.fn(async () => ({ row: null, error: null as string | null })),
    });
    await expect(adapter.list(SESSION_ID)).rejects.toThrow("row-level security: denied");
  });

  it("save() enforces ownership and sends only confirmed columns", async () => {
    const insertOwn = vi.fn(async () => ({ row: makeRow(), error: null as string | null }));
    const authed = createSupabaseNotificationAdapter({
      getSessionUserId: async () => SESSION_ID,
      selectOwn: vi.fn(async () => ({ rows: [], error: null as string | null })),
      insertOwn,
    });
    await authed.save(makeItem());
    expect(insertOwn).toHaveBeenCalledTimes(1);
    const firstCall = insertOwn.mock.calls[0];
    expect(firstCall).toBeDefined();
    const sent = (firstCall as unknown[])[0] as Record<string, unknown>;
    expect(sent.user_id).toBe(SESSION_ID);
    expect(sent).not.toHaveProperty("relatedEntityType");
    expect(sent).not.toHaveProperty("dedupeKey");

    const unauthed = createSupabaseNotificationAdapter({
      getSessionUserId: async () => null,
      selectOwn: vi.fn(async () => ({ rows: [], error: null as string | null })),
      insertOwn,
    });
    await expect(unauthed.save(makeItem())).rejects.toThrow(NotificationScopeError);

    const mismatched = createSupabaseNotificationAdapter({
      getSessionUserId: async () => SESSION_ID,
      selectOwn: vi.fn(async () => ({ rows: [], error: null as string | null })),
      insertOwn,
    });
    await expect(mismatched.save(makeItem({ userId: OTHER_ID }))).rejects.toThrow(NotificationScopeError);
  });

  it("save() surfaces remote errors", async () => {
    const adapter = createSupabaseNotificationAdapter({
      getSessionUserId: async () => SESSION_ID,
      selectOwn: vi.fn(async () => ({ rows: [], error: null as string | null })),
      insertOwn: async () => ({ row: null, error: "insert denied by policy" }),
    });
    await expect(adapter.save(makeItem())).rejects.toThrow("insert denied by policy");
  });
});

describe("notifications local fallback stays active (Stage 2A)", () => {
  beforeEach(() => {
    installStorageStub();
    vi.resetModules();
  });

  it("remote remains disabled and local flows still work", async () => {
    const comms = await import("./communications");
    expect(comms.isNotificationRemoteEnabled()).toBe(false);
    expect(comms.getNotificationPersistenceStatus()).toMatchObject({ enabled: false, mode: "local" });

    const item = comms.notifyUser({
      userId: "admin:fallback",
      type: "attendance",
      title: "Local",
      message: "Still local before migration.",
    });
    expect(item).not.toBeNull();
    expect(comms.getNotifications("admin:fallback")).toHaveLength(1);
  });
});
