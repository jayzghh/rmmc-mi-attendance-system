import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PersonLink from "@/components/profile/PersonLink";
import PersonEmailLookup from "@/components/profile/PersonEmailLookup";
import { displayName as personDisplayName, fetchPerson, isPersonId, type Person } from "@/lib/people";
import { toast } from "sonner";
import {
  ArrowLeft,
  FileText,
  Inbox as InboxIcon,
  Mail,
  Pencil, 
  Search,
  Send,
  Trash2,
  X,
} from "@/components/icons";
import {
  deleteDraft,
  deleteMessageForUser,
  draftsUpdatedEvent,
  formatRelativeTime,
  getDirectoryUsers,
  getDrafts,
  getInbox,
  getSent,
  markMessageRead,
  messagesUpdatedEvent,
  resolveUserName,
  saveDraft,
  sendMessage,
  type DirectoryUser,
  type DraftItem,
  type MessageItem,
} from "@/lib/communications";
import { useAuth } from "@/lib/auth";
import { useRemoteInboxLayer } from "@/lib/useInboxRemote";
import { mergeMessageLists } from "@/lib/messages-remote";
import { cn } from "@/lib/utils";
import { ArrowUp, CaretLeft, ChatCircleText, NotePencil, PaperPlaneTilt, Tray, FileText as FileTextIcon, Trash, MagnifyingGlass, X as XIcon } from "@phosphor-icons/react";

const AVATAR_COLORS = ["#4b5bdc", "#ff7a6b", "#9d7cf2", "#4fb2df", "#3fc6a3", "#f58ac7", "#f5a524", "#7d8cf0"];
function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function initials(name: string): string {
  const parts = (name || "?").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
function PhoneAvatar({ name, size = 44 }: { name: string; size?: number }) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.38, background: `linear-gradient(160deg, ${avatarColor(name)}, ${avatarColor(name)}cc)` }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
function useClock(): string {
  const fmt = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M$/i, "");
  const [time, setTime] = useState(fmt);
  useEffect(() => {
    const id = window.setInterval(() => setTime(fmt()), 15000);
    return () => window.clearInterval(id);
  }, []);
  return time;
}
function shortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const diff = (now.getTime() - d.getTime()) / 86400000;
  if (diff < 7) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

type InboxView = "inbox" | "sent" | "drafts" | "compose";

type ComposeState = {
  draftId: string | null;
  recipientId: string;
  recipientName: string;
  subject: string;
  body: string;
  parentMessageId: string | null;
  lockedRecipient: boolean;
};

const emptyCompose: ComposeState = {
  draftId: null,
  recipientId: "",
  recipientName: "",
  subject: "",
  body: "",
  parentMessageId: null,
  lockedRecipient: false,
};

function isReply(compose: ComposeState): boolean {
  return compose.lockedRecipient && compose.parentMessageId !== null;
}

