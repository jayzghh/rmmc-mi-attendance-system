import { describe, expect, it, vi } from "vitest";
import { MessageScopeError } from "./messages-remote";
import type { MessageRemoteDeps, MessageRow } from "./messages-remote";
import type { DirectoryUser, MessageItem } from "./communications";
import {
  RecipientResolutionError,
  isUuid,
  resolveRecipientUuid,
  type ProfileDirectoryRow,
  type RecipientLookupDeps,
} from "./message-recipients";
import { sendRemoteMessage, sendWithLocalFallback } from "./message-send";

const SENDER_UUID = "11111111-1111-4111-8111-111111111111";
const RECEIVER_UUID = "22222222-2222-4222-8222-222222222222";

function profileRow(overrides: Partial<ProfileDirectoryRow> = {}): ProfileDirectoryRow {
  return {
    id: RECEIVER_UUID,
    full_name: "Jamie Rivera",
    email: "jamie.rivera@rmmc.edu.ph",
    username: "jamie.rivera",
    ...overrides,
  };
}

function lookupMock(rowsByEmail: ProfileDirectoryRow[] = [], rowsByName: ProfileDirectoryRow[] = []) {
  const findByEmail = vi.fn(
    async (): Promise<{ rows: ProfileDirectoryRow[]; error: string | null }> => ({
      rows: rowsByEmail,
      error: null,
    }),
  );
  const findByFullName = vi.fn(
    async (): Promise<{ rows: ProfileDirectoryRow[]; error: string | null }> => ({
      rows: rowsByName,
      error: null,
    }),
  );
  const lookup: RecipientLookupDeps = { findByEmail, findByFullName };
  return { lookup, findByEmail, findByFullName };
}

function messageDepsMock(sessionId: string | null, insertError: string | null = null) {
  const insertOwn = vi.fn(
    async (): Promise<{ row: MessageRow | null; error: string | null }> =>
      insertError
        ? { row: null, error: insertError }
        : {
            row: {
              id: "33333333-3333-4333-8333-333333333333",
              sender_id: sessionId ?? "",
              receiver_id: RECEIVER_UUID,
              subject: "S",
              message: "M",
              is_read: false,
              created_at: "2026-10-02T10:00:00.000Z",
            },
            error: null,
          },
  );
  const deps: MessageRemoteDeps = {
    getSessionUserId: async () => sessionId,
    selectReceived: async () => ({ rows: [], error: null }),
    selectSent: async () => ({ rows: [], error: null }),
    insertOwn,
    updateOwnRead: async () => ({ error: null }),
  };
  return { deps, insertOwn };
}

function localSaveMock() {
  const fn = vi.fn(
    (input: {
      senderId: string;
      senderName: string;
      recipientId: string;
      recipientName: string;
      subject: string;
      body: string;
    }): { ok: boolean; message: string; item?: MessageItem } => ({
      ok: true,
      message: "saved locally",
      item: {
        id: "msg-local-1",
        senderId: input.senderId,
        senderName: input.senderName,
        recipientId: input.recipientId,
        recipientName: input.recipientName,
        subject: input.subject,
        body: input.body,
        createdAt: "2026-10-01T10:00:00.000Z",
        isRead: false,
        parentMessageId: null,
      },
    }),
  );
  return fn;
}

describe("recipient UUID resolution (never fake IDs)", () => {
  it("passes through a UUID recipient with no lookup (reply case)", async () => {
    const { lookup, findByEmail, findByFullName } = lookupMock();
    const recipient: DirectoryUser = { id: RECEIVER_UUID, name: "Someone", role: "Instructor" };
    expect(isUuid(recipient.id)).toBe(true);
    await expect(resolveRecipientUuid(recipient, lookup)).resolves.toBe(RECEIVER_UUID);
    expect(findByEmail).not.toHaveBeenCalled();
    expect(findByFullName).not.toHaveBeenCalled();
  });

  it("resolves an admin email hint to exactly one profile", async () => {
    const { lookup } = lookupMock([profileRow({ email: "admin@rmmc.edu.ph", id: RECEIVER_UUID })], []);
    const recipient: DirectoryUser = { id: "admin:admin@rmmc.edu.ph", name: "Admin", role: "Administrator" };
    await expect(resolveRecipientUuid(recipient, lookup)).resolves.toBe(RECEIVER_UUID);
  });

  it("resolves a faculty name to exactly one profile", async () => {
    const { lookup } = lookupMock([], [profileRow({ full_name: "Jamie Rivera", id: RECEIVER_UUID })]);
    const recipient: DirectoryUser = { id: "instructor:jamie rivera", name: "Jamie Rivera", role: "Instructor" };
    await expect(resolveRecipientUuid(recipient, lookup)).resolves.toBe(RECEIVER_UUID);
  });
});

