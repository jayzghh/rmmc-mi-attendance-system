/**
 * Real Supabase notifications adapter (Stage 2A: implemented, opt-in only).
 *
 * - Uses ONLY the confirmed live public.notifications columns:
 *     id uuid, user_id uuid REFERENCES profiles(id), title text,
 *     message text NULL, type text NULL, is_read boolean, created_at timestamptz.
 * - Never trusts a caller-supplied user ID: every operation resolves the
 *   authenticated session user first and requires requested IDs to match it.
 *   Unauthenticated calls fail safely without touching another user's rows.
 * - UI-only fields (relatedEntityType, relatedEntityId, link, dedupeKey) are
 *   preserved on NotificationItem but are NEVER written to the database.
 * - Nothing here runs on import. Callers must explicitly inject deps and call
 *   the adapter. Existing sync local flows in communications.ts are untouched
 *   and remain the active store until the RLS migration
 *   (database/supabase-notifications-rls-migration.sql) is manually applied
 *   and live-tested. Do not call live deps before that.
 */

import type {
  NotificationItem,
  NotificationRemoteAdapter,
  NotificationType,
  RelatedEntityType,
} from "./communications";

/** Confirmed live columns only. Do not add UI-only or assumed columns. */
export type NotificationRow = {
  id: string;
  user_id: string;
  title: string;
  message: string | null;
  type: string | null;
  is_read: boolean;
  created_at: string;
};

const KNOWN_NOTIFICATION_TYPES: ReadonlySet<string> = new Set([
  "assignment",
  "assignment-code",
  "attendance",
  "report",
  "class",
  "message",
]);

function coerceNotificationType(value: string | null): NotificationType {
  if (value && KNOWN_NOTIFICATION_TYPES.has(value)) {
    return value as NotificationType;
  }
  return "message";
}

/** Thrown when auth is missing or a caller ID does not match the session. */
export class NotificationScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotificationScopeError";
  }
}

/**
 * Central owner check. Returns the session user ID when the caller ID matches.
 * Throws NotificationScopeError for missing session, missing caller ID, or mismatch.
 */
export function assertNotificationOwner(
  requestedUserId: string | null | undefined,
  sessionUserId: string | null | undefined,
): string {
  const session = (sessionUserId || "").trim();
  if (!session) {
    throw new NotificationScopeError("Not authenticated: no active session.");
  }
  const requested = (requestedUserId || "").trim();
  if (!requested) {
    throw new NotificationScopeError("Missing user ID for scoped request.");
  }
  if (requested !== session) {
    throw new NotificationScopeError("User scope mismatch: refusing to access another user's notifications.");
  }
  return session;
}

/** Map a confirmed DB row to the UI item. UI-only fields are always null (not persisted). */
export function mapNotificationRowToItem(row: NotificationRow): NotificationItem {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    type: coerceNotificationType(row.type),
    title: row.title ?? "Notification",
    message: row.message ?? "",
    relatedEntityType: null,
    relatedEntityId: null,
    link: null,
    dedupeKey: null,
    isRead: row.is_read === true,
    createdAt: String(row.created_at),
  };
}

export type NotificationInsert = {
  user_id: string;
  title: string;
  message: string | null;
  type: string | null;
  is_read: boolean;
};

/**
 * Map a UI item to a DB insert using ONLY confirmed columns.
 * Enforces session ownership; UI-only fields are dropped (never persisted).
 */
export function mapNotificationItemToInsert(
  item: NotificationItem,
  sessionUserId: string | null | undefined,
): NotificationInsert {
  const ownerId = assertNotificationOwner(item?.userId, sessionUserId);
  const title = (item.title || "").trim() || "Notification";
  return {
    user_id: ownerId,
    title,
    message: item.message ?? null,
    type: item.type ?? null,
    is_read: item.isRead === true,
  };
}

/** Injectable dependencies so tests never touch the network. */
export type NotificationRemoteDeps = {
  getSessionUserId(): Promise<string | null>;
  selectOwn(authUserId: string): Promise<{ rows: NotificationRow[]; error: string | null }>;
  insertOwn(input: NotificationInsert): Promise<{ row: NotificationRow | null; error: string | null }>;
  /**
   * Optional: mark one owned row read. Absent in older test doubles; the live
   * wiring below implements it (session-scoped UPDATE, no DELETE anywhere).
   */
  updateOwnRead?(notificationId: string, authUserId: string): Promise<{ error: string | null }>;
};

/**
 * Minimal live-client shape for the wiring helper below (confirmed columns
 * only). Query chains are typed as PromiseLike because PostgREST builders are
 * thenable (awaitable) without being full Promises; plain Promises (as used
 * in tests) remain assignable.
 */
