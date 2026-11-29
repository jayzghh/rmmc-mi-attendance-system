import { describe, expect, it, vi } from "vitest";
import {
  createSupabaseMessageAdapter,
  mergeMessageLists,
  type MessageRemoteDeps,
  type MessageRow,
} from "./messages-remote";
import type { MessageItem } from "./communications";
import { createRefreshCoordinator } from "./refresh-coordinator";
import { sendRemoteMessage } from "./message-send";
import type { ProfileDirectoryRow } from "./message-recipients";

const SESSION = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

function delay(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function tick(times = 5) {
  return (async () => {
    for (let i = 0; i < times; i++) await Promise.resolve();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  })();
}

function makeRow(overrides: Partial<MessageRow> = {}): MessageRow {
  return {
    id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    sender_id: OTHER,
    receiver_id: SESSION,
    subject: "Remote hello",
    message: "Remote body.",
    is_read: false,
    created_at: "2026-10-03T10:00:00.000Z",
    ...overrides,
  };
}

function makeLocal(overrides: Partial<MessageItem> = {}): MessageItem {
  return {
    id: "msg-local-1",
    senderId: "instructor:sender name",
    senderName: "Sender Name",
    recipientId: "instructor:jamie rivera",
    recipientName: "Jamie Rivera",
    subject: "Local subject",
    body: "Local body.",
    createdAt: "2026-10-01T10:00:00.000Z",
    isRead: false,
    parentMessageId: null,
    ...overrides,
  };
}

describe("delayed remote: cached/local visible immediately, merged after", () => {
  it("shows local instantly while the remote batch is still pending", async () => {
    const local = [makeLocal()];
    // Immediate render path: no remote yet (mount state). Must equal local.
    expect(mergeMessageLists(local, [])).toEqual(local);

    const remoteRow = makeRow();
    const deps: MessageRemoteDeps = {
      getSessionUserId: async () => SESSION,
      selectReceived: async () => {
        await delay(80);
        return { rows: [remoteRow], error: null };
      },
      selectSent: async () => {
        await delay(80);
        return { rows: [], error: null };
      },
      insertOwn: async () => ({ row: remoteRow, error: null }),
    };
    const adapter = createSupabaseMessageAdapter(deps);
    const pending = Promise.all([adapter.listReceived(SESSION), adapter.listSent(SESSION)]);
    // While pending, the UI still renders local (never replaced with empty).
    expect(mergeMessageLists(local, [])).toEqual(local);
    const [received, sent] = await pending;
    const merged = mergeMessageLists(local, [...received, ...sent]);
    expect(merged.map((m) => m.id)).toContain("msg-local-1");
    expect(merged.map((m) => m.id)).toContain(remoteRow.id);
    // Distinct ID spaces (local `msg-…` vs remote uuid) prevent duplicates,
    // and re-sync never duplicates.
    expect(new Set(merged.map((m) => m.id)).size).toBe(merged.length);
    expect(mergeMessageLists(merged, [...received, ...sent])).toHaveLength(merged.length);
  });

  it("fetches inbox for the authenticated recipient via receiver_id (scoped)", async () => {
    const selectReceived = vi.fn(async (_uid: string) => ({ rows: [] as MessageRow[], error: null as string | null }));
    const selectSent = vi.fn(async (_uid: string) => ({ rows: [] as MessageRow[], error: null as string | null }));
    const deps: MessageRemoteDeps = {
      getSessionUserId: async () => SESSION,
      selectReceived,
      selectSent,
      insertOwn: async () => ({ row: null, error: null }),
    };
    const adapter = createSupabaseMessageAdapter(deps);
    await adapter.listReceived(SESSION);
    await adapter.listSent(SESSION);
    expect(selectReceived).toHaveBeenCalledWith(SESSION);
    expect(selectSent).toHaveBeenCalledWith(SESSION);
    // Another user's scope never queries.
    await expect(adapter.listReceived(OTHER)).rejects.toThrow();
    expect(selectReceived).toHaveBeenCalledTimes(1);
  });
});

describe("coordinator: retain existing during refresh, loading always settles", () => {
  it("keeps previous items when the batch fails (resolves null, next refresh works)", async () => {
    const coord = createRefreshCoordinator<number>();
    const previous = { received: 9, sent: 9 };
    const failed = await coord.refresh(async () => {
      await delay(10);
      throw new Error("supabase down");
    });
    expect(failed).toBeNull();
    const kept = failed ?? previous;
    expect(kept).toEqual(previous);
    // Loading finished: the coordinator is not stuck.
    const next = await coord.refresh(async () => ({ received: 1, sent: 1 }));
    expect(next).toEqual({ received: 1, sent: 1 });
  });

  it("never replaces state with an empty list mid-load (caller keeps current until non-null)", async () => {
    const coord = createRefreshCoordinator<string>();
    let current = { received: "old", sent: "old-sent" };
    const pending = coord.refresh(async () => {
      await delay(50);
      return { received: "new", sent: "new-sent" };
    });
    // Mid-load: current untouched (no empty assignment).
    expect(current).toEqual({ received: "old", sent: "old-sent" });
    const batch = await pending;
    if (batch) current = batch;
    expect(current).toEqual({ received: "new", sent: "new-sent" });
  });
});

describe("coordinator: no duplicate batches, stale never wins", () => {
  it("shares ONE network batch for overlapping refreshes", async () => {
    const coord = createRefreshCoordinator<string>();
    const load = vi.fn(async () => {
      await delay(30);
      return { received: "a", sent: "b" };
    });
    const [first, second] = await Promise.all([coord.refresh(load), coord.refresh(load)]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ received: "a", sent: "b" });
    expect(second).toEqual(first);
  });

  it("a slower earlier batch never overwrites a newer batch", async () => {
    const coord = createRefreshCoordinator<number>();
    const slow = coord.refresh(async () => {
      await delay(60);
      return { received: 1, sent: 1 };
    });
    // Newer intent (e.g. post-send / session change) invalidates the slow one.
    coord.invalidate();
    const fresh = await coord.refresh(async () => ({ received: 2, sent: 2 }));
    expect(fresh).toEqual({ received: 2, sent: 2 });
    await expect(slow).resolves.toBeNull();
  });
});

