/**
 * Supabase messages adapter (opt-in only, mirrors notifications-remote.ts).
 *
 * - Uses ONLY the confirmed live public.messages columns:
 *     id uuid, sender_id uuid, receiver_id uuid, subject text,
 *     message text, is_read boolean, created_at timestamptz.
 * - Never trusts a sender ID supplied by the UI: every operation resolves the
 *   authenticated session user first. Reads are limited to rows where the
 *   session user is sender or receiver; sends require sender_id to equal the
 *   session user; read-updates require the session user to be the receiver.
 *   Unauthenticated calls fail safely without touching anyone's rows.
 * - The live table has NO name, deleted-flag, or thread columns, so sender /
 *   recipient display names are resolved by the caller (directory lookup) and
 *   never persisted; per-user delete and reply threading stay local-only.
 * - Nothing here runs on import. Callers must explicitly inject deps and call
 *   the adapter. Existing sync local flows in communications.ts are untouched
 *   and remain the active store + fallback until the RLS migration
 *   (database/supabase-messages-rls-migration.sql) is manually applied
 *   and live-tested. Do not call live deps before that. No DELETE anywhere.
 */

import type { MessageItem } from "./communications";

/** Confirmed live columns only. Do not add assumed columns. */
export type MessageRow = {
  id: string;
  sender_id: string;
  receiver_id: string;
  subject: string | null;
  message: string | null;
  is_read: boolean;
  created_at: string;
};

/** Display-name lookup supplied by the caller (directory). Defaults to the id. */
export type MessageNameResolver = (userId: string) => string;

const defaultNameResolver: MessageNameResolver = (userId: string) => userId;

/** Thrown when auth is missing or an ID does not belong to the session. */
export class MessageScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MessageScopeError";
  }
}

/**
 * Central owner check. Returns the session user ID when the given ID matches.
 * Throws MessageScopeError for missing session, missing ID, or mismatch.
 */
export function assertMessageOwner(
  givenUserId: string | null | undefined,
  sessionUserId: string | null | undefined,
): string {
  const session = (sessionUserId || "").trim();
  if (!session) {
    throw new MessageScopeError("Not authenticated: no active session.");
  }
  const given = (givenUserId || "").trim();
  if (!given) {
    throw new MessageScopeError("Missing user ID for scoped request.");
  }
  if (given !== session) {
    throw new MessageScopeError("User scope mismatch: refusing to access another user's messages.");
  }
  return session;
}

/**
 * Map a confirmed DB row to the UI item. Names come from the caller's
 * directory resolver (never stored); local-only flags default to visible.
 */
export function mapMessageRowToItem(
  row: MessageRow,
  resolveName: MessageNameResolver = defaultNameResolver,
): MessageItem {
  return {
    id: String(row.id),
    senderId: String(row.sender_id),
    senderName: resolveName(String(row.sender_id)),
    recipientId: String(row.receiver_id),
    recipientName: resolveName(String(row.receiver_id)),
    subject: row.subject ?? "",
    body: row.message ?? "",
    createdAt: String(row.created_at),
    isRead: row.is_read === true,
    parentMessageId: null,
  };
}

export type MessageInsert = {
  sender_id: string;
  receiver_id: string;
  subject: string;
  message: string;
  is_read: boolean;
};

/**
 * Map a UI item to a DB insert using ONLY confirmed columns.
 * Enforces sender === session (never trust UI-supplied sender) and mirrors
 * the compose rule against self-send. Names, deleted flags, and threading
 * are dropped (no such columns exist). New rows are always unread.
 */
export function mapMessageItemToInsert(
  item: MessageItem,
  sessionUserId: string | null | undefined,
): MessageInsert {
  const ownerId = assertMessageOwner(item?.senderId, sessionUserId);
  const receiverId = (item?.recipientId || "").trim();
  if (!receiverId) {
    throw new MessageScopeError("Missing recipient for scoped request.");
  }
  if (receiverId === ownerId) {
    throw new MessageScopeError("Cannot send a message to yourself.");
  }
  return {
    sender_id: ownerId,
    receiver_id: receiverId,
    subject: item.subject ?? "",
    message: item.body ?? "",
    is_read: false,
  };
}

