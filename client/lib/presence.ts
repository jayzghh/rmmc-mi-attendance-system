/**
 * Who is using the app right now.
 *
 * - "Active now" = the person has the app open: Supabase Realtime presence
 *   on one shared channel (keyed by user id). Instant, no database writes.
 * - "Active 5 min ago" = profiles.last_seen_at, refreshed every 2 minutes
 *   while the tab is visible (own row only). Survives closing the tab.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

export const HEARTBEAT_MS = 2 * 60 * 1000;
/** A heartbeat this recent also counts as active now (presence may lag). */
const RECENT_MS = 3 * 60 * 1000;

export type Activity = { text: string; online: boolean };

export function activityLabel(lastSeen: string | null | undefined, online: boolean, now: number = Date.now()): Activity {
  if (online) return { text: "Active now", online: true };
  const seen = lastSeen ? Date.parse(lastSeen) : NaN;
  if (Number.isNaN(seen)) return { text: "Not active yet", online: false };
  const diff = Math.max(0, now - seen);
  if (diff < RECENT_MS) return { text: "Active now", online: true };
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return { text: `Active ${minutes} min ago`, online: false };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { text: `Active ${hours} ${hours === 1 ? "hour" : "hours"} ago`, online: false };
  const days = Math.floor(hours / 24);
  if (days < 7) return { text: `Active ${days} ${days === 1 ? "day" : "days"} ago`, online: false };
  return { text: `Last active ${new Date(seen).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`, online: false };
}

/* ---- online ids store ---- */
let online: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
function setOnline(next: Set<string>) {
  online = next;
  listeners.forEach((l) => l());
}

export function useOnlineIds(): ReadonlySet<string> {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => online,
    () => online,
  );
}

async function beat(userId: string) {
  try {
    await supabase.from("profiles").update({ last_seen_at: new Date().toISOString() }).eq("id", userId);
  } catch {
    /* best effort */
  }
}

/** Join presence + start the heartbeat for the signed-in user. Returns a stop function. */
export function startPresence(userId: string): () => void {
  let channel: RealtimeChannel | null = null;
  try {
    channel = supabase.channel("rmmc-online", { config: { presence: { key: userId } } });
    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel?.presenceState() ?? {};
        setOnline(new Set(Object.keys(state)));
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void channel?.track({ at: new Date().toISOString() });
      });
  } catch {
    channel = null;
  }
  void beat(userId);
  const timer = window.setInterval(() => {
    if (document.visibilityState === "visible") void beat(userId);
  }, HEARTBEAT_MS);
  const onVisible = () => {
    if (document.visibilityState === "visible") void beat(userId);
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
    if (channel) void supabase.removeChannel(channel);
    setOnline(new Set());
  };
}

/** Mount once inside the auth provider. */
export function usePresence(userId: string | null | undefined) {
  useEffect(() => {
    if (!userId) return;
    return startPresence(userId);
  }, [userId]);
}
