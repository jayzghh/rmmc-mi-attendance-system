import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { X } from "@phosphor-icons/react";
import { supabase } from "@/lib/supabase";
import {
  deleteLocalNotifications,
  formatRelativeTime,
  getMessageIdFromSearch,
  getNotifications,
  getUnreadMessageCount,
  markAllNotificationsRead,
  markNotificationRead,
  messagesUpdatedEvent,
  notificationsUpdatedEvent,
  resolveUserName,
  type NotificationItem,
} from "@/lib/communications";
import { useRemoteBellLayer } from "@/lib/useBellNotifications";
import { useRemoteInboxLayer } from "@/lib/useInboxRemote";
import { mergeNotificationLists } from "@/lib/notifications-remote";
import { GlyphBell, GlyphLetter } from "@/components/glyphs";

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

const KIND: Record<string, { label: string; color: string }> = {
  message: { label: "Mail", color: "#3f51c5" },
  attendance: { label: "Attendance", color: "#1f7a45" },
  assignment: { label: "Class", color: "#9a6700" },
  "assignment-code": { label: "Class code", color: "#9a6700" },
  class: { label: "Class", color: "#9a6700" },
  admin_request: { label: "Department", color: "#7a4a9e" },
};

/**
 * The two round tiles in the top bar: notifications (bell) and mail.
 * - Opening the bell marks everything as seen, like Facebook: the badge
 *   clears, and the items that were new stay highlighted until you close it.
 * - Each notification can be deleted; "Clear all" empties the list.
 * - The mail badge refreshes when the mailbox closes, so it matches what
 *   you actually read.
 */
