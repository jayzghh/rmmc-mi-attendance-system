/**
 * Module-level remote inbox cache (survives FloatingInbox unmount/remount).
 *
 * Root cause of the reopen flash: useRemoteInboxLayer kept remote rows in
 * hook useState([]), so every Inbox open started from an empty remote list.
 * Remote-only messages (no local mirror on remote success) vanished until
 * the next Supabase batch arrived. Initializing hook state from this cache
 * shows already-loaded messages instantly while the background refresh runs.
 *
 * - Keyed by authenticated session UUID; never keyed by fake local IDs.
 * - Memory-only (no localStorage): cleared explicitly on sign-out and
 *   evicted oldest-first past a small cap. No cross-account leakage through
 *   the UI (consumers only read the current session's entry).
 * - setCachedRemoteInbox broadcasts `remote-inbox-updated` so header badges
 *   update without extra fetches. Nothing runs on import.
 */

import type { MessageItem } from "./communications";

export const remoteInboxUpdatedEvent = "rmmc-remote-inbox-updated";

export type CachedRemoteInbox = {
  received: MessageItem[];
  sent: MessageItem[];
  at: number;
};

const MAX_ENTRIES = 10;

const cache = new Map<string, CachedRemoteInbox>();

function broadcast() {
  try {
    window.dispatchEvent(new Event(remoteInboxUpdatedEvent));
  } catch {
    /* ignore (non-browser/test env) */
  }
}

function prune() {
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next();
    if (oldest.done) return;
    cache.delete(oldest.value);
  }
}

/** Last-known-good remote rows for a session, or null when never loaded. */
export function getCachedRemoteInbox(sessionUid: string | null | undefined): CachedRemoteInbox | null {
  const uid = (sessionUid || "").trim();
  if (!uid) return null;
  return cache.get(uid) ?? null;
}

/** Store a successful batch and notify badge listeners. */
export function setCachedRemoteInbox(
  sessionUid: string | null | undefined,
  received: MessageItem[],
  sent: MessageItem[],
): void {
  const uid = (sessionUid || "").trim();
  if (!uid) return;
  cache.set(uid, { received: [...received], sent: [...sent], at: Date.now() });
  prune();
  broadcast();
}

/** Forget a session's rows (sign-out privacy). No broadcast needed. */
export function clearCachedRemoteInbox(sessionUid: string | null | undefined): void {
  const uid = (sessionUid || "").trim();
  if (!uid) return;
  cache.delete(uid);
}

/** Count unread received rows in the cache without any network call. */
export function countCachedRemoteUnread(sessionUid: string | null | undefined): number {
  const entry = getCachedRemoteInbox(sessionUid);
  if (!entry) return 0;
  return entry.received.filter((m) => m && !m.isRead).length;
}

/** Test/maintenance helper: number of cached sessions. */
export function cachedRemoteInboxSize(): number {
  return cache.size;
}