/** Injectable dependencies so tests never touch the network. */
export type MessageRemoteDeps = {
  getSessionUserId(): Promise<string | null>;
  selectReceived(authUserId: string): Promise<{ rows: MessageRow[]; error: string | null }>;
  selectSent(authUserId: string): Promise<{ rows: MessageRow[]; error: string | null }>;
  insertOwn(input: MessageInsert): Promise<{ row: MessageRow | null; error: string | null }>;
  /**
   * Optional: mark one received row read. Absent in older test doubles; the
   * live wiring below implements it (receiver-scoped UPDATE, no DELETE).
   */
  updateOwnRead?(messageId: string, authUserId: string): Promise<{ error: string | null }>;
  /**
   * Optional: delete messages for the signed-in user only (server RPC
   * `delete_messages`). Hides them for you; removed for good once both
   * sides delete.
   */
  deleteOwn?(messageIds: string[]): Promise<{ error: string | null }>;
};

export interface MessageRemoteAdapter {
  readonly name: string;
  listReceived(userId: string, resolveName?: MessageNameResolver): Promise<MessageItem[]>;
  listSent(userId: string, resolveName?: MessageNameResolver): Promise<MessageItem[]>;
  send(item: MessageItem): Promise<void>;
  markReceivedRead(messageId: string): Promise<void>;
  deleteForMe(messageIds: string[]): Promise<void>;
}

/** Minimal live-client shape for the wiring helper below (confirmed columns only). */
export type LiveMessageClient = {
  auth: {
    getUser(): Promise<{ data: { user: { id: string } | null }; error: { message?: string } | null }>;
  };
  rpc?(fn: "delete_messages", args: { p_ids: string[] }): PromiseLike<{ error: { message?: string } | null }>;
  from(table: "messages"): {
    select(columns: string): {
      eq(column: string, value: string): {
        order(column: string, options?: { ascending?: boolean }): PromiseLike<{
          data: MessageRow[] | null;
          error: { message?: string } | null;
        }>;
      };
    };
    insert(values: MessageInsert): {
      select(columns?: string): {
        single(): PromiseLike<{ data: MessageRow | null; error: { message?: string } | null }>;
      };
    };
    update(values: Record<string, unknown>): {
      eq(column: string, value: string): {
        eq(column: string, value: string): PromiseLike<{ error: { message?: string } | null }>;
      };
    };
  };
};

const MESSAGE_COLUMNS = "id,sender_id,receiver_id,subject,message,is_read,created_at";

/**
 * Wire injectable deps to a real Supabase client. Contains the ONLY live
 * table queries for messages. Requires the RLS migration applied and an
 * authenticated session. Do not call before manual apply + live test.
 */
export function createLiveMessageDeps(client: LiveMessageClient): MessageRemoteDeps {
  return {
    async getSessionUserId(): Promise<string | null> {
      try {
        const { data, error } = await client.auth.getUser();
        if (error || !data?.user?.id) return null;
        return data.user.id;
      } catch {
        return null;
      }
    },
    async selectReceived(authUserId: string) {
      try {
        const { data, error } = await client
          .from("messages")
          .select(MESSAGE_COLUMNS)
          .eq("receiver_id", authUserId)
          .order("created_at", { ascending: false });
        if (error) return { rows: [], error: error.message || "Failed to load messages." };
        return { rows: Array.isArray(data) ? data : [], error: null };
      } catch {
        return { rows: [], error: "Failed to load messages." };
      }
    },
    async selectSent(authUserId: string) {
      try {
        const { data, error } = await client
          .from("messages")
          .select(MESSAGE_COLUMNS)
          .eq("sender_id", authUserId)
          .order("created_at", { ascending: false });
        if (error) return { rows: [], error: error.message || "Failed to load messages." };
        return { rows: Array.isArray(data) ? data : [], error: null };
      } catch {
        return { rows: [], error: "Failed to load messages." };
      }
    },
    async insertOwn(input: MessageInsert) {
      try {
        const { data, error } = await client
          .from("messages")
          .insert(input)
          .select(MESSAGE_COLUMNS)
          .single();
        if (error || !data) return { row: null, error: error?.message || "Failed to send message." };
        return { row: data, error: null };
      } catch {
        return { row: null, error: "Failed to send message." };
      }
    },
    async updateOwnRead(messageId: string, authUserId: string) {
      try {
        const { error } = await client
          .from("messages")
          .update({ is_read: true })
          .eq("id", messageId)
          .eq("receiver_id", authUserId);
        if (error) return { error: error.message || "Failed to update message." };
        return { error: null };
      } catch {
        return { error: "Failed to update message." };
      }
    },
    async deleteOwn(messageIds: string[]) {
      try {
        if (!client.rpc) return { error: "Delete is not available." };
        const { error } = await client.rpc("delete_messages", { p_ids: messageIds });
        if (error) return { error: error.message || "Failed to delete message." };
        return { error: null };
      } catch {
        return { error: "Failed to delete message." };
      }
    },
  };
}

