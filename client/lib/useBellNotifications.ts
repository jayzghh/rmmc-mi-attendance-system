/**
 * Shared remote layer for the notification bell (Admin + Instructor topbars).
 *
 * - Owns ONLY remote state. Local notifications stay exactly as they are in
 *   communications.ts (localStorage); callers merge both layers for display
 *   with mergeNotificationLists() and keep every existing local call untouched.
 * - Every remote call is scoped to the authenticated session user
 *   (sessionUid from useAuth). Unauthenticated or failed calls leave remote
 *   state as-is so the local bell keeps working (fallback preserved).
 * - No inserts and no deletes here: the bell only reads and marks read.
 *   Mark-read targets rows already known to be remote (callers check local
 *   membership first), so no local row is ever sent to Supabase by accident.
 * - Nothing runs on import. Callers drive refresh() explicitly (mount,
 *   bell-open, and alongside their existing local refresh).
 */
import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { NotificationItem } from "@/lib/communications";
import {
  createLiveSupabaseNotificationDeps,
  createSupabaseNotificationAdapter,
  markRemoteNotificationRead,
} from "@/lib/notifications-remote";
import type { LiveSupabaseClient } from "@/lib/notifications-remote";

function buildLiveDeps() {
  // The app singleton is created without generated Database types, so its
  // PostgREST builders are untyped (`any`) and trip TS depth checks against
  // the narrow live-client shape. The cast is contained here; runtime behavior
  // is unchanged (builders are awaitable) and queries stay session-scoped.
  return createLiveSupabaseNotificationDeps(supabase as unknown as LiveSupabaseClient);
}

export function useRemoteBellLayer(sessionUid: string | null) {
  const [remoteItems, setRemoteItems] = useState<NotificationItem[]>([]);

  const refresh = useCallback(async () => {
    if (!sessionUid) {
      setRemoteItems([]);
      return;
    }
    try {
      const remote = await createSupabaseNotificationAdapter(buildLiveDeps()).list(sessionUid);
      setRemoteItems(remote);
    } catch {
      // Keep previous remote state; the local bell (fallback) is unaffected.
    }
  }, [sessionUid]);

  const markRead = useCallback(
    async (notificationId: string) => {
      if (!sessionUid) return;
      try {
        await markRemoteNotificationRead(buildLiveDeps(), notificationId);
      } catch {
        // Best effort only; the local bell (fallback) is unaffected.
      }
      await refresh();
    },
    [sessionUid, refresh],
  );

  const markAllRead = useCallback(
    async (notificationIds: string[]) => {
      if (!sessionUid || notificationIds.length === 0) return;
      for (const id of notificationIds) {
        try {
          await markRemoteNotificationRead(buildLiveDeps(), id);
        } catch {
          // Per-row best effort; one failure must not block the rest.
        }
      }
      await refresh();
    },
    [sessionUid, refresh],
  );

  return {
    remoteItems,
    remoteUnread: remoteItems.filter((item) => !item.isRead).length,
    refresh,
    markRead,
    markAllRead,
  };
}
