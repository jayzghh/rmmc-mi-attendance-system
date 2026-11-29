/**
 * Centralized communications service: Notifications + Inbox (internal messaging).
 *
 * TEMPORARY local layer following the same pattern as class-offerings.ts:
 * UI pages call these functions; later the bodies can be replaced with
 * real API calls without rebuilding pages.
 *
 * - Starts EMPTY. No seeding, no fake notifications/messages/users.
 * - Records are created only by real actions (assignments, attendance, messages).
 * - Users are the app's REAL accounts: the admin profile, the instructor
 *   profile, and the real user directory (Supabase profiles). Nothing is hardcoded beyond those sources.
 */

export type NotificationType =
  | "assignment"
  | "assignment-code"
  | "attendance"
  | "report"
  | "class"
  | "message";

export type RelatedEntityType = "class" | "attendance" | "report" | "message" | "assignment";

export type NotificationItem = {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  relatedEntityType?: RelatedEntityType | null;
  relatedEntityId?: string | null;
  link?: string | null;
  dedupeKey?: string | null;
  isRead: boolean;
  createdAt: string;
};

export type MessageItem = {
  id: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  recipientName: string;
  subject: string;
  body: string;
  createdAt: string;
  isRead: boolean;
  parentMessageId?: string | null;
  senderDeleted?: boolean;
  recipientDeleted?: boolean;
};

export type DraftItem = {
  id: string;
  ownerId: string;
  ownerName: string;
  recipientId: string;
  recipientName: string;
  subject: string;
  body: string;
  updatedAt: string;
};

export type DirectoryUser = {
  id: string;
  name: string;
  role: "Administrator" | "Instructor";
};

/**
 * Real user directory cache, populated from Supabase profiles by the
 * workspace pages after sign-in. Defaults to EMPTY — directory entries are
 * never invented. Local profile fallbacks below only cover the signed-in
 * account itself, never other people.
 */
let realDirectoryCache: DirectoryUser[] = [];

export function setRealDirectoryCache(entries: DirectoryUser[]): void {
  realDirectoryCache = (entries ?? []).filter((e) => e && e.id && e.name);
}

const NOTIFICATIONS_KEY = "rmmc-notifications-v1";
const MESSAGES_KEY = "rmmc-messages-v1";
const DRAFTS_KEY = "rmmc-drafts-v1";
export const notificationsUpdatedEvent = "rmmc-notifications-updated";
export const messagesUpdatedEvent = "rmmc-messages-updated";
export const draftsUpdatedEvent = "rmmc-drafts-updated";

const ADMIN_PROFILE_KEY = "rmmc-admin-profile";
const INSTRUCTOR_PROFILE_KEY = "rmmc-instructor-profile";

/**
 * Overwrite stored display names/emails with the genuine authenticated
 * account whenever it is known. Fake default identities never surface in
 * workspace UI, inbox senders, or notifications. Photos, bios, and other
 * local fields the user edited are preserved. Returns true when anything
 * changed so callers can refresh already-mounted state.
 */
export function syncLocalIdentityFromAuth(
  kind: "admin" | "instructor",
  identity: { name?: string | null; email?: string | null; photo?: string | null }
): boolean {
  try {
    const key = kind === "admin" ? ADMIN_PROFILE_KEY : INSTRUCTOR_PROFILE_KEY;
    const stored = JSON.parse(localStorage.getItem(key) || "null") as Record<string, unknown> | null;
    const next: Record<string, unknown> = { ...(stored || {}) };
    const name = (identity.name || "").trim();
    const email = (identity.email || "").trim();
    const photo = (identity.photo || "").trim();
    let changed = false;
    if (name && next.name !== name) {
      next.name = name;
      changed = true;
    }
    if (email && next.email !== email) {
      next.email = email;
      changed = true;
    }
    // The account photo (Supabase) always wins over an old browser copy.
    if (photo && next.photo !== photo) {
      next.photo = photo;
      changed = true;
    }
    if (changed) localStorage.setItem(key, JSON.stringify(next));
    return changed;
  } catch {
    /* keep in-memory only */
    return false;
  }
}

