import { describe, expect, it, vi } from "vitest";
import {
  MessageScopeError,
  assertMessageOwner,
  createLiveMessageDeps,
  createSupabaseMessageAdapter,
  mapMessageItemToInsert,
  mapMessageRowToItem,
  mergeMessageLists,
} from "./messages-remote";
import type { LiveMessageClient, MessageRemoteDeps, MessageRow } from "./messages-remote";
import type { MessageItem } from "./communications";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";

function makeRow(overrides: Partial<MessageRow> = {}): MessageRow {
  return {
    id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    sender_id: OTHER_ID,
    receiver_id: SESSION_ID,
    subject: "Hello",
    message: "Body text.",
    is_read: false,
    created_at: "2026-10-02T10:00:00.000Z",
    ...overrides,
  };
}

function makeItem(overrides: Partial<MessageItem> = {}): MessageItem {
  return {
    id: "msg-local-1",
    senderId: SESSION_ID,
    senderName: "Me",
    recipientId: OTHER_ID,
    recipientName: "Them",
    subject: "Subject",
    body: "Body.",
    createdAt: "2026-10-01T10:00:00.000Z",
    isRead: false,
    parentMessageId: null,
    ...overrides,
  };
}

function depsMock(sessionId: string | null) {
  const selectReceived = vi.fn(
    async (_uid: string): Promise<{ rows: MessageRow[]; error: string | null }> => ({ rows: [], error: null }),
  );
  const selectSent = vi.fn(
    async (_uid: string): Promise<{ rows: MessageRow[]; error: string | null }> => ({ rows: [], error: null }),
  );
  const insertOwn = vi.fn(
    async (): Promise<{ row: MessageRow | null; error: string | null }> => ({ row: makeRow(), error: null }),
  );
  const updateOwnRead = vi.fn(
    async (_id: string, _uid: string): Promise<{ error: string | null }> => ({ error: null }),
  );
  const deps: MessageRemoteDeps = {
    getSessionUserId: async () => sessionId,
    selectReceived,
    selectSent,
    insertOwn,
    updateOwnRead,
  };
  return { deps, selectReceived, selectSent, insertOwn, updateOwnRead };
}

describe("messages-remote mapping (confirmed columns only)", () => {
  it("maps a full row and resolves names via the caller", () => {
    const item = mapMessageRowToItem(makeRow(), (id) => `name-of-${id}`);
    expect(item).toMatchObject({
      senderId: OTHER_ID,
      senderName: `name-of-${OTHER_ID}`,
      recipientId: SESSION_ID,
      recipientName: `name-of-${SESSION_ID}`,
      subject: "Hello",
      body: "Body text.",
      isRead: false,
    });
    expect(item.parentMessageId).toBeNull();
  });

  it("handles null subject/body and read rows safely", () => {
    const item = mapMessageRowToItem(makeRow({ subject: null, message: null, is_read: true }));
    expect(item.subject).toBe("");
    expect(item.body).toBe("");
    expect(item.isRead).toBe(true);
    expect(item.senderName).toBe(OTHER_ID);
  });
});