export default function CommsCenter({
  sessionUid,
  localUserId,
  onInboxOpen,
  inboxOpen,
}: {
  sessionUid: string | null;
  localUserId: string;
  onInboxOpen: (messageId?: string | null) => void;
  inboxOpen: boolean;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [local, setLocal] = useState<NotificationItem[]>(() => getNotifications(localUserId));
  const [localMailUnread, setLocalMailUnread] = useState(() => getUnreadMessageCount(localUserId));
  const bell = useRemoteBellLayer(sessionUid);
  const inbox = useRemoteInboxLayer(sessionUid, resolveUserName);
  const box = useRef<HTMLDivElement>(null);

  const reloadLocal = useCallback(() => {
    setLocal(getNotifications(localUserId));
    setLocalMailUnread(getUnreadMessageCount(localUserId));
  }, [localUserId]);

  const refreshAll = useCallback(() => {
    reloadLocal();
    void bell.refresh();
    void inbox.refresh();
  }, [reloadLocal, bell.refresh, inbox.refresh]);

  useEffect(() => {
    refreshAll();
    const t = window.setInterval(refreshAll, 60_000);
    window.addEventListener(notificationsUpdatedEvent, reloadLocal);
    window.addEventListener(messagesUpdatedEvent, refreshAll);
    window.addEventListener("storage", reloadLocal);
    return () => {
      window.clearInterval(t);
      window.removeEventListener(notificationsUpdatedEvent, reloadLocal);
      window.removeEventListener(messagesUpdatedEvent, refreshAll);
      window.removeEventListener("storage", reloadLocal);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionUid, localUserId]);

  // New mail can create a bell row on this device: reload the bell after a mail batch.
  useEffect(() => {
    if (sessionUid) void bell.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inbox.receivedItems]);

  // Mailbox closed: re-read so the badge matches what was opened.
  const wasOpen = useRef(inboxOpen);
  useEffect(() => {
    if (wasOpen.current && !inboxOpen) refreshAll();
    wasOpen.current = inboxOpen;
  }, [inboxOpen, refreshAll]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const items = mergeNotificationLists(local, bell.remoteItems);
  const unread = items.filter((n) => !n.isRead).length;
  const mailUnread = localMailUnread + inbox.receivedItems.filter((m) => !m.isRead).length;

  const openBell = () => {
    if (open) return setOpen(false);
    setFresh(new Set(items.filter((n) => !n.isRead).map((n) => n.id)));
    setOpen(true);
    // Seen = read (badge clears right away).
    markAllNotificationsRead(localUserId);
    const localIds = new Set(local.map((n) => n.id));
    void bell.markAllRead(bell.remoteItems.filter((n) => !n.isRead && !localIds.has(n.id)).map((n) => n.id));
    reloadLocal();
  };

  const remove = async (ids: string[]) => {
    const localIds = new Set(local.map((n) => n.id));
    const remoteIds = ids.filter((id) => !localIds.has(id) && isUuid(id));
    deleteLocalNotifications(localUserId, ids.filter((id) => localIds.has(id)));
    if (sessionUid && remoteIds.length) {
      await supabase.from("notifications").delete().in("id", remoteIds).eq("user_id", sessionUid);
    }
    reloadLocal();
    await bell.refresh();
  };

  const go = (item: NotificationItem) => {
    if (!item.isRead) markNotificationRead(localUserId, item.id);
    setOpen(false);
    const linkId = item.link && item.link.includes("message=") ? getMessageIdFromSearch(item.link.slice(item.link.indexOf("?"))) : null;
    const messageId = (item.relatedEntityType === "message" && item.relatedEntityId) || linkId;
    if (item.type === "message" || item.relatedEntityType === "message" || messageId) return onInboxOpen(messageId || null);
    if (item.link) navigate(item.link);
  };

  const tile = (active: boolean) =>
    `relative grid h-11 w-12 place-items-center rounded-[16px] transition duration-200 ${active ? "bg-white/[.14]" : "hover:bg-white/[.08]"}`;
  const badge = "absolute -right-1 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#f2b632] px-1.5 text-[10px] font-extrabold text-[#1b1f3b] ring-[3px] ring-[#1b1f3b] tabular-nums";

  return (
    <div ref={box} className="relative flex items-center gap-0.5 rounded-[20px] bg-[#1b1f3b] p-1 shadow-[0_10px_24px_-14px_rgba(27,31,59,.9)]">
      <button onClick={openBell} className={tile(unread > 0 || open)} aria-label={`Notifications${unread ? `, ${unread} new` : ""}`} aria-expanded={open}>
        <GlyphBell size={26} color="#ffffff" tint={unread > 0 || open ? "#f2b632" : "#ffffff33"} />
        {unread > 0 && <span className={badge}>{unread > 99 ? "99+" : unread}</span>}
      </button>
      <span className="h-6 w-px bg-white/15" aria-hidden />
      <button onClick={() => { setOpen(false); onInboxOpen(); }} className={tile(mailUnread > 0)} aria-label={`Mail${mailUnread ? `, ${mailUnread} unread` : ""}`}>
        <GlyphLetter size={26} color="#ffffff" tint={mailUnread > 0 ? "#8ea2ff" : "#ffffff33"} />
        {mailUnread > 0 && <span className={badge}>{mailUnread > 99 ? "99+" : mailUnread}</span>}
      </button>

      {open && (
        <div className="absolute right-0 top-14 z-50 w-[360px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-[#ebe7e1] bg-white shadow-[0_24px_60px_-20px_rgba(27,31,59,.45)]">
          <div className="flex items-center justify-between px-4 pb-2 pt-4">
            <h3 className="font-display text-lg font-extrabold text-[#1b1f3b]">Notifications</h3>
            {items.length > 0 && (
              <button onClick={() => void remove(items.map((n) => n.id))} className="rounded-lg px-2 py-1 text-xs font-bold text-[#9a4532] hover:bg-[#fbf1ee]">
                Clear all
              </button>
            )}
          </div>
          <div className="max-h-[420px] overflow-y-auto px-2 pb-2">
            {items.length === 0 && (
              <div className="px-4 py-10 text-center">
                <GlyphBell size={40} color="#c9c4ba" />
                <p className="mt-2 text-sm font-semibold text-[#57534e]">You're all caught up</p>
                <p className="text-xs text-[#8c877f]">New mail, class and attendance updates show up here.</p>
              </div>
            )}
            {items.map((item) => {
              const kind = KIND[item.type] ?? { label: "Update", color: "#6b675f" };
              const isNew = fresh.has(item.id);
              return (
                <div key={item.id} className={`group relative flex gap-3 rounded-xl px-3 py-2.5 transition hover:bg-[#f7f5f1] ${isNew ? "bg-[#f1f3fe]" : ""}`}>
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: isNew ? kind.color : "transparent", border: `2px solid ${kind.color}` }} />
                  <button onClick={() => go(item)} className="min-w-0 flex-1 text-left">
                    <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: kind.color }}>{kind.label}</span>
                    <strong className="block text-[13px] leading-snug text-[#1b1f3b]">{item.title}</strong>
                    {item.message && <span className="mt-0.5 block text-xs leading-5 text-[#6b675f]">{item.message}</span>}
                    <span className="mt-0.5 block text-[11px] text-[#a19c94]">{formatRelativeTime(item.createdAt)}</span>
                  </button>
                  <button onClick={() => void remove([item.id])} className="h-7 w-7 shrink-0 rounded-full text-[#a19c94] opacity-0 transition hover:bg-white hover:text-[#9a4532] group-hover:opacity-100 focus:opacity-100" aria-label="Delete notification">
                    <X size={14} className="mx-auto" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
