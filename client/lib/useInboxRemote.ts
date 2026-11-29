/**
 * Shared remote layer for the Inbox overlay (received + sent + mark-read + send).
 *
 * - Owns ONLY remote state. Local inbox/sent/drafts stay exactly as they are
 *   in communications.ts (localStorage); consumers merge both layers for
 *   display with mergeMessageLists(). Drafts stay local-only by design.
 * - Remote rows are ALSO held in a module-level cache
 *   (remote-inbox-cache.ts) keyed by session UUID, so closing and reopening
 *   the Inbox shows already-loaded messages instantly while the background
 *   refresh runs. State is initialized from cache; successful batches update
 *   it; sign-out clears it. Failed/stale batches never replace it.
 * - Every remote call is scoped to the authenticated session user
 *   (sessionUid from useAuth). Unauthenticated or failed calls leave remote
 *   state as-is so the local Inbox keeps working (fallback preserved).
 * - Sends use the session UUID as sender_id and a resolved profiles UUID as
 *   receiver_id (see message-recipients.ts); fake directory IDs never reach
 *   Supabase. No deletes anywhere: the overlay only reads, marks received
 *   messages read, and inserts new messages.
 * - New-message bell rows are derived recipient-side
 *   (message-notifications.ts): after a received batch loads, the client
 *   inserts its OWN notification (user_id = session, RLS-safe). Sender-side
 *   inserts are impossible under the owner-only INSERT policy, so the sender
 *   never attempts one. Failures never affect the delivered message.
 * - Realtime (best effort): one channel per session notifies of INSERTs to
 *   this recipient so the unread indicator updates promptly without polling.
 *   If Realtime is unavailable/disabled, manual refresh (mount/open/send)
 *   remains the source of truth. Subscriptions are removed on user change
 *   and unmount. Concurrent instances share one coordinator per session, so
 *   overlapping refreshes collapse to a single network batch.
 * - Nothing runs on import. Consumers drive refresh() explicitly and call
 *   sendRemote() explicitly from compose.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { DirectoryUser, MessageItem } from "@/lib/communications";
import {
  createLiveMessageDeps,
  createSupabaseMessageAdapter,
} from "@/lib/messages-remote";
import type { LiveMessageClient, MessageNameResolver } from "@/lib/messages-remote";
import { MessageScopeError } from "@/lib/messages-remote";
import {
  createLiveRecipientLookup,
  resolveRecipientUuid,
  type LiveProfileClient,
} from "@/lib/message-recipients";
import { getSharedInboxCoordinator } from "@/lib/refresh-coordinator";
import {
  clearCachedRemoteInbox,
  getCachedRemoteInbox,
  setCachedRemoteInbox,
} from "@/lib/remote-inbox-cache";
import { createLiveMessageNotificationSync } from "@/lib/message-notifications";
import type { LiveSupabaseClient } from "@/lib/notifications-remote";

function buildLiveDeps() {
  // Same contained cast as the bell layer: the app singleton is created
  // without generated Database types, so its untyped builders trip TS depth
  // checks against the narrow live-client shape. Runtime behavior is unchanged
  // (builders are awaitable) and queries stay session-scoped.
  return createLiveMessageDeps(supabase as unknown as LiveMessageClient);
}

function buildLiveRecipientLookup() {
  return createLiveRecipientLookup(supabase as unknown as LiveProfileClient);
}

function buildLiveNotificationSync() {
  return createLiveMessageNotificationSync(supabase as unknown as LiveSupabaseClient);
}

/** Minimal structural shape for a Supabase Realtime channel (test-injectable). */
export type IncomingMessageChannel = {
  on(
    topic: "postgres_changes",
    params: { event: string; schema: string; table: string; filter?: string },
    handler: (payload: unknown) => void,
  ): IncomingMessageChannel;
  subscribe(callback?: (status: string) => void): unknown;
};

export type IncomingMessageRealtimeClient = {
  channel(name: string): IncomingMessageChannel;
  removeChannel(channel: unknown): void | Promise<void>;
};