describe("remote send: successful path uses session UUID + confirmed columns", () => {
  it("inserts with sender_id=session and resolved receiver UUID", async () => {
    const { deps, insertOwn } = messageDepsMock(SENDER_UUID);
    const { lookup } = lookupMock([], [profileRow()]);
    const recipient: DirectoryUser = { id: "instructor:jamie rivera", name: "Jamie Rivera", role: "Instructor" };
    const result = await sendRemoteMessage(deps, lookup, {
      recipient,
      subject: "Hello",
      body: "Body text.",
    });
    expect(result).toEqual({ receiverUuid: RECEIVER_UUID, senderUid: SENDER_UUID });
    expect(insertOwn).toHaveBeenCalledTimes(1);
    const sent = (insertOwn.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(sent).toEqual({
      sender_id: SENDER_UUID,
      receiver_id: RECEIVER_UUID,
      subject: "Hello",
      message: "Body text.",
      is_read: false,
    });
    // Fake directory IDs never reach the database.
    expect(sent.sender_id).not.toContain("instructor:");
    expect(sent.receiver_id).not.toContain("instructor:");
  });

  it("remote-first fallback helper reports mode remote with no local save", async () => {
    const { deps, insertOwn } = messageDepsMock(SENDER_UUID);
    const { lookup } = lookupMock([], [profileRow()]);
    const saveLocal = localSaveMock();
    const result = await sendWithLocalFallback(deps, lookup, saveLocal, {
      recipient: { id: "instructor:jamie rivera", name: "Jamie Rivera", role: "Instructor" },
      subject: "Hi",
      body: "There",
      localSenderId: "instructor:jamie rivera",
      localSenderName: "Jamie Rivera",
    });
    expect(result.mode).toBe("remote");
    expect(insertOwn).toHaveBeenCalledTimes(1);
    expect(saveLocal).not.toHaveBeenCalled();
  });
});

describe("remote send: unresolved recipient stops before insert", () => {
  it("throws when no online account matches and never inserts", async () => {
    const { deps, insertOwn } = messageDepsMock(SENDER_UUID);
    const { lookup } = lookupMock([], []);
    const recipient: DirectoryUser = { id: "instructor:ghost user", name: "Ghost User", role: "Instructor" };
    await expect(sendRemoteMessage(deps, lookup, { recipient, subject: "Hi", body: "There" })).rejects.toThrow(
      RecipientResolutionError,
    );
    expect(insertOwn).not.toHaveBeenCalled();
  });

  it("throws when multiple accounts match and never inserts", async () => {
    const { deps, insertOwn } = messageDepsMock(SENDER_UUID);
    const dup = [profileRow({ id: RECEIVER_UUID }), profileRow({ id: "44444444-4444-4444-8444-444444444444" })];
    const { lookup } = lookupMock([], dup);
    const recipient: DirectoryUser = { id: "instructor:jamie rivera", name: "Jamie Rivera", role: "Instructor" };
    await expect(sendRemoteMessage(deps, lookup, { recipient, subject: "Hi", body: "There" })).rejects.toThrow(
      /Multiple online accounts/,
    );
    expect(insertOwn).not.toHaveBeenCalled();
  });
});

describe("remote send: unauthenticated sender never touches rows", () => {
  it("throws scope error and never inserts (session + lookup run in parallel)", async () => {
    const { deps, insertOwn } = messageDepsMock(null);
    const { lookup } = lookupMock([], [profileRow()]);
    const recipient: DirectoryUser = { id: "instructor:jamie rivera", name: "Jamie Rivera", role: "Instructor" };
    await expect(sendRemoteMessage(deps, lookup, { recipient, subject: "Hi", body: "There" })).rejects.toThrow(
      MessageScopeError,
    );
    // No message rows are ever read, written, or updated without a session.
    // (Session fetch and recipient lookup start together to avoid a
    // sequential delay when authenticated; the profiles lookup is
    // RLS-governed and never yields message rows.)
    expect(insertOwn).not.toHaveBeenCalled();
  });
});

describe("remote send: failure falls back locally exactly once (honest mode)", () => {
  it("saves locally once with remote reason when Supabase insert is denied", async () => {
    const { deps, insertOwn } = messageDepsMock(SENDER_UUID, "row-level security denied");
    const { lookup } = lookupMock([], [profileRow()]);
    const saveLocal = localSaveMock();
    const result = await sendWithLocalFallback(deps, lookup, saveLocal, {
      recipient: { id: "instructor:jamie rivera", name: "Jamie Rivera", role: "Instructor" },
      subject: "Hi",
      body: "There",
      localSenderId: "instructor:sender name",
      localSenderName: "Sender Name",
    });
    expect(insertOwn).toHaveBeenCalledTimes(1);
    expect(saveLocal).toHaveBeenCalledTimes(1);
    expect(result.mode).toBe("local");
    if (result.mode === "local") {
      expect(result.remoteOk).toBe(false);
      expect(result.remoteError).toMatch(/row-level security denied/);
      expect(result.localItem?.subject).toBe("Hi");
    }
  });

  it("does not claim remote success for unresolved recipients (falls back with reason)", async () => {
    const { deps, insertOwn } = messageDepsMock(SENDER_UUID);
    const { lookup } = lookupMock([], []);
    const saveLocal = localSaveMock();
    const result = await sendWithLocalFallback(deps, lookup, saveLocal, {
      recipient: { id: "instructor:ghost user", name: "Ghost User", role: "Instructor" },
      subject: "Hi",
      body: "There",
      localSenderId: "instructor:sender",
      localSenderName: "Sender",
    });
    expect(insertOwn).not.toHaveBeenCalled();
    expect(saveLocal).toHaveBeenCalledTimes(1);
    expect(result.mode).toBe("local");
    if (result.mode === "local") {
      expect(result.remoteError).toMatch(/online account/);
    }
  });

  it("blocks validation failures without remote or local writes", async () => {
    const { deps, insertOwn } = messageDepsMock(SENDER_UUID);
    const { lookup } = lookupMock([], [profileRow()]);
    const saveLocal = localSaveMock();
    const empty = await sendWithLocalFallback(deps, lookup, saveLocal, {
      recipient: { id: "instructor:jamie rivera", name: "Jamie Rivera", role: "Instructor" },
      subject: "   ",
      body: "There",
      localSenderId: "instructor:sender",
      localSenderName: "Sender",
    });
    expect(empty.mode).toBe("blocked");
    expect(insertOwn).not.toHaveBeenCalled();
    expect(saveLocal).not.toHaveBeenCalled();
  });
});