export type LiveSupabaseClient = {
  auth: {
    getUser(): Promise<{ data: { user: { id: string } | null }; error: { message?: string } | null }>;
  };
  from(table: "notifications"): {
    select(columns: string): {
      eq(column: string, value: string): {
        order(column: string, options?: { ascending?: boolean }): PromiseLike<{
          data: NotificationRow[] | null;
          error: { message?: string } | null;
        }>;
      };
    };
    insert(values: NotificationInsert): {
      select(columns?: string): {
        single(): PromiseLike<{ data: NotificationRow | null; error: { message?: string } | null }>;
      };
    };
    update(values: Record<string, unknown>): {
      eq(column: string, value: string): {
        eq(column: string, value: string): PromiseLike<{ error: { message?: string } | null }>;
      };
    };
  };
};

/**
 * Wire injectable deps to a real Supabase client. Contains the ONLY live
 * table queries for notifications. Requires the RLS migration applied and an
 * authenticated session. Do not call before manual apply + live test.
 */
export function createLiveSupabaseNotificationDeps(client: LiveSupabaseClient): NotificationRemoteDeps {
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
    async selectOwn(authUserId: string) {
      try {
        const { data, error } = await client
          .from("notifications")
          .select("id,user_id,title,message,type,is_read,created_at")
          .eq("user_id", authUserId)
          .order("created_at", { ascending: false });
        if (error) return { rows: [], error: error.message || "Failed to load notifications." };
        return { rows: Array.isArray(data) ? data : [], error: null };
      } catch {
        return { rows: [], error: "Failed to load notifications." };
      }
    },
    async insertOwn(input: NotificationInsert) {
      try {
        const { data, error } = await client
          .from("notifications")
          .insert(input)
          .select("id,user_id,title,message,type,is_read,created_at")
          .single();
        if (error || !data) return { row: null, error: error?.message || "Failed to save notification." };
        return { row: data, error: null };
      } catch {
        return { row: null, error: "Failed to save notification." };
      }
    },
    async updateOwnRead(notificationId: string, authUserId: string) {
      try {
        const { error } = await client
          .from("notifications")
          .update({ is_read: true })
          .eq("id", notificationId)
          .eq("user_id", authUserId);
        if (error) return { error: error.message || "Failed to update notification." };
        return { error: null };
      } catch {
        return { error: "Failed to update notification." };
      }
    },
  };
}

/**
 * Build the real adapter from injectable deps. Every method re-validates the
 * session and never queries another user's rows.
 */
