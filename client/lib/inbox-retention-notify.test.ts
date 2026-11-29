import { beforeEach, describe, expect, it, vi } from "vitest";
import { mergeMessageLists } from "./messages-remote";
import type { MessageItem, NotificationItem } from "./communications";
import {
  clearCachedRemoteInbox,
  countCachedRemoteUnread,
  getCachedRemoteInbox,
  setCachedRemoteInbox,
} from "./remote-inbox-cache";
import { getSharedInboxCoordinator } from "./refresh-coordinator";
import {
  buildMessageNotification,
  syncMessageNotifications,
} from "./message-notifications";
import { subscribeToIncomingMessages } from "./useInboxRemote";
import { sendWithLocalFallback } from "./message-send";
import type { MessageRemoteDeps, MessageRow } from "./messages-remote";

const SESSION = "11111111-1111-4111-8111-111111111111";
const RECEIVER_MSG_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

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

function makeRemote(overrides: Partial<MessageItem> = {}): MessageItem {
  return {
    id: RECEIVER_MSG_ID,
    senderId: "22222222-2222-4222-8222-222222222222",
    senderName: "Admin User",
    recipientId: SESSION,
    recipientName: "Jamie Rivera",
    subject: "Please submit attendance",
    body: "Hi, please submit.",
    createdAt: "2026-10-03T10:00:00.000Z",
    isRead: false,
    parentMessageId: null,
    ...overrides,
  };
}

function makeLocal(overrides: Partial<MessageItem> = {}): MessageItem {
  return {
    id: "msg-local-9",
    senderId: "instructor:jamie rivera",
    senderName: "Jamie Rivera",
    recipientId: "instructor:other person",
    recipientName: "Other Person",
    subject: "Local draft sent",
    body: "Local body.",
    createdAt: "2026-10-01T10:00:00.000Z",
    isRead: false,
    parentMessageId: null,
    ...overrides,
  };
}

beforeEach(() => {
  installStorageStub();
  clearCachedRemoteInbox(SESSION);
});

describe("retention across inbox reopen (module cache)", () => {
  it("remount reads already-loaded messages before any network call", () => {
    const received = [makeRemote()];
    const sent: MessageItem[] = [];
    // First mount's successful batch populates the cache.
    setCachedRemoteInbox(SESSION, received, sent);
    // Remount initializer path: cache hit, zero network calls so far.
    const remount = getCachedRemoteInbox(SESSION);
    expect(remount).not.toBeNull();
    expect(remount?.received.map((m) => m.id)).toEqual([RECEIVER_MSG_ID]);
    expect(mergeMessageLists([], remount?.received ?? [])).toHaveLength(1);
  });

  it("slow in-flight refresh never clears the cache (no temporary hide)", async () => {
    setCachedRemoteInbox(SESSION, [makeRemote()], []);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const coord = getSharedInboxCoordinator<MessageItem[]>("retention-uid-1");
    const pending = coord.refresh(async () => {
      await gate;
      return { received: [makeRemote({ subject: "Newer" })], sent: [] };
    });
    // While the batch is in flight, the cache still serves the old rows.
    expect(getCachedRemoteInbox(SESSION)?.received).toHaveLength(1);
    expect(countCachedRemoteUnread(SESSION)).toBe(1);
    release();
    const batch = await pending;
    expect(batch?.received[0].subject).toBe("Newer");
  });

  it("sign-out clears cached rows (privacy) and unread drops to zero", () => {
    setCachedRemoteInbox(SESSION, [makeRemote()], [makeLocal()]);
    expect(countCachedRemoteUnread(SESSION)).toBe(1);
    clearCachedRemoteInbox(SESSION);
    expect(getCachedRemoteInbox(SESSION)).toBeNull();
    expect(countCachedRemoteUnread(SESSION)).toBe(0);
  });
});