describe("messages-remote scoping (never trust UI-supplied sender)", () => {
  it("returns the session ID on match", () => {
    expect(assertMessageOwner(SESSION_ID, SESSION_ID)).toBe(SESSION_ID);
  });

  it("fails safely on missing session, missing ID, or mismatch", () => {
    expect(() => assertMessageOwner(SESSION_ID, null)).toThrow(MessageScopeError);
    expect(() => assertMessageOwner("", SESSION_ID)).toThrow(MessageScopeError);
    expect(() => assertMessageOwner(OTHER_ID, SESSION_ID)).toThrow(MessageScopeError);
  });

  it("insert mapping enforces sender === session and drops non-columns", () => {
    const input = mapMessageItemToInsert(makeItem(), SESSION_ID);
    expect(input).toEqual({
      sender_id: SESSION_ID,
      receiver_id: OTHER_ID,
      subject: "Subject",
      message: "Body.",
      is_read: false,
    });
    expect(input).not.toHaveProperty("senderName");
    expect(input).not.toHaveProperty("parentMessageId");
  });

  it("insert mapping refuses foreign senders, missing recipients, and self-send", () => {
    expect(() => mapMessageItemToInsert(makeItem(), null)).toThrow(MessageScopeError);
    expect(() => mapMessageItemToInsert(makeItem({ senderId: OTHER_ID }), SESSION_ID)).toThrow(
      MessageScopeError,
    );
    expect(() => mapMessageItemToInsert(makeItem({ recipientId: "" }), SESSION_ID)).toThrow(
      MessageScopeError,
    );
    expect(() => mapMessageItemToInsert(makeItem({ recipientId: SESSION_ID }), SESSION_ID)).toThrow(
      MessageScopeError,
    );
  });
});

