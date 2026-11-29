/**
 * Recipient-side notification sync for incoming remote messages.
 *
 * Why recipient-side: public.notifications RLS allows INSERT only for the
 * owner row (auth.uid() = user_id), so the SENDER cannot insert the
 * recipient's "new message" notification directly. Instead, the recipient's
 * own client derives it when a fresh unread remote message arrives. The
 * insert uses ONLY confirmed public.notifications columns
 * (user_id, title, message, type, is_read) with user_id = session UUID, so
 * both the adapter owner-check and RLS pass. No service role, no secrets.
 *
 * Rules (also enforced by tests):
 * - Sync runs ONLY on confirmed remote received batches, never for
 *   local-only fallback rows (local ids are never UUIDs and are skipped).
 * - Already-read messages are skipped (no bell noise for opened mail).
 * - Idempotent per message id via a persisted notified-set plus an
 *   in-memory pending guard, so concurrent refreshes cannot double-insert.
 * - Best effort: notification failure never throws and never affects the
 *   already-sent message (returns { created: 0 } for that row).
 * - Nothing runs on import.
 */

import type { MessageItem, NotificationItem } from "./communications";
import { isUuid } from "./message-recipients";
import {
  createLiveSupabaseNotificationDeps,
  createSupabaseNotificationAdapter,
  type LiveSupabaseClient,
} from "./notifications-remote";

const NOTIFIED_KEY_PREFIX = "rmmc-msg-notified-";
const MAX_NOTIFIED = 300;

/** In-memory guard so two concurrent refreshes cannot insert the same row. */
const pendingSaves = new Set<string>();

function notifiedKey(uid: string): string {
  return `${NOTIFIED_KEY_PREFIX}${uid}`;
}

/** Persisted ids already notified for a session (cap + prune oldest). */
export function loadNotifiedMessageIds(sessionUid: string | null | undefined): Set<string> {
  try {
    const uid = (sessionUid || "").trim();
    if (!uid || typeof localStorage === "undefined") return new Set();
    const raw = localStorage.getItem(notifiedKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === "string")) : new Set();
  } catch {
    return new Set();
  }
}

export function markMessageNotified(sessionUid: string | null | undefined, messageId: string): void {
  try {
    const uid = (sessionUid || "").trim();
    const id = (messageId || "").trim();
    if (!uid || !id || typeof localStorage === "undefined") return;
    const current = [...loadNotifiedMessageIds(uid)];
    if (!current.includes(id)) current.push(id);
    while (current.length > MAX_NOTIFIED) current.shift();
    localStorage.setItem(notifiedKey(uid), JSON.stringify(current));
  } catch {
    /* best effort only */
  }
}

/** Build the own-notification row for one incoming message (confirmed columns only). */
export function buildMessageNotification(
  recipientUid: string,
  message: { subject?: string | null; senderName?: string | null },
): NotificationItem {
  const rawSender = (message?.senderName || "").trim();
  // Never show a raw account id as a name.
  const sender = isUuid(rawSender) ? "" : rawSender;
  const subject = (message?.subject || "").trim();
  return {
    id: `pending-ntf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    userId: recipientUid,
    type: "message",
    title: sender ? `New mail from ${sender}` : "You have new mail",
    message: subject ? `"${subject.slice(0, 120)}" — open your mail to read it.` : "Open your mail to read it.",
    relatedEntityType: null,
    relatedEntityId: null,
    link: null,
    dedupeKey: null,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
}

export type NotificationSaveFn = (item: NotificationItem) => Promise<void>;

export type MessageNotificationSyncResult = {
  created: number;
  skipped: number;
};

/**
 * Insert one own-notification per new unread remote message. Pure logic with
 * injected save() so tests never touch the network. Never throws.
 */
export async function syncMessageNotifications(
  save: NotificationSaveFn,
  sessionUid: string | null | undefined,
  received: MessageItem[],
): Promise<MessageNotificationSyncResult> {
  const uid = (sessionUid || "").trim();
  if (!uid || !Array.isArray(received) || received.length === 0) {
    return { created: 0, skipped: 0 };
  }
  const notified = loadNotifiedMessageIds(uid);
  let created = 0;
  let skipped = 0;
  for (const item of received) {
    const id = item && typeof item.id === "string" ? item.id.trim() : "";
    // Local fallback rows (fake ids) must never produce remote notifications.
    if (!id || !isUuid(id)) {
      skipped += 1;
      continue;
    }
    if (item.isRead) {
      skipped += 1;
      continue;
    }
    // Defensive: only our own inbox (adapter/RLS enforce this too).
    if (item.recipientId && item.recipientId.trim() !== uid) {
      skipped += 1;
      continue;
    }
    if (notified.has(id) || pendingSaves.has(id)) {
      skipped += 1;
      continue;
    }
    pendingSaves.add(id);
    try {
      await save(buildMessageNotification(uid, { subject: item.subject, senderName: item.senderName }));
      notified.add(id);
      markMessageNotified(uid, id);
      created += 1;
    } catch {
      // Notification failure must not affect the delivered message.
      skipped += 1;
    } finally {
      pendingSaves.delete(id);
    }
  }
  return { created, skipped };
}

/** Wire the sync to a real Supabase client (same contained cast as other layers). */
export function createLiveMessageNotificationSync(client: LiveSupabaseClient) {
  const adapter = createSupabaseNotificationAdapter(createLiveSupabaseNotificationDeps(client));
  return {
    async sync(
      sessionUid: string,
      received: MessageItem[],
    ): Promise<MessageNotificationSyncResult> {
      return syncMessageNotifications(
        async (item) => {
          await adapter.save(item);
        },
        sessionUid,
        received,
      );
    },
  };
}