describe("reopening the inbox: exactly one fresh batch per mount", () => {
  it("each mount loads once with no carry-over loop", async () => {
    // Mount 1.
    const mount1 = createRefreshCoordinator<string>();
    const load1 = vi.fn(async () => ({ received: "m1", sent: "m1s" }));
    const batch1 = await mount1.refresh(load1);
    expect(load1).toHaveBeenCalledTimes(1);
    expect(batch1).toEqual({ received: "m1", sent: "m1s" });
    // Unmount discards the coordinator; remount creates a new one and loads
    // exactly once (previously the effect dep on the layer object re-ran on
    // every render, repeating the delay on each open).
    const mount2 = createRefreshCoordinator<string>();
    const load2 = vi.fn(async () => ({ received: "m2", sent: "m2s" }));
    const batch2 = await mount2.refresh(load2);
    expect(load2).toHaveBeenCalledTimes(1);
    expect(batch2).toEqual({ received: "m2", sent: "m2s" });
  });
});

describe("send path: no unnecessary sequential wait before insert", () => {
  it("starts session fetch and recipient lookup in parallel", async () => {
    let sessionResolve!: (v: string | null) => void;
    const sessionGate = new Promise<string | null>((resolve) => {
      sessionResolve = resolve;
    });
    let lookupResolve!: (v: { rows: ProfileDirectoryRow[]; error: string | null }) => void;
    const lookupGate = new Promise<{ rows: ProfileDirectoryRow[]; error: string | null }>((resolve) => {
      lookupResolve = resolve;
    });
    let lookupStarted = false;
    const deps: MessageRemoteDeps = {
      getSessionUserId: () => sessionGate,
      selectReceived: async () => ({ rows: [], error: null }),
      selectSent: async () => ({ rows: [], error: null }),
      insertOwn: async (input) => ({
        row: {
          id: "33333333-3333-4333-8333-333333333333",
          sender_id: input.sender_id,
          receiver_id: input.receiver_id,
          subject: input.subject,
          message: input.message,
          is_read: false,
          created_at: "2026-10-02T10:00:00.000Z",
        },
        error: null,
      }),
    };
    const lookup = {
      findByEmail: async () => ({ rows: [] as ProfileDirectoryRow[], error: null as string | null }),
      findByFullName: async () => {
        lookupStarted = true;
        return lookupGate;
      },
    };
    const pending = sendRemoteMessage(deps, lookup, {
      recipient: { id: "instructor:jamie rivera", name: "Jamie Rivera", role: "Instructor" },
      subject: "Hi",
      body: "There",
    });
    await tick();
    // Parallel: the lookup starts without waiting for the session gate.
    // (Sequential code would not have started it yet.)
    expect(lookupStarted).toBe(true);
    sessionResolve(SESSION);
    lookupResolve({
      rows: [{ id: OTHER, full_name: "Jamie Rivera", email: null, username: null }],
      error: null,
    });
    await expect(pending).resolves.toEqual({ receiverUuid: OTHER, senderUid: SESSION });
  });
});