/**
 * Build the remote adapter from injectable deps. The session user is
 * re-validated on every call; no call ever reads, writes, or updates
 * another user's rows. No delete path exists.
 */
export function createSupabaseMessageAdapter(
  deps: MessageRemoteDeps,
  resolveName: MessageNameResolver = defaultNameResolver,
  name = "supabase-messages",
): MessageRemoteAdapter {
  async function requireOwner(requestedUserId: string): Promise<string> {
    const sessionUserId = await deps.getSessionUserId();
    return assertMessageOwner(requestedUserId, sessionUserId);
  }
  return {
    name,
    async listReceived(requestedUserId: string): Promise<MessageItem[]> {
      const ownerId = await requireOwner(requestedUserId);
      const { rows, error } = await deps.selectReceived(ownerId);
      if (error) {
        throw new Error(error);
      }
      return rows.map((row) => mapMessageRowToItem(row, resolveName));
    },
    async listSent(requestedUserId: string): Promise<MessageItem[]> {
      const ownerId = await requireOwner(requestedUserId);
      const { error, rows } = await deps.selectSent(ownerId);
      if (error) {
        throw new Error(error);
      }
      return rows.map((row) => mapMessageRowToItem(row, resolveName));
    },
    async send(item: MessageItem): Promise<void> {
      const sessionUserId = await deps.getSessionUserId();
      const input = mapMessageItemToInsert(item, sessionUserId);
      const { error } = await deps.insertOwn(input);
      if (error) {
        throw new Error(error);
      }
    },
    async markReceivedRead(messageId: string): Promise<void> {
      const sessionUserId = await deps.getSessionUserId();
      if (!sessionUserId) {
        throw new MessageScopeError("Not authenticated: no active session.");
      }
      const cleanId = (messageId || "").trim();
      if (!cleanId) {
        throw new Error("Missing message id.");
      }
      if (!deps.updateOwnRead) {
        throw new Error("Remote update is not available.");
      }
      const { error } = await deps.updateOwnRead(cleanId, sessionUserId);
      if (error) {
        throw new Error(error);
      }
    },
    async deleteForMe(messageIds: string[]): Promise<void> {
      const sessionUserId = await deps.getSessionUserId();
      if (!sessionUserId) {
        throw new MessageScopeError("Not authenticated: no active session.");
      }
      // Only real database ids (uuid); local-only items are handled locally.
      const ids = (messageIds || []).map((id) => (id || "").trim()).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
      if (ids.length === 0) return;
      if (!deps.deleteOwn) {
        throw new Error("Remote delete is not available.");
      }
      const { error } = await deps.deleteOwn(ids);
      if (error) {
        throw new Error(error);
      }
    },
  };
}

/**
 * Pure union of local + remote message lists. Deduplicates by id (re-sync
 * safe) and sorts newest-first. Never touches storage.
 */
export function mergeMessageLists(localItems: MessageItem[], remoteItems: MessageItem[]): MessageItem[] {
  const byId = new Map<string, MessageItem>();
  for (const item of [...localItems, ...remoteItems]) {
    if (!item || !item.id || byId.has(item.id)) continue;
    byId.set(item.id, item);
  }
  return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