// ---------- Remote persistence boundary (Stage 2A: adapter ready, disabled) ----------
//
// Stage 2A goal: real Supabase adapter exists WITHOUT changing UI behavior and
// WITHOUT issuing live table queries from this file.
//
// - localStorage remains the active working store (see read/write helpers below).
// - No `supabase.from("notifications")` (or any remote table) is called here.
//   Live queries live ONLY in client/lib/notifications-remote.ts wiring helpers,
//   which are opt-in and never called by the sync flows below.
// - Live schema is confirmed (id, user_id -> profiles(id), title, message NULL,
//   type NULL, is_read, created_at). Secure access is verified live: RLS enabled
//   with owner-only SELECT/INSERT/UPDATE (see
//   database/supabase-notifications-rls-migration.sql plus the DELETE revoke
//   correction). Remote stays opt-in only until integration is live-tested;
//   global enablement pending. See client/lib/notifications-remote.ts helpers.
// - UI-only fields (relatedEntityType, relatedEntityId, link, dedupeKey) are
//   never persisted; see notifications-remote.ts mapping helpers.
//
// Existing callers (`getNotifications`, `notifyUser`, `markNotificationRead`,
// `markAllNotificationsRead`, messaging/draft helpers) keep their exact
// signatures and local-only behavior.

/** Remote adapter contract. Real impl: client/lib/notifications-remote.ts (opt-in only). */
export interface NotificationRemoteAdapter {
  readonly name: string;
  list(userId: string): Promise<NotificationItem[]>;
  save(item: NotificationItem): Promise<void>;
}

export type NotificationPersistenceMode = "local";

export type NotificationPersistenceStatus = {
  /** Always false until opt-in remote integration is live-tested. */
  enabled: boolean;
  /** Active store. Always "local" until enablement. */
  mode: NotificationPersistenceMode;
  /** Human-readable reason for the current state. */
  reason: string;
  /** Whether a future adapter has been registered (still not used). */
  hasAdapter: boolean;
};

const NOTIFICATION_REMOTE_DISABLED_REASON =
  "Remote notification persistence is disabled globally pending live integration test. RLS is verified live (owner-only SELECT/INSERT/UPDATE, no DELETE). localStorage remains the active store; opt-in helpers live in client/lib/notifications-remote.ts.";

let configuredNotificationRemoteAdapter: NotificationRemoteAdapter | null = null;

/**
 * Register a future remote adapter without enabling it. Sync local callers never
 * invoke the adapter; async remote flows must call it explicitly with session
 * scoping (see client/lib/notifications-remote.ts).
 */
export function setNotificationRemoteAdapter(adapter: NotificationRemoteAdapter | null): void {
  configuredNotificationRemoteAdapter = adapter;
}

/** Return the registered future adapter, if any. Null while disabled. */
export function getNotificationRemoteAdapter(): NotificationRemoteAdapter | null {
  return configuredNotificationRemoteAdapter;
}

/**
 * Centralized gate. Always false until opt-in remote integration is
 * live-tested. Sync callers cannot safely dual-read remote (async) without
 * breaking signatures, so they stay local-only.
 */
export function isNotificationRemoteEnabled(): boolean {
  return false;
}