/**
 * Best-effort Realtime subscription for incoming messages to one recipient.
 * Returns an unsubscribe function (always safe to call). Never throws, never
 * touches message rows directly: the handler just triggers a normal scoped
 * refresh. No-op when the client lacks channels or there is no session.
 */
export function subscribeToIncomingMessages(
  client: IncomingMessageRealtimeClient | null | undefined,
  sessionUid: string | null | undefined,
  onInsert: () => void,
): () => void {
  const uid = (sessionUid || "").trim();
  if (!uid || !client || typeof client.channel !== "function") return () => {};
  let alive = true;
  let channel: IncomingMessageChannel | null = null;
  try {
    channel = client
      .channel(`inbox:${uid}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `receiver_id=eq.${uid}` },
        () => {
          if (alive) onInsert();
        },
      );
    channel.subscribe();
  } catch {
    return () => {};
  }
  return () => {
    alive = false;
    try {
      if (channel && typeof client.removeChannel === "function") {
        void client.removeChannel(channel);
      }
    } catch {
      /* ignore */
    }
  };
}

export function useRemoteInboxLayer(
  sessionUid: string | null,
  resolveName: MessageNameResolver = (id) => id,
) {
  // Initialize from the cross-mount cache so reopening never flashes empty.
  const [receivedItems, setReceivedItems] = useState<MessageItem[]>(() => {
    try {
      return getCachedRemoteInbox(sessionUid)?.received ?? [];
    } catch {
      return [];
    }
  });
  const [sentItems, setSentItems] = useState<MessageItem[]>(() => {
    try {
      return getCachedRemoteInbox(sessionUid)?.sent ?? [];
    } catch {
      return [];
    }
  });
  const prevUid = useRef<string | null>(sessionUid);

  // Session change: hydrate the new session from cache (instant, no flash),
  // forget the old session (privacy). Refresh itself is driven explicitly.
  useEffect(() => {
    if (prevUid.current === sessionUid) return;
    const oldUid = prevUid.current;
    prevUid.current = sessionUid;
    if (oldUid) {
      try {
        getSharedInboxCoordinator<MessageItem[]>(oldUid).invalidate();
      } catch {
        /* ignore */
      }
      clearCachedRemoteInbox(oldUid);
    }
    if (sessionUid) {
      try {
        const cached = getCachedRemoteInbox(sessionUid);
        if (cached) {
          setReceivedItems(cached.received);
          setSentItems(cached.sent);
        }
      } catch {
        /* keep current state */
      }
    } else {
      setReceivedItems([]);
      setSentItems([]);
    }
  }, [sessionUid]);

  const refresh = useCallback(async () => {
    if (!sessionUid) {
      // Signed out: clear remote state so another account never sees it.
      // While signed in, existing items stay visible until replacement
      // arrives (never cleared to empty mid-load).
      setReceivedItems([]);
      setSentItems([]);
      return;
    }
    const batch = await getSharedInboxCoordinator<MessageItem[]>(sessionUid).refresh(async () => {
      const adapter = createSupabaseMessageAdapter(buildLiveDeps(), resolveName);
      const [received, sent] = await Promise.all([
        adapter.listReceived(sessionUid),
        adapter.listSent(sessionUid),
      ]);
      return { received, sent };
    });
    // Null = stale, shared-batch loser, or failed: keep previous items
    // (local fallback stays visible).
    if (!batch) return;
    setReceivedItems(batch.received);
    setSentItems(batch.sent);
    setCachedRemoteInbox(sessionUid, batch.received, batch.sent);
    // Recipient-side bell sync (own notifications only, RLS-safe). Best
    // effort: failures never affect the loaded messages.
    try {
      void buildLiveNotificationSync()
        .sync(sessionUid, batch.received)
        .catch(() => {});
    } catch {
      /* ignore */
    }
  }, [sessionUid, resolveName]);

  // Keep the realtime handler on the latest refresh without resubscribing.
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (!sessionUid) return;
    return subscribeToIncomingMessages(
      supabase as unknown as IncomingMessageRealtimeClient,
      sessionUid,
      () => {
        void refreshRef.current();
      },
    );
  }, [sessionUid]);

  const markReceivedRead = useCallback(
    async (messageId: string) => {
      if (!sessionUid) return;
      try {
        await createSupabaseMessageAdapter(buildLiveDeps()).markReceivedRead(messageId);
      } catch {
        // Best effort only; the local Inbox (fallback) is unaffected.
      }
      // Server state may have changed: drop any pre-update batch so the
      // reload below reads fresh read-status instead of sharing stale data.
      try {
        getSharedInboxCoordinator<MessageItem[]>(sessionUid).invalidate();
      } catch {
        /* ignore */
      }
      await refresh();
    },
    [sessionUid, refresh],
  );

  /**
   * Delete messages for the signed-in user (server side). Removes them from
   * the visible lists right away, then reloads. Throws on failure so the
   * caller can show an error.
   */
  const deleteForMe = useCallback(
    async (messageIds: string[]) => {
      if (!sessionUid || messageIds.length === 0) return;
      await createSupabaseMessageAdapter(buildLiveDeps()).deleteForMe(messageIds);
      const gone = new Set(messageIds);
      setReceivedItems((items) => items.filter((m) => !gone.has(m.id)));
      setSentItems((items) => items.filter((m) => !gone.has(m.id)));
      try {
        getSharedInboxCoordinator<MessageItem[]>(sessionUid).invalidate();
      } catch {
        /* ignore */
      }
      await refresh();
    },
    [sessionUid, refresh],
  );

  /**
   * Single remote insert using the session UUID as sender and a resolved
   * profiles UUID as receiver. Throws MessageScopeError (no session /
   * self-send), RecipientResolutionError (unknown/ambiguous recipient), or
   * Error (validation / Supabase denied). Never writes locally and never
   * creates the recipient's notification (sender-side insert would violate
   * the owner-only INSERT policy; the recipient's own sync does that).
   * Refreshes on success so Sent updates without a reload. Caller owns
   * the local fallback.
   */
  const sendRemote = useCallback(
    async (recipient: DirectoryUser, subject: string, body: string): Promise<void> => {
      if (!sessionUid) {
        throw new MessageScopeError("Not signed in. Sign in to send messages online.");
      }
      const cleanSubject = (subject || "").trim();
      const cleanBody = (body || "").trim();
      if (!recipient?.id) throw new Error("Select a recipient.");
      if (!cleanSubject) throw new Error("Enter a subject.");
      if (!cleanBody) throw new Error("Enter a message.");
      const receiverUuid = await resolveRecipientUuid(recipient, buildLiveRecipientLookup());
      if (receiverUuid === sessionUid) {
        throw new MessageScopeError("You cannot send a message to yourself.");
      }
      await createSupabaseMessageAdapter(buildLiveDeps(), resolveName).send({
        id: `pending-${Date.now().toString(36)}`,
        senderId: sessionUid,
        senderName: "",
        recipientId: receiverUuid,
        recipientName: recipient.name || "",
        subject: cleanSubject,
        body: cleanBody,
        createdAt: new Date().toISOString(),
        isRead: false,
        parentMessageId: null,
      });
      // A new row exists: drop any pre-insert batch and reload fresh so Sent
      // includes it without a page reload (single batch, no duplicates).
      try {
        getSharedInboxCoordinator<MessageItem[]>(sessionUid).invalidate();
      } catch {
        /* ignore */
      }
      await refresh();
    },
    [sessionUid, resolveName, refresh],
  );

  // Stable identity so consumers can depend on `layer.refresh` without
  // re-running effects on every render (prevents open/close refresh storms).
  return useMemo(
    () => ({
      receivedItems,
      sentItems,
      refresh,
      markReceivedRead,
      sendRemote,
      deleteForMe,
    }),
    [receivedItems, sentItems, refresh, markReceivedRead, sendRemote, deleteForMe],
  );
}