export default function FloatingInbox({
  user,
  initialMessageId = null,
  onClose,
}: {
  user: DirectoryUser;
  initialMessageId?: string | null;
  onClose: () => void;
}) {
  const [view, setView] = useState<InboxView>("inbox");
  const [search, setSearch] = useState("");
  const [inbox, setInbox] = useState<MessageItem[]>(() => {
    try {
      return getInbox(user.id);
    } catch {
      return [];
    }
  });
  const [sent, setSent] = useState<MessageItem[]>(() => {
    try {
      return getSent(user.id);
    } catch {
      return [];
    }
  });
  const [drafts, setDrafts] = useState<DraftItem[]>(() => {
    try {
      return getDrafts(user.id);
    } catch {
      return [];
    }
  });
  const [openedId, setOpenedId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const { user: authUser } = useAuth();
  const sessionUid = authUser?.id ?? null;
  const inboxRemote = useRemoteInboxLayer(sessionUid, resolveUserName);
  // Merged display: local inbox/sent (source of truth + fallback) plus opt-in
  // remote rows for the signed-in session. Local flows below are unchanged.
  const inboxAll = mergeMessageLists(inbox, inboxRemote.receivedItems);
  const sentAll = mergeMessageLists(sent, inboxRemote.sentItems);
  const [compose, setCompose] = useState<ComposeState>(emptyCompose);
  // Recipient chosen by typing their email (photo + name shown to confirm).
  const [pickedPerson, setPickedPerson] = useState<Person | null>(null);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<number | null>(null);

  // Animated close: slide/fade out first, then unmount.
  // The page underneath is never touched — no navigation, no reload.
  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
    try {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
      closeTimer.current = window.setTimeout(() => onClose(), 200);
    } catch {
      onClose();
    }
  }, [closing, onClose]);

  useEffect(
    () => () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  const directory = useMemo(() => {
    try {
      return getDirectoryUsers(user.id);
    } catch {
      return [];
    }
  }, [user.id]);

  const refresh = () => {
    try {
      setInbox(getInbox(user.id));
      setSent(getSent(user.id));
      setDrafts(getDrafts(user.id));
    } catch {
      /* ignore */
    }
  };

  // Lock body scroll while the floating window is open.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // Live refresh (sending from another window/tab updates this window).
  useEffect(() => {
    refresh();
    window.addEventListener(messagesUpdatedEvent, refresh);
    window.addEventListener(draftsUpdatedEvent, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(messagesUpdatedEvent, refresh);
      window.removeEventListener(draftsUpdatedEvent, refresh);
      window.removeEventListener("storage", refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  // Refresh once on mount and when the session changes. Depending on the
  // stable `refresh` callback (not the layer object) prevents a refresh on
  // every render, which previously flooded Supabase and delayed messages.
  useEffect(() => {
    void inboxRemote.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inboxRemote.refresh]);

  // Escape closes the overlay. Page underneath is untouched.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose]);

  // Open a specific message (e.g. from a "New Message" notification).
  const openById = (messageId: string) => {
    try {
      const all = [...getInbox(user.id), ...getSent(user.id)];
      const target = all.find((m) => m.id === messageId) ?? null;
      if (!target) return;
      if (!target.isRead && target.recipientId === user.id) markMessageRead(user.id, target.id);
      setOpenedId(target.id);
      setView("inbox");
      refresh();
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    if (initialMessageId) openById(initialMessageId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMessageId]);

  const unread = inboxAll.filter((m) => !m.isRead).length;
  const opened = openedId ? [...inboxAll, ...sentAll].find((m) => m.id === openedId) ?? null : null;

  const go = (next: InboxView) => {
    setOpenedId(null);
    if (next === "compose") {
      setCompose(emptyCompose);
      setPickedPerson(null);
    }
    setView(next);
  };

  const openMessage = (item: MessageItem) => {
    try {
      if (!item.isRead && item.recipientId === user.id) {
        markMessageRead(user.id, item.id);
        refresh();
      }
      if (
        sessionUid &&
        !item.isRead &&
        item.recipientId === sessionUid &&
        ![...inbox, ...sent].some((m) => m.id === item.id)
      ) {
        void inboxRemote.markReceivedRead(item.id);
      }
    } catch {
      /* ignore */
    }
    setOpenedId(item.id);
  };

  const backToList = () => setOpenedId(null);

  const startReply = (item: MessageItem) => {
    setCompose({
      draftId: null,
      recipientId: item.senderId,
      recipientName: item.senderName,
      subject: item.subject.toLowerCase().startsWith("re:") ? item.subject : `Re: ${item.subject}`,
      body: "",
      parentMessageId: item.id,
      lockedRecipient: true,
    });
    setOpenedId(null);
    setView("compose");
  };

  const resumeDraft = (draft: DraftItem) => {
    setPickedPerson(null);
    if (isPersonId(draft.recipientId)) {
      void fetchPerson(draft.recipientId)
        .then((person) => setPickedPerson(person))
        .catch(() => undefined);
    }
    setCompose({
      draftId: draft.id,
      recipientId: draft.recipientId,
      recipientName: draft.recipientName,
      subject: draft.subject,
      body: draft.body,
      parentMessageId: null,
      lockedRecipient: false,
    });
    setView("compose");
  };

  const resolveRecipient = (): DirectoryUser | null => {
    const fromDirectory = directory.find((u) => u.id === compose.recipientId);
    if (fromDirectory) return fromDirectory;
    if (pickedPerson && pickedPerson.id === compose.recipientId) {
      return {
        id: pickedPerson.id,
        name: personDisplayName(pickedPerson),
        role: pickedPerson.role === "admin" ? "Administrator" : "Instructor",
      };
    }
    if ((compose.lockedRecipient || isPersonId(compose.recipientId)) && compose.recipientId) {
      return { id: compose.recipientId, name: compose.recipientName, role: "Instructor" };
    }
    return null;
  };

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    // Duplicate-send guard: ignore re-clicks/double submits while one send is in flight.
    if (sending) return;
    const recipient = resolveRecipient();
    if (!recipient) {
      toast.error("Type the recipient's email first.");
      return;
    }
    const subject = compose.subject.trim();
    const body = compose.body.trim();
    if (!subject) {
      toast.error("Enter a subject.");
      return;
    }
    if (!body) {
      toast.error("Enter a message.");
      return;
    }
    const clearAfterSend = () => {
      if (compose.draftId) {
        try {
          deleteDraft(user.id, compose.draftId);
        } catch {
          /* ignore */
        }
      }
      setCompose(emptyCompose);
      setPickedPerson(null);
      setView("sent");
      refresh();
    };
    // No session: Supabase insert is impossible (sender must be auth.uid()).
    // Keep the legacy local save with honest messaging (never claim remote).
    if (!sessionUid) {
      const result = sendMessage({
        senderId: user.id,
        senderName: user.name,
        recipientId: recipient.id,
        recipientName: recipient.name,
        subject,
        body,
        parentMessageId: compose.parentMessageId,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      clearAfterSend();
      toast.error("Not signed in – message saved on this device only.");
      return;
    }
    setSending(true);
    try {
      // Remote-first: session UUID as sender, resolved profiles UUID as
      // receiver, confirmed columns only. Refreshes Sent without reload.
      await inboxRemote.sendRemote(recipient, subject, body);
      clearAfterSend();
      toast.success("Message sent");
    } catch (remoteError) {
      const reason =
        remoteError instanceof Error && remoteError.message
          ? remoteError.message
          : "Couldn't reach Supabase.";
      // Exactly-once local fallback: the remote insert never happened, so one
      // local save cannot duplicate a remote row. Messaging stays honest.
      const fallback = sendMessage({
        senderId: user.id,
        senderName: user.name,
        recipientId: recipient.id,
        recipientName: recipient.name,
        subject,
        body,
        parentMessageId: compose.parentMessageId,
      });
      if (!fallback.ok) {
        toast.error(fallback.message);
        return;
      }
      clearAfterSend();
      try {
        await inboxRemote.refresh();
      } catch {
        /* remote refresh is best effort; local fallback already shown */
      }
      toast.error(`${reason} Saved on this device only.`);
    } finally {
      setSending(false);
    }
  };

  const handleSaveDraft = () => {
    if (!compose.recipientId && !compose.subject.trim() && !compose.body.trim()) {
      toast.error("Nothing to save yet.");
      return;
    }
    const recipient = directory.find((u) => u.id === compose.recipientId);
    const result = saveDraft({
      ownerId: user.id,
      ownerName: user.name,
      draftId: compose.draftId,
      recipientId: compose.recipientId,
      recipientName: recipient ? recipient.name : compose.recipientName,
      subject: compose.subject,
      body: compose.body,
    });
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    toast.success("Draft saved");
    if (result.draft) setCompose((current) => ({ ...current, draftId: result.draft!.id }));
    setView("drafts");
    refresh();
  };

  const handleDeleteMessage = async (item: MessageItem) => {
    // Local copy (offline fallback) and the real database row both go.
    let ok = false;
    try {
      ok = deleteMessageForUser(user.id, item.id);
    } catch {
      /* not a local message */
    }
    try {
      await inboxRemote.deleteForMe([item.id]);
      ok = true;
    } catch {
      /* remote delete failed; local result decides below */
    }
    if (ok) {
      toast.success("Message deleted");
      backToList();
      refresh();
    } else {
      toast.error("Message cannot be deleted. Please try again.");
    }
  };

  const handleDeleteDraft = (draft: DraftItem) => {
    try {
      if (deleteDraft(user.id, draft.id)) {
        toast.success("Draft deleted");
        refresh();
      } else {
        toast.error("Draft cannot be deleted.");
      }
    } catch {
      toast.error("Draft cannot be deleted.");
    }
  };

  const query = search.trim().toLowerCase();
  const filterMessages = (items: MessageItem[]) =>
    query
      ? items.filter((m) => `${m.senderName} ${m.recipientName} ${m.subject} ${m.body}`.toLowerCase().includes(query))
      : items;
  const visibleInbox = filterMessages(inboxAll);
  const visibleSent = filterMessages(sentAll);
  const visibleDrafts = query
    ? drafts.filter((d) => `${d.recipientName} ${d.subject} ${d.body}`.toLowerCase().includes(query))
    : drafts;

  const tabs: Array<{ key: InboxView; label: string; icon: any; badge?: number }> = [
    { key: "inbox", label: "Inbox", icon: InboxIcon, badge: unread },
    { key: "sent", label: "Sent", icon: Send },
    { key: "drafts", label: "Drafts", icon: FileText, badge: drafts.length },
    { key: "compose", label: "Compose", icon: Pencil },
  ];

  const clock = useClock();
  const titles: Record<InboxView, string> = { inbox: "Messages", sent: "Sent", drafts: "Drafts", compose: compose.draftId ? "Draft" : isReply(compose) ? "Reply" : "New Message" };
  const phoneTabs: Array<{ key: InboxView; label: string; Icon: typeof Tray; badge?: number }> = [
    { key: "inbox", label: "Inbox", Icon: Tray, badge: unread },
    { key: "sent", label: "Sent", Icon: PaperPlaneTilt },
    { key: "drafts", label: "Drafts", Icon: FileTextIcon, badge: drafts.length },
    { key: "compose", label: "New", Icon: NotePencil },
  ];
  const openedIsMine = opened ? opened.senderId === user.id : false;
  const otherName = opened ? (openedIsMine ? opened.recipientName : opened.senderName) : "";
  const otherId = opened ? (openedIsMine ? opened.recipientId : opened.senderId) : "";

  const row = (key: string, name: string, time: string, subject: string, body: string, unreadDot: boolean, onClick: () => void, trailing?: React.ReactNode) => (
    <div key={key} className="phone-row group relative flex items-center">
      <button onClick={onClick} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-5 pr-3 text-left">
        <span className={cn("absolute left-1.5 h-2.5 w-2.5 rounded-full bg-[#0a84ff] transition", unreadDot ? "opacity-100" : "opacity-0")} />
        <PhoneAvatar name={name} />
        <span className="min-w-0 flex-1 border-b border-[#e9e9ee] pb-2.5 group-last:border-0">
          <span className="flex items-baseline justify-between gap-2">
            <strong className={cn("truncate text-[15px] text-black", unreadDot ? "font-bold" : "font-semibold")}>{name}</strong>
            <span className="shrink-0 text-[12px] text-[#8e8e93]">{time} ›</span>
          </span>
          <span className="block truncate text-[13px] font-medium text-[#3a3a3c]">{subject}</span>
          <span className="line-clamp-1 text-[13px] text-[#8e8e93]">{body}</span>
        </span>
      </button>
      {trailing}
    </div>
  );

  const empty = (text: string) => (
    <div className="flex flex-col items-center px-8 pt-16 text-center">
      <span className="grid h-16 w-16 place-items-center rounded-full bg-[#f2f2f7] text-[#aeaeb2]"><ChatCircleText size={32} weight="duotone" /></span>
      <p className="mt-3 text-[15px] font-semibold text-black">{text}</p>
      <p className="mt-1 text-[13px] text-[#8e8e93]">Messages from colleagues show up here.</p>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Inbox">
      <button
        aria-label="Close inbox"
        onClick={requestClose}
        className={cn(
          "inbox-overlay-backdrop absolute inset-0 bg-[#0b0d18]/50 backdrop-blur-[3px]",
          closing && "inbox-overlay-backdrop-closing",
        )}
      />

      <div className="pointer-events-none absolute inset-0 flex items-stretch justify-end sm:items-center sm:p-6">
        {/* Phone body (bezel only on bigger screens; full screen on real phones) */}
        <section
          className={cn(
            "phone-frame inbox-overlay-panel pointer-events-auto relative flex h-full w-full flex-col sm:mr-4 sm:h-[min(820px,calc(100vh-48px))] sm:w-[392px]",
            closing && "inbox-overlay-panel-closing",
          )}
        >
          <span aria-hidden="true" className="phone-btn phone-btn-silent" />
          <span aria-hidden="true" className="phone-btn phone-btn-vol1" />
          <span aria-hidden="true" className="phone-btn phone-btn-vol2" />
          <span aria-hidden="true" className="phone-btn phone-btn-power" />

          <div className="phone-screen relative flex min-h-0 flex-1 flex-col overflow-hidden bg-white">
            {/* Status bar */}
            <div className="relative flex h-[50px] shrink-0 items-center justify-between px-7 pt-1 text-[15px] font-semibold text-black">
              <span className="tabular-nums">{clock}</span>
              <span aria-hidden="true" className="phone-island absolute left-1/2 top-[11px] h-[30px] w-[108px] -translate-x-1/2 rounded-full bg-black" />
              <span className="flex items-center gap-1.5" aria-hidden="true">
                <svg width="18" height="12" viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1" fill="#000"/><rect x="5" y="5.5" width="3" height="6.5" rx="1" fill="#000"/><rect x="10" y="3" width="3" height="9" rx="1" fill="#000"/><rect x="15" y="0" width="3" height="12" rx="1" fill="#000"/></svg>
                <svg width="16" height="12" viewBox="0 0 16 12"><path d="M8 2.6c2.3 0 4.4.9 6 2.4l1.1-1.2A10.2 10.2 0 0 0 8 1 10.2 10.2 0 0 0 .9 3.8L2 5c1.6-1.5 3.7-2.4 6-2.4Zm0 3.3c1.4 0 2.6.5 3.6 1.4l1.1-1.2A6.8 6.8 0 0 0 8 4.3a6.8 6.8 0 0 0-4.7 1.8l1.1 1.2c1-.9 2.2-1.4 3.6-1.4Zm0 3.3c.5 0 1 .2 1.3.5L8 11 6.7 9.7c.3-.3.8-.5 1.3-.5Z" fill="#000"/></svg>
                <svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.5" fill="none" stroke="#000" opacity=".4"/><rect x="2" y="2" width="17" height="9" rx="2" fill="#000"/><path d="M25 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2Z" fill="#000" opacity=".45"/></svg>
              </span>
            </div>

            {opened ? (
              /* ---------- Conversation view ---------- */
              <div className="flex min-h-0 flex-1 flex-col bg-white">
                <div className="flex shrink-0 items-center justify-between border-b border-[#e9e9ee] bg-[#f9f9fb]/90 px-2 pb-2 backdrop-blur">
                  <button onClick={backToList} className="flex items-center text-[16px] text-[#0a84ff]" aria-label="Back">
                    <CaretLeft size={24} weight="bold" />
                    {unread > 0 && <span className="ml-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#0a84ff] px-1.5 text-[11px] font-semibold text-white">{unread}</span>}
                  </button>
                  <div className="flex flex-col items-center">
                    <PhoneAvatar name={otherName} size={40} />
                    <span className="mt-1 flex items-center text-[11px] text-black">
                      <PersonLink id={otherId}>{otherName}</PersonLink>
                      <span className="ml-0.5 text-[#8e8e93]">›</span>
                    </span>
                  </div>
                  <button onClick={() => handleDeleteMessage(opened)} className="grid h-9 w-9 place-items-center rounded-full text-[#ff3b30] hover:bg-[#ff3b30]/10" aria-label="Delete message">
                    <Trash size={20} />
                  </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
                  <p className="text-center text-[11px] font-medium text-[#8e8e93]">
                    {new Date(opened.createdAt).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} at{" "}
                    {new Date(opened.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  </p>
                  <div className={cn("mt-3 flex", openedIsMine ? "justify-end" : "justify-start")}>
                    <div className={cn("phone-bubble max-w-[80%]", openedIsMine ? "phone-bubble-out" : "phone-bubble-in")}>
                      {opened.subject && <p className={cn("mb-1 text-[13px] font-semibold", openedIsMine ? "text-white/90" : "text-black")}>{opened.subject}</p>}
                      <p className="whitespace-pre-wrap text-[15px] leading-[1.35]">{opened.body}</p>
                    </div>
                  </div>
                  {openedIsMine && <p className="mt-1 pr-1 text-right text-[11px] text-[#8e8e93]">Delivered</p>}
                </div>

                {opened.recipientId === user.id ? (
                  <div className="shrink-0 border-t border-[#e9e9ee] bg-[#f9f9fb] px-3 pb-3 pt-2">
                    <button onClick={() => startReply(opened)} className="flex w-full items-center justify-between rounded-full border border-[#d1d1d6] bg-white py-1.5 pl-4 pr-1.5 text-left text-[15px] text-[#8e8e93]">
                      Reply to {opened.senderName.split(" ")[0]}…
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-[#0a84ff] text-white"><ArrowUp size={18} weight="bold" /></span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              /* ---------- App screens ---------- */
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex shrink-0 items-center justify-between px-4 pt-1">
                  <span className="text-[16px] text-[#0a84ff]">{view === "compose" ? <button onClick={() => go("inbox")}>Cancel</button> : <span className="text-[13px] font-medium text-[#8e8e93]">{unread > 0 ? `${unread} unread` : "All read"}</span>}</span>
                  <button onClick={requestClose} aria-label="Close inbox window" className="grid h-8 w-8 place-items-center rounded-full bg-[#f2f2f7] text-[#3a3a3c] hover:bg-[#e5e5ea]">
                    <XIcon size={16} weight="bold" />
                  </button>
                </div>
                <h2 className="shrink-0 px-4 pt-1 text-[32px] font-bold tracking-tight text-black">{titles[view]}</h2>

                {view !== "compose" && (
                  <label className="mx-4 mt-2 flex shrink-0 items-center gap-2 rounded-[10px] bg-[#eeeef0] px-2.5 text-[#8e8e93]">
                    <MagnifyingGlass size={17} />
                    <input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search"
                      aria-label="Search messages"
                      className="w-full bg-transparent py-2 text-[16px] text-black outline-none placeholder:text-[#8e8e93]"
                    />
                  </label>
                )}

                <div className="mt-2 flex min-h-0 flex-1 flex-col overflow-y-auto">
                  {view === "inbox" && (visibleInbox.length === 0
                    ? empty(query ? "No results" : "No messages yet")
                    : visibleInbox.map((item) => row(item.id, item.senderName, shortTime(item.createdAt), item.subject, item.body, !item.isRead, () => openMessage(item))))}

                  {view === "sent" && (visibleSent.length === 0
                    ? empty(query ? "No results" : "Nothing sent yet")
                    : visibleSent.map((item) => row(item.id, item.recipientName, shortTime(item.createdAt), item.subject, item.body, false, () => openMessage(item))))}

                  {view === "drafts" && (visibleDrafts.length === 0
                    ? empty(query ? "No results" : "No drafts")
                    : visibleDrafts.map((draft) => row(
                        draft.id,
                        draft.recipientName || "No recipient",
                        shortTime(draft.updatedAt),
                        draft.subject || "(No subject)",
                        draft.body || "(Empty draft)",
                        false,
                        () => resumeDraft(draft),
                        <button onClick={() => handleDeleteDraft(draft)} className="mr-3 grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#ff3b30] hover:bg-[#ff3b30]/10" aria-label="Delete draft"><Trash size={18} /></button>,
                      )))}

                  {view === "compose" && (
                    <form onSubmit={handleSend} className="flex min-h-0 flex-1 flex-col">
                      <div className="flex items-start gap-2 border-b border-[#e9e9ee] px-4 py-2.5 text-[15px]">
                        <span className="pt-px text-[#8e8e93]">To:</span>
                        {compose.lockedRecipient ? (
                          <span className="rounded-md bg-[#0a84ff]/10 px-2 py-0.5 text-[#0a84ff]">{compose.recipientName}</span>
                        ) : (
                          <PersonEmailLookup
                            variant="plain"
                            label="Recipient"
                            placeholder="Type a name or Gmail"
                            selfId={sessionUid}
                            value={pickedPerson}
                            onChange={(person) => {
                              setPickedPerson(person);
                              setCompose((current) => ({
                                ...current,
                                recipientId: person ? person.id : "",
                                recipientName: person ? personDisplayName(person) : "",
                              }));
                            }}
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-2 border-b border-[#e9e9ee] px-4 py-2.5 text-[15px]">
                        <span className="text-[#8e8e93]">Subject:</span>
                        <input
                          value={compose.subject}
                          aria-label="Subject"
                          onChange={(event) => setCompose((current) => ({ ...current, subject: event.target.value }))}
                          className="min-w-0 flex-1 bg-transparent text-black outline-none"
                        />
                      </div>
                      <div className="flex-1 bg-[#f9f9fb]" />
                      <div className="flex items-end gap-2 border-t border-[#e9e9ee] bg-[#f9f9fb] px-3 pb-3 pt-2">
                        <button type="button" onClick={handleSaveDraft} aria-label="Save draft" title="Save draft" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#e5e5ea] text-[#3a3a3c]">
                          <FileTextIcon size={18} />
                        </button>
                        <div className="flex min-w-0 flex-1 items-end rounded-[20px] border border-[#d1d1d6] bg-white py-1 pl-3.5 pr-1">
                          <textarea
                            value={compose.body}
                            aria-label="Message"
                            rows={Math.min(6, Math.max(1, compose.body.split("\n").length))}
                            onChange={(event) => setCompose((current) => ({ ...current, body: event.target.value }))}
                            placeholder="Message"
                            className="max-h-36 min-w-0 flex-1 resize-none bg-transparent py-1 text-[15px] text-black outline-none placeholder:text-[#8e8e93]"
                          />
                          <button type="submit" disabled={sending} aria-label="Send" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#0a84ff] text-white transition disabled:opacity-50">
                            <ArrowUp size={18} weight="bold" />
                          </button>
                        </div>
                      </div>
                    </form>
                  )}
                </div>

                {/* Tab bar */}
                <nav className="grid shrink-0 grid-cols-4 border-t border-[#e9e9ee] bg-[#f9f9fb]/95 pt-1.5 backdrop-blur" aria-label="Inbox sections">
                  {phoneTabs.map(({ key, label, Icon, badge }) => {
                    const active = view === key;
                    return (
                      <button key={key} onClick={() => go(key)} className={cn("relative flex flex-col items-center gap-0.5 py-1 text-[10px] font-medium", active ? "text-[#0a84ff]" : "text-[#8e8e93]")}>
                        <Icon size={25} weight={active ? "fill" : "regular"} />
                        {label}
                        {typeof badge === "number" && badge > 0 && (
                          <span className="absolute left-1/2 top-0 ml-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#ff3b30] px-1 text-[11px] font-semibold text-white">{badge > 99 ? "99+" : badge}</span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>
            )}

            {/* Home indicator */}
            <div className="flex h-[22px] shrink-0 items-center justify-center bg-[#f9f9fb]">
              <span className="h-[5px] w-[134px] rounded-full bg-black" />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