/** Centralized status for UI/debug/later stages. Never claims DB persistence. */
export function getNotificationPersistenceStatus(): NotificationPersistenceStatus {
  return {
    enabled: false,
    mode: "local",
    reason: NOTIFICATION_REMOTE_DISABLED_REASON,
    hasAdapter: configuredNotificationRemoteAdapter !== null,
  };
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function notifyNotificationsUpdated() {
  try {
    window.dispatchEvent(new Event(notificationsUpdatedEvent));
  } catch {
    /* ignore */
  }
}

function notifyMessagesUpdated() {
  try {
    window.dispatchEvent(new Event(messagesUpdatedEvent));
  } catch {
    /* ignore */
  }
}

function notifyDraftsUpdated() {
  try {
    window.dispatchEvent(new Event(draftsUpdatedEvent));
  } catch {
    /* ignore */
  }
}

// ---------- Identity (real accounts only) ----------

export function getAdminUser(): DirectoryUser {
  try {
    const stored = JSON.parse(localStorage.getItem(ADMIN_PROFILE_KEY) || "null") as {
      name?: string;
      email?: string;
    } | null;
    const name = (stored?.name || "").trim() || "RMMC-MI Administrator";
    const email = (stored?.email || "").trim();
    return { id: `admin:${(email || name).toLowerCase()}`, name, role: "Administrator" };
  } catch {
    return { id: "admin:rmmc-mi administrator", name: "RMMC-MI Administrator", role: "Administrator" };
  }
}

export function getCurrentInstructorUser(): DirectoryUser {
  try {
    const stored = JSON.parse(localStorage.getItem(INSTRUCTOR_PROFILE_KEY) || "null") as {
      name?: string;
    } | null;
    const name = (stored?.name || "").trim() || "King Jay Sibag";
    return { id: `instructor:${name.toLowerCase()}`, name, role: "Instructor" };
  } catch {
    return { id: "instructor:king jay sibag", name: "King Jay Sibag", role: "Instructor" };
  }
}

export function instructorUserForName(name: string): DirectoryUser {
  const clean = name.trim();
  return { id: `instructor:${clean.toLowerCase()}`, name: clean, role: "Instructor" };
}

/** Recipient directory built from real accounts: admin profile + faculty roster + current instructor. */
export function getDirectoryUsers(excludeUserId?: string): DirectoryUser[] {
  const users: DirectoryUser[] = [];
  const seen = new Set<string>();
  const push = (user: DirectoryUser) => {
    if (!user.id || seen.has(user.id)) return;
    if (excludeUserId && user.id === excludeUserId) return;
    seen.add(user.id);
    users.push(user);
  };
  push(getAdminUser());
  for (const entry of realDirectoryCache) {
    if (entry && entry.id && entry.name) push(entry);
  }
  push(getCurrentInstructorUser());
  return users;
}

export function resolveUserName(userId: string): string {
  if (!userId) return "Unknown";
  const admin = getAdminUser();
  if (admin.id === userId) return admin.name;
  const current = getCurrentInstructorUser();
  if (current.id === userId) return current.name;
  const match = getDirectoryUsers().find((u) => u.id === userId);
  return match ? match.name : userId;
}

// ---------- Notifications (start empty; real actions only) ----------

function readNotifications(): NotificationItem[] {
  try {
    const raw = localStorage.getItem(NOTIFICATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NotificationItem[]) : [];
  } catch {
    return [];
  }
}

function writeNotifications(items: NotificationItem[]) {
  localStorage.setItem(NOTIFICATIONS_KEY, JSON.stringify(items));
}

export function getNotifications(userId: string): NotificationItem[] {
  if (!userId) return [];
  return readNotifications()
    .filter((n) => n.userId === userId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function getUnreadNotificationCount(userId: string): number {
  if (!userId) return 0;
  return readNotifications().filter((n) => n.userId === userId && !n.isRead).length;
}

// Local-only write. Persists to localStorage and never calls the remote
// adapter (see isNotificationRemoteEnabled()/getNotificationPersistenceStatus()).
// Remote writes use client/lib/notifications-remote.ts explicitly after migration.
export function notifyUser(input: {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  relatedEntityType?: RelatedEntityType | null;
  relatedEntityId?: string | null;
  link?: string | null;
  dedupeKey?: string | null;
}): NotificationItem | null {
  try {
    if (!input.userId) return null;
    const items = readNotifications();
    if (input.dedupeKey && items.some((n) => n.userId === input.userId && n.dedupeKey === input.dedupeKey)) {
      return null;
    }
    const item: NotificationItem = {
      id: uid("ntf"),
      userId: input.userId,
      type: input.type,
      title: input.title.trim() || "Notification",
      message: input.message.trim(),
      relatedEntityType: input.relatedEntityType ?? null,
      relatedEntityId: input.relatedEntityId ?? null,
      link: input.link ?? null,
      dedupeKey: input.dedupeKey ?? null,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    // Keep the newest 100 per device so storage (and the bell) never grows forever.
    writeNotifications([item, ...items].slice(0, 100));
    notifyNotificationsUpdated();
    return item;
  } catch {
    return null;
  }
}

export function markNotificationRead(userId: string, notificationId: string): void {
  try {
    const items = readNotifications();
    const target = items.find((n) => n.id === notificationId && n.userId === userId);
    if (!target || target.isRead) return;
    target.isRead = true;
    writeNotifications(items);
    notifyNotificationsUpdated();
  } catch {
    /* ignore */
  }
}

export function markAllNotificationsRead(userId: string): void {
  try {
    const items = readNotifications();
    let changed = false;
    for (const n of items) {
      if (n.userId === userId && !n.isRead) {
        n.isRead = true;
        changed = true;
      }
    }
    if (!changed) return;
    writeNotifications(items);
    notifyNotificationsUpdated();
  } catch {
    /* ignore */
  }
}

export function formatRelativeTime(iso: string): string {
  try {
    const then = new Date(iso).getTime();
    if (Number.isNaN(then)) return "";
    const diffMs = Date.now() - then;
    const minutes = Math.floor(diffMs / 60000);
    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
    return new Date(iso).toLocaleDateString();
  } catch {
    return "";
  }
}

// ---------- Messages (start empty; real messages only) ----------

/** Extract a `?message=` id from an older stored notification link (fallback only). */
export function getMessageIdFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search || "");
    const id = params.get("message");
    return id && id.trim() ? id : null;
  } catch {
    return null;
  }
}

function readMessages(): MessageItem[] {
  try {
    const raw = localStorage.getItem(MESSAGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MessageItem[]) : [];
  } catch {
    return [];
  }
}

function writeMessages(items: MessageItem[]) {
  localStorage.setItem(MESSAGES_KEY, JSON.stringify(items));
}

export function getInbox(userId: string): MessageItem[] {
  if (!userId) return [];
  return readMessages()
    .filter((m) => m.recipientId === userId && !m.recipientDeleted)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function getSent(userId: string): MessageItem[] {
  if (!userId) return [];
  return readMessages()
    .filter((m) => m.senderId === userId && !m.senderDeleted)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function getUnreadMessageCount(userId: string): number {
  if (!userId) return 0;
  return readMessages().filter((m) => m.recipientId === userId && !m.recipientDeleted && !m.isRead).length;
}

export function sendMessage(input: {
  senderId: string;
  senderName: string;
  recipientId: string;
  recipientName: string;
  subject: string;
  body: string;
  parentMessageId?: string | null;
}): { ok: boolean; message: string; item?: MessageItem } {
  try {
    const subject = input.subject.trim();
    const body = input.body.trim();
    if (!input.senderId || !input.recipientId) return { ok: false, message: "Select a recipient." };
    if (input.senderId === input.recipientId) return { ok: false, message: "You cannot send a message to yourself." };
    if (!subject) return { ok: false, message: "Enter a subject." };
    if (!body) return { ok: false, message: "Enter a message." };
    const item: MessageItem = {
      id: uid("msg"),
      senderId: input.senderId,
      senderName: input.senderName.trim() || resolveUserName(input.senderId),
      recipientId: input.recipientId,
      recipientName: input.recipientName.trim() || resolveUserName(input.recipientId),
      subject,
      body,
      createdAt: new Date().toISOString(),
      isRead: false,
      parentMessageId: input.parentMessageId ?? null,
    };
    const items = readMessages();
    writeMessages([item, ...items].slice(0, 300));
    notifyMessagesUpdated();
    // The Inbox is a floating overlay, not a page: the notification carries
    // no navigating link. Hosts open the overlay directly from
    // relatedEntityType/relatedEntityId so the current page is preserved.
    notifyUser({
      userId: input.recipientId,
      type: "message",
      title: "New Message",
      message: `You received a new message from ${item.senderName}.`,
      relatedEntityType: "message",
      relatedEntityId: item.id,
      link: null,
      dedupeKey: `message:${item.id}`,
    });
    return { ok: true, message: "Message sent.", item };
  } catch {
    return { ok: false, message: "Cannot send message. Please try again." };
  }
}

export function markMessageRead(userId: string, messageId: string): void {
  try {
    const items = readMessages();
    const target = items.find((m) => m.id === messageId);
    if (!target || target.recipientId !== userId || target.isRead) return;
    target.isRead = true;
    writeMessages(items);
    notifyMessagesUpdated();
  } catch {
    /* ignore */
  }
}

export function deleteMessageForUser(userId: string, messageId: string): boolean {
  try {
    const items = readMessages();
    const target = items.find((m) => m.id === messageId);
    if (!target) return false;
    if (target.senderId === userId) target.senderDeleted = true;
    if (target.recipientId === userId) target.recipientDeleted = true;
    if (target.senderId !== userId && target.recipientId !== userId) return false;
    writeMessages(items);
    notifyMessagesUpdated();
    return true;
  } catch {
    return false;
  }
}

// ---------- Drafts (owner-private, start empty, no notifications) ----------

function readDrafts(): DraftItem[] {
  try {
    const raw = localStorage.getItem(DRAFTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DraftItem[]) : [];
  } catch {
    return [];
  }
}

function writeDrafts(items: DraftItem[]) {
  localStorage.setItem(DRAFTS_KEY, JSON.stringify(items));
}

export function getDrafts(ownerId: string): DraftItem[] {
  if (!ownerId) return [];
  return readDrafts()
    .filter((d) => d.ownerId === ownerId)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export function getDraft(ownerId: string, draftId: string): DraftItem | null {
  return readDrafts().find((d) => d.id === draftId && d.ownerId === ownerId) ?? null;
}

export function saveDraft(input: {
  ownerId: string;
  ownerName: string;
  draftId?: string | null;
  recipientId: string;
  recipientName: string;
  subject: string;
  body: string;
}): { ok: boolean; message: string; draft?: DraftItem } {
  try {
    if (!input.ownerId) return { ok: false, message: "Account not found. Please sign in again." };
    const items = readDrafts();
    const now = new Date().toISOString();
    if (input.draftId) {
      const target = items.find((d) => d.id === input.draftId && d.ownerId === input.ownerId);
      if (!target) return { ok: false, message: "Draft no longer exists." };
      target.recipientId = input.recipientId;
      target.recipientName = input.recipientName;
      target.subject = input.subject;
      target.body = input.body;
      target.updatedAt = now;
      writeDrafts(items);
      notifyDraftsUpdated();
      return { ok: true, message: "Draft saved.", draft: target };
    }
    const draft: DraftItem = {
      id: uid("drf"),
      ownerId: input.ownerId,
      ownerName: input.ownerName,
      recipientId: input.recipientId,
      recipientName: input.recipientName,
      subject: input.subject,
      body: input.body,
      updatedAt: now,
    };
    writeDrafts([draft, ...items]);
    notifyDraftsUpdated();
    return { ok: true, message: "Draft saved.", draft };
  } catch {
    return { ok: false, message: "Cannot save draft. Please try again." };
  }
}

export function deleteDraft(ownerId: string, draftId: string): boolean {
  try {
    const items = readDrafts();
    const next = items.filter((d) => !(d.id === draftId && d.ownerId === ownerId));
    if (next.length === items.length) return false;
    writeDrafts(next);
    notifyDraftsUpdated();
    return true;
  } catch {
    return false;
  }
}

/** Delete this user's local notifications (all when `ids` is omitted). */
export function deleteLocalNotifications(userId: string, ids?: string[]): void {
  try {
    const drop = ids ? new Set(ids) : null;
    const items = readNotifications();
    const kept = items.filter((n) => n.userId !== userId || (drop ? !drop.has(n.id) : false));
    if (kept.length === items.length) return;
    writeNotifications(kept);
    notifyNotificationsUpdated();
  } catch {
    /* ignore */
  }
}