export function createSupabaseNotificationAdapter(
  deps: NotificationRemoteDeps,
  name = "supabase-notifications",
): NotificationRemoteAdapter {
  return {
    name,
    async list(requestedUserId: string): Promise<NotificationItem[]> {
      const sessionUserId = await deps.getSessionUserId();
      const ownerId = assertNotificationOwner(requestedUserId, sessionUserId);
      const { rows, error } = await deps.selectOwn(ownerId);
      if (error) {
        throw new Error(error);
      }
      return rows.map(mapNotificationRowToItem);
    },
    async save(item: NotificationItem): Promise<void> {
      const sessionUserId = await deps.getSessionUserId();
      const input = mapNotificationItemToInsert(item, sessionUserId);
      const { error } = await deps.insertOwn(input);
      if (error) {
        throw new Error(error);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Opt-in sync integration (Stage 2B).
//
// - These helpers are the ONLY sanctioned bridge between the sync local flow
//   (communications.ts) and the remote adapter above. Nothing here runs
//   automatically: callers pass local read/write functions explicitly
//   (production wiring: getNotifications / notifyUser from communications.ts).
// - Global remote persistence stays DISABLED (see isNotificationRemoteEnabled).
//   No existing localStorage entries are uploaded, migrated, or deleted here.
// - No remote DELETE exists anywhere in this module (the table has no DELETE
//   policy); merges are pure (no storage side effects) and idempotent.
// ---------------------------------------------------------------------------

/** Local reader/writer injected by the caller (production: communications.ts). */
export type LocalNotificationReader = (userId: string) => NotificationItem[];

export type LocalNotifyInput = {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  relatedEntityType?: RelatedEntityType | null;
  relatedEntityId?: string | null;
  link?: string | null;
  dedupeKey?: string | null;
};

export type LocalNotificationWriter = (input: LocalNotifyInput) => NotificationItem | null;

/**
 * Pure union of local + remote lists. Deduplicates by id (re-sync safe) and
 * collapses same-owner/same-dedupeKey repeats to the newest (matching
 * notifyUser dedupe semantics). Never touches storage. Sorted newest-first.
 */
export function mergeNotificationLists(
  localItems: NotificationItem[],
  remoteItems: NotificationItem[],
): NotificationItem[] {
  const byId = new Map<string, NotificationItem>();
  for (const item of [...localItems, ...remoteItems]) {
    if (!item || !item.id || byId.has(item.id)) continue;
    byId.set(item.id, item);
  }
  const dedupeSeen = new Map<string, NotificationItem>();
  const merged: NotificationItem[] = [];
  for (const item of byId.values()) {
    if (item.dedupeKey) {
      const key = `${item.userId}::${item.dedupeKey}`;
      const existing = dedupeSeen.get(key);
      if (!existing) {
        dedupeSeen.set(key, item);
        merged.push(item);
      } else if (item.createdAt > existing.createdAt) {
        const index = merged.indexOf(existing);
        if (index >= 0) merged[index] = item;
        dedupeSeen.set(key, item);
      }
      // Older repeat of the same logical notification is dropped.
    } else {
      merged.push(item);
    }
  }
  return merged.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export type MergedLoadResult = {
  items: NotificationItem[];
  remoteAttempted: boolean;
  remoteOk: boolean;
  remoteError: string | null;
  source: "local-only" | "merged";
};

/**
 * Opt-in dual read: local list always returned; remote merged in only when the
 * session matches the requested user and the query succeeds. Unauthenticated,
 * mismatched, or failed remote calls fall back to local-only (never throws).
 */
export async function loadMergedNotifications(
  deps: NotificationRemoteDeps,
  readLocal: LocalNotificationReader,
  requestedUserId: string,
): Promise<MergedLoadResult> {
  let localItems: NotificationItem[] = [];
  try {
    localItems = readLocal(requestedUserId) ?? [];
  } catch {
    localItems = [];
  }
  const localOnly = (remoteAttempted: boolean, remoteError: string | null): MergedLoadResult => ({
    items: localItems,
    remoteAttempted,
    remoteOk: false,
    remoteError,
    source: "local-only",
  });
  const adapter = createSupabaseNotificationAdapter(deps);
  let remoteItems: NotificationItem[];
  try {
    remoteItems = await adapter.list(requestedUserId);
  } catch (error) {
    if (error instanceof NotificationScopeError) {
      // No session or scope mismatch: no remote attempt was made.
      return localOnly(false, error.message);
    }
    return localOnly(true, error instanceof Error ? error.message : "Failed to load notifications.");
  }
  return {
    items: mergeNotificationLists(localItems, remoteItems),
    remoteAttempted: true,
    remoteOk: true,
    remoteError: null,
    source: "merged",
  };
}

export type NotifyBackupResult = {
  /** The local record (null when deduped/invalid, exactly as notifyUser returns). */
  local: NotificationItem | null;
  remoteAttempted: boolean;
  remoteOk: boolean;
  remoteError: string | null;
};

/**
 * Opt-in dual write: local write always happens first and its result is
 * returned untouched. Remote backup is best-effort afterwards and only when
 * the saved item's owner matches the session. Remote failure never undoes or
 * hides the local record (never throws).
 */
export async function notifyUserWithRemoteBackup(
  deps: NotificationRemoteDeps,
  writeLocal: LocalNotificationWriter,
  input: LocalNotifyInput,
): Promise<NotifyBackupResult> {
  let local: NotificationItem | null = null;
  try {
    local = writeLocal(input);
  } catch {
    local = null;
  }
  if (!local) {
    // Nothing new locally (dedupe/invalid): do not touch remote.
    return { local, remoteAttempted: false, remoteOk: false, remoteError: null };
  }
  const adapter = createSupabaseNotificationAdapter(deps);
  try {
    await adapter.save(local);
    return { local, remoteAttempted: true, remoteOk: true, remoteError: null };
  } catch (error) {
    if (error instanceof NotificationScopeError) {
      return { local, remoteAttempted: false, remoteOk: false, remoteError: error.message };
    }
    return {
      local,
      remoteAttempted: true,
      remoteOk: false,
      remoteError: error instanceof Error ? error.message : "Failed to save notification.",
    };
  }
}

/**
 * Mark one remote notification read, scoped to the session owner.
 * Used by the notification bell for rows that live in Supabase (local rows
 * are handled by communications.ts and never reach here). Throws when
 * unauthenticated, when no id is given, when the update path is unavailable,
 * or when Supabase reports an error. Never deletes: there is no DELETE
 * policy or grant, and none is referenced here.
 */
export async function markRemoteNotificationRead(
  deps: NotificationRemoteDeps,
  notificationId: string,
): Promise<void> {
  const sessionUserId = await deps.getSessionUserId();
  if (!sessionUserId) {
    throw new NotificationScopeError("Not authenticated: no active session.");
  }
  const cleanId = (notificationId || "").trim();
  if (!cleanId) {
    throw new Error("Missing notification id.");
  }
  if (!deps.updateOwnRead) {
    throw new Error("Remote update is not available.");
  }
  const { error } = await deps.updateOwnRead(cleanId, sessionUserId);
  if (error) {
    throw new Error(error);
  }
}