describe("messages-remote adapter (participant-scoped, safe failures)", () => {
  it("lists received/sent only for the session owner", async () => {
    const { deps, selectReceived, selectSent } = depsMock(SESSION_ID);
    const adapter = createSupabaseMessageAdapter(deps, (id) => `n:${id}`);
    const received = await adapter.listReceived(SESSION_ID);
    const sent = await adapter.listSent(SESSION_ID);
    expect(selectReceived).toHaveBeenCalledWith(SESSION_ID);
    expect(selectSent).toHaveBeenCalledWith(SESSION_ID);
    expect(received).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("never queries on mismatch or missing session", async () => {
    const { deps, selectReceived, selectSent, insertOwn, updateOwnRead } = depsMock(SESSION_ID);
    const adapter = createSupabaseMessageAdapter(deps);
    await expect(adapter.listReceived(OTHER_ID)).rejects.toThrow(MessageScopeError);
    await expect(adapter.listSent(OTHER_ID)).rejects.toThrow(MessageScopeError);
    await expect(adapter.send(makeItem({ senderId: OTHER_ID }))).rejects.toThrow(MessageScopeError);
    // markReceivedRead carries no other-user input: with a session it scopes
    // to the session owner, so it proceeds (verified scoped below).
    await adapter.markReceivedRead("row-1");
    expect(updateOwnRead).toHaveBeenCalledWith("row-1", SESSION_ID);
    expect(selectReceived).not.toHaveBeenCalled();
    expect(selectSent).not.toHaveBeenCalled();
    expect(insertOwn).not.toHaveBeenCalled();

    const unauthedDeps = depsMock(null);
    const unauthed = createSupabaseMessageAdapter(unauthedDeps.deps);
    await expect(unauthed.listReceived(SESSION_ID)).rejects.toThrow(MessageScopeError);
    await expect(unauthed.markReceivedRead("row-1")).rejects.toThrow(MessageScopeError);
    expect(unauthedDeps.updateOwnRead).not.toHaveBeenCalled();
  });

  it("sends with confirmed columns only and surfaces errors", async () => {
    const { deps, insertOwn } = depsMock(SESSION_ID);
    const adapter = createSupabaseMessageAdapter(deps);
    await adapter.send(makeItem());
    expect(insertOwn).toHaveBeenCalledTimes(1);
    const sent = (insertOwn.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(sent).toMatchObject({ sender_id: SESSION_ID, receiver_id: OTHER_ID, is_read: false });

    const failing = createSupabaseMessageAdapter({
      ...deps,
      insertOwn: async () => ({ row: null, error: "insert denied" }),
    });
    await expect(failing.send(makeItem())).rejects.toThrow("insert denied");
  });

  it("marks received rows read scoped to the session", async () => {
    const { deps, updateOwnRead } = depsMock(SESSION_ID);
    const adapter = createSupabaseMessageAdapter(deps);
    await adapter.markReceivedRead("row-7");
    expect(updateOwnRead).toHaveBeenCalledWith("row-7", SESSION_ID);

    await expect(adapter.markReceivedRead("  ")).rejects.toThrow("Missing message id.");
    const failing = createSupabaseMessageAdapter({
      ...deps,
      updateOwnRead: async () => ({ error: "policy denied" }),
    });
    await expect(failing.markReceivedRead("row-7")).rejects.toThrow("policy denied");
  });

  it("surfaces list errors without leaking rows", async () => {
    const { deps } = depsMock(SESSION_ID);
    const failing = createSupabaseMessageAdapter({
      ...deps,
      selectReceived: async () => ({ rows: [], error: "row-level security denied" }),
    });
    await expect(failing.listReceived(SESSION_ID)).rejects.toThrow("row-level security denied");
  });
});

describe("live message wiring (owner-scoped queries, confirmed columns)", () => {
  function mockClient(updateError: string | null) {
    const order = vi.fn(async () => ({ data: [] as MessageRow[], error: null }));
    const eqOrder = vi.fn(() => ({ order }));
    const single = vi.fn(async () => ({ data: makeRow(), error: null }));
    const selectInsert = vi.fn(() => ({ single }));
    const insert = vi.fn(() => ({ select: selectInsert }));
    const eqUser = vi.fn(async () => ({ error: updateError ? { message: updateError } : null }));
    const eqId = vi.fn(() => ({ eq: eqUser }));
    const update = vi.fn(() => ({ eq: eqId }));
    const select = vi.fn(() => ({ eq: eqOrder }));
    const from = vi.fn(() => ({ select, insert, update }));
    const client = {
      auth: { getUser: async () => ({ data: { user: { id: SESSION_ID } }, error: null }) },
      from,
    } as unknown as LiveMessageClient;
    return { client, from, update, eqId, eqUser, eqOrder, insert };
  }

  it("scopes received/sent selects and insert/update to the owner", async () => {
    const { client, from, update, eqId, eqUser, eqOrder, insert } = mockClient(null);
    const deps = createLiveMessageDeps(client);
    await deps.selectReceived(SESSION_ID);
    expect(eqOrder).toHaveBeenCalledWith("receiver_id", SESSION_ID);
    await deps.selectSent(SESSION_ID);
    expect(eqOrder).toHaveBeenCalledWith("sender_id", SESSION_ID);
    await deps.insertOwn({
      sender_id: SESSION_ID,
      receiver_id: OTHER_ID,
      subject: "S",
      message: "M",
      is_read: false,
    });
    expect(from).toHaveBeenCalledWith("messages");
    expect(insert).toHaveBeenCalled();
    const updated = await deps.updateOwnRead?.("row-3", SESSION_ID);
    expect(updated).toEqual({ error: null });
    expect(update).toHaveBeenCalledWith({ is_read: true });
    expect(eqId).toHaveBeenCalledWith("id", "row-3");
    expect(eqUser).toHaveBeenCalledWith("receiver_id", SESSION_ID);
  });

  it("returns remote error messages", async () => {
    const { client } = mockClient("row-level security denied");
    const deps = createLiveMessageDeps(client);
    const updated = await deps.updateOwnRead?.("row-3", SESSION_ID);
    expect(updated).toEqual({ error: "row-level security denied" });
  });
});

describe("mergeMessageLists (pure, no storage side effects)", () => {
  it("unions by id, newest first, and never duplicates on re-sync", () => {
    const local = [makeItem({ id: "a", createdAt: "2026-10-01T10:00:00.000Z" })];
    const remote = [makeItem({ id: "b", senderId: OTHER_ID, createdAt: "2026-10-03T10:00:00.000Z" })];
    const once = mergeMessageLists(local, remote);
    expect(once.map((m) => m.id)).toEqual(["b", "a"]);
    expect(mergeMessageLists(once, remote)).toHaveLength(2);
  });
});
