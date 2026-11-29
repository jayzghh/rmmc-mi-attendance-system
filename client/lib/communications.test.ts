import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NotificationRemoteAdapter } from "./communications";

function installStorageStub() {
  const store = new Map<string, string>();
  const stub = {
    getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
  };
  vi.stubGlobal("localStorage", stub);
  vi.stubGlobal("window", { dispatchEvent: () => true });
  return store;
}

describe("communications notifications store (Stage 1: local-only)", () => {
  beforeEach(() => {
    installStorageStub();
    vi.resetModules();
  });

  async function load() {
    return await import("./communications");
  }

  it("starts empty for unknown users", async () => {
    const mod = await load();
    expect(mod.getNotifications("admin:nobody")).toEqual([]);
    expect(mod.getUnreadNotificationCount("admin:nobody")).toBe(0);
    expect(mod.getNotifications("")).toEqual([]);
  });

  it("notifyUser persists locally and filters by userId", async () => {
    const mod = await load();
    const first = mod.notifyUser({
      userId: "admin:a",
      type: "attendance",
      title: "Attendance Recorded",
      message: "Attendance was recorded.",
    });
    expect(first).not.toBeNull();

    const second = mod.notifyUser({
      userId: "instructor:b",
      type: "message",
      title: "Hello",
      message: "Hi.",
    });
    expect(second).not.toBeNull();

    expect(mod.getNotifications("admin:a")).toHaveLength(1);
    expect(mod.getNotifications("instructor:b")).toHaveLength(1);
    expect(mod.getUnreadNotificationCount("admin:a")).toBe(1);
  });

  it("respects dedupeKey and supports mark read flows", async () => {
    const mod = await load();
    const userId = "admin:dedupe";
    const once = mod.notifyUser({
      userId,
      type: "report",
      title: "Report",
      message: "First.",
      dedupeKey: "report:1",
    });
    expect(once).not.toBeNull();
    expect(
      mod.notifyUser({
        userId,
        type: "report",
        title: "Report",
        message: "Duplicate.",
        dedupeKey: "report:1",
      }),
    ).toBeNull();
    expect(mod.getNotifications(userId)).toHaveLength(1);

    const item = mod.getNotifications(userId)[0];
    mod.markNotificationRead(userId, item.id);
    expect(mod.getUnreadNotificationCount(userId)).toBe(0);

    mod.notifyUser({ userId, type: "class", title: "T2", message: "Second." });
    expect(mod.getUnreadNotificationCount(userId)).toBe(1);
    mod.markAllNotificationsRead(userId);
    expect(mod.getUnreadNotificationCount(userId)).toBe(0);
  });

  it("reports remote persistence as disabled and local as active", async () => {
    const mod = await load();
    expect(mod.isNotificationRemoteEnabled()).toBe(false);
    expect(mod.getNotificationRemoteAdapter()).toBeNull();
    const status = mod.getNotificationPersistenceStatus();
    expect(status.enabled).toBe(false);
    expect(status.mode).toBe("local");
    expect(status.hasAdapter).toBe(false);
    expect(status.reason.length).toBeGreaterThan(0);
  });

  it("does not attempt remote writes/reads while disabled, even with an adapter registered", async () => {
    const mod = await load();
    const list = vi.fn(async (_userId: string) => []);
    const save = vi.fn(async () => {});
    const adapter: NotificationRemoteAdapter = { name: "test-spy", list, save };

    mod.setNotificationRemoteAdapter(adapter);
    expect(mod.getNotificationRemoteAdapter()).toBe(adapter);

    // Registering an adapter must not flip the centralized gate.
    expect(mod.isNotificationRemoteEnabled()).toBe(false);
    expect(mod.getNotificationPersistenceStatus()).toMatchObject({
      enabled: false,
      mode: "local",
      hasAdapter: true,
    });

    // Existing local flows must not delegate to the remote adapter.
    mod.notifyUser({ userId: "admin:spy", type: "attendance", title: "T", message: "M" });
    mod.getNotifications("admin:spy");
    mod.markAllNotificationsRead("admin:spy");
    expect(list).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();

    // Local data must still be present under the existing key.
    expect(mod.getNotifications("admin:spy")).toHaveLength(1);

    mod.setNotificationRemoteAdapter(null);
    expect(mod.getNotificationRemoteAdapter()).toBeNull();
    expect(mod.getNotificationPersistenceStatus().hasAdapter).toBe(false);
  });

  it("keeps messaging local behavior unchanged", async () => {
    const mod = await load();
    const sender = mod.getAdminUser();
    const recipient = mod.instructorUserForName("Test Instructor");
    const result = mod.sendMessage({
      senderId: sender.id,
      senderName: sender.name,
      recipientId: recipient.id,
      recipientName: recipient.name,
      subject: "Subject",
      body: "Body",
    });
    expect(result.ok).toBe(true);
    expect(mod.getInbox(recipient.id)).toHaveLength(1);
    expect(mod.getSent(sender.id)).toHaveLength(1);
    // sendMessage notifies the recipient through the same local path.
    expect(mod.getNotifications(recipient.id).length).toBeGreaterThanOrEqual(1);
    expect(mod.isNotificationRemoteEnabled()).toBe(false);
  });
});