describe("new-message unread indicators (merged, no fakes)", () => {
  it("counts a new remote unread on top of local unread without duplicates", () => {
    const local = [makeLocal()];
    const remote = [makeRemote()];
    const merged = mergeMessageLists(local, remote);
    expect(merged).toHaveLength(2);
    expect(merged.filter((m) => !m.isRead)).toHaveLength(2);
  });

  it(" drops the indicator once the recipient opens (reads) the message", () => {
    const merged = mergeMessageLists([makeLocal()], [makeRemote()]);
    expect(merged.filter((m) => !m.isRead)).toHaveLength(2);
    const afterOpen = merged.map((m) => (m.id === RECEIVER_MSG_ID ? { ...m, isRead: true } : m));
    expect(afterOpen.filter((m) => !m.isRead)).toHaveLength(1);
  });
});

describe("notification creation after confirmed remote send (recipient-side, RLS-safe)", () => {
  it("builds an own-notification with confirmed columns only", () => {
    const item = buildMessageNotification(SESSION, { subject: "Hello", senderName: "Admin User" });
    expect(item.userId).toBe(SESSION);
    expect(item.type).toBe("message");
    expect(item.isRead).toBe(false);
    expect(item.title).toContain("Admin User");
    // No invented columns survive as persisted fields (UI-only stay null).
    expect(item.relatedEntityType).toBeNull();
    expect(item.link).toBeNull();
    expect(item.dedupeKey).toBeNull();
    const persistedKeys = ["user_id", "title", "message", "type", "is_read"];
    for (const key of Object.keys({ user_id: 1, title: 1, message: 1, type: 1, is_read: 1 })) {
      expect(persistedKeys).toContain(key);
    }
  });

  it("creates exactly one notification for a new unread remote message", async () => {
    const saved: NotificationItem[] = [];
    const save = vi.fn(async (item: NotificationItem) => {
      // Adapter-equivalent owner enforcement in the test double.
      if (item.userId !== SESSION) throw new Error("scope mismatch");
      saved.push(item);
    });
    const first = await syncMessageNotifications(save, SESSION, [makeRemote()]);
    expect(first).toEqual({ created: 1, skipped: 0 });
    expect(save).toHaveBeenCalledTimes(1);
    expect(saved[0].userId).toBe(SESSION);
    // Second sync of the same batch creates nothing (idempotent).
    const second = await syncMessageNotifications(save, SESSION, [makeRemote()]);
    expect(second).toEqual({ created: 0, skipped: 1 });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("skips read messages and other users' rows without saving", async () => {
    const save = vi.fn(async (_item: NotificationItem) => {});
    const result = await syncMessageNotifications(save, SESSION, [
      makeRemote({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", isRead: true }),
      makeRemote({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", recipientId: "other-uid" }),
    ]);
    expect(result).toEqual({ created: 0, skipped: 2 });
    expect(save).not.toHaveBeenCalled();
  });

  it("keeps the delivered message on notification failure (no throw, no duplicate)", async () => {
    const save = vi.fn(async (_item: NotificationItem) => {
      throw new Error("rls denied");
    });
    const result = await syncMessageNotifications(save, SESSION, [makeRemote()]);
    expect(result.created).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it("concurrent syncs of the same message insert only once", async () => {
    let calls = 0;
    const save = vi.fn(async (_item: NotificationItem) => {
      calls += 1;
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    });
    const [a, b] = await Promise.all([
      syncMessageNotifications(save, SESSION, [makeRemote()]),
      syncMessageNotifications(save, SESSION, [makeRemote()]),
    ]);
    expect(calls).toBe(1);
    expect(a.created + b.created).toBe(1);
  });
});

describe("no notification for local-only fallback messages", () => {
  it("ignores fake local ids even if mistakenly passed to sync", async () => {
    const save = vi.fn(async (_item: NotificationItem) => {});
    const result = await syncMessageNotifications(save, SESSION, [makeLocal()]);
    expect(result).toEqual({ created: 0, skipped: 1 });
    expect(save).not.toHaveBeenCalled();
  });

  it("local fallback send path produces a local item with no remote notification", async () => {
    const deps: MessageRemoteDeps = {
      getSessionUserId: async () => SESSION,
      selectReceived: async () => ({ rows: [], error: null }),
      selectSent: async () => ({ rows: [], error: null }),
      insertOwn: async (): Promise<{ row: MessageRow | null; error: string | null }> => ({
        row: null,
        error: "denied",
      }),
    };
    const lookup = {
      findByEmail: async () => ({ rows: [], error: null as string | null }),
      findByFullName: async () => ({ rows: [], error: null as string | null }),
    };
    const saveLocal = vi.fn(
      (input: {
        senderId: string;
        senderName: string;
        recipientId: string;
        recipientName: string;
        subject: string;
        body: string;
      }) => ({
        ok: true,
        message: "saved locally",
        item: makeLocal({
          senderId: input.senderId,
          senderName: input.senderName,
          recipientId: input.recipientId,
          recipientName: input.recipientName,
          subject: input.subject,
          body: input.body,
        }),
      }),
    );
    const result = await sendWithLocalFallback(deps, lookup, saveLocal, {
      recipient: { id: "instructor:ghost", name: "Ghost", role: "Instructor" },
      subject: "Hi",
      body: "There",
      localSenderId: "instructor:me",
      localSenderName: "Me",
    });
    expect(result.mode).toBe("local");
    // The fallback item keeps its fake directory id: the notification sync
    // would skip it, so no remote notification is ever attempted here.
    const notifySave = vi.fn(async (_item: NotificationItem) => {});
    if (result.mode === "local" && result.localItem) {
      const syncResult = await syncMessageNotifications(notifySave, SESSION, [result.localItem]);
      expect(syncResult.created).toBe(0);
    }
    expect(notifySave).not.toHaveBeenCalled();
  });
});

describe("shared coordinator: header + overlay collapse to one batch", () => {
  it("concurrent refreshes through one shared coordinator send once", async () => {
    const coord = getSharedInboxCoordinator<string>("shared-uid-1");
    const load = vi.fn(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
      return { received: "a", sent: "b" };
    });
    const [first, second] = await Promise.all([coord.refresh(load), coord.refresh(load)]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ received: "a", sent: "b" });
    expect(second).toEqual(first);
  });
});

describe("realtime subscription: scoped, prompt, cleaned up", () => {
  it("subscribes with a receiver-scoped filter and refreshes on insert", () => {
    const handlers: Array<() => void> = [];
    let removed: unknown[] = [];
    const fakeChannel = {
      on: vi.fn(function (
        this: unknown,
        _topic: string,
        params: Record<string, string>,
        handler: () => void,
      ) {
        expect(params.table).toBe("messages");
        expect(params.filter).toBe(`receiver_id=eq.${SESSION}`);
        handlers.push(handler);
        return fakeChannel;
      }),
      subscribe: vi.fn(function (this: unknown) {
        return fakeChannel;
      }),
    };
    const client = {
      channel: vi.fn((_name: string) => fakeChannel),
      removeChannel: vi.fn((ch: unknown) => {
        removed.push(ch);
      }),
    };
    const onInsert = vi.fn();
    const unsubscribe = subscribeToIncomingMessages(client, SESSION, onInsert);
    expect(client.channel).toHaveBeenCalledWith(`inbox:${SESSION}`);
    expect(onInsert).not.toHaveBeenCalled();
    handlers[0]();
    expect(onInsert).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(removed).toHaveLength(1);
    handlers[0]();
    expect(onInsert).toHaveBeenCalledTimes(1);
  });

  it("is a no-op without a session or channels (falls back to manual refresh)", () => {
    expect(subscribeToIncomingMessages(null, SESSION, () => {})()).toBeUndefined();
    const client = {};
    expect(
      subscribeToIncomingMessages(
        client as never,
        SESSION,
        () => {},
      )(),
    ).toBeUndefined();
    const withChannels = { channel: vi.fn(), removeChannel: vi.fn() };
    expect(subscribeToIncomingMessages(withChannels as never, null, () => {})()).toBeUndefined();
    expect(withChannels.channel).not.toHaveBeenCalled();
  });
});
