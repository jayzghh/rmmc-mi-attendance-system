// Cross-user notifications via the SECURITY DEFINER RPCs defined in
// database/supabase-notify-rpc-migration.sql. Never throws; no side effects on import.
import { isUuid } from "@/lib/message-recipients";

export type RpcClient = {
  rpc(
    fn: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

export type NotifyRemoteResult = { ok: boolean; error?: string };
export type NotifyRemoteAdminsResult = NotifyRemoteResult & { count: number };

const TITLE_MAX = 200;
const MESSAGE_MAX = 2000;

function errorText(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const m = (error as { message?: unknown }).message;
    if (typeof m === "string" && m) return m;
  }
  return "Notification failed";
}

function clip(value: string | null | undefined, max: number): string {
  return (value ?? "").trim().slice(0, max);
}

export async function notifyRemoteUser(
  client: RpcClient | null | undefined,
  input: { userId: string; title: string; message?: string | null; type?: string | null },
): Promise<NotifyRemoteResult> {
  try {
    if (!client || typeof client.rpc !== "function") return { ok: false, error: "No client" };
    if (!isUuid(input.userId)) return { ok: false, error: "Not a remote user id" };
    const title = clip(input.title, TITLE_MAX);
    if (!title) return { ok: false, error: "Empty title" };
    const { error } = await client.rpc("notify_user", {
      p_user_id: input.userId.trim(),
      p_title: title,
      p_message: clip(input.message, MESSAGE_MAX) || null,
      p_type: input.type ?? null,
    });
    if (error) return { ok: false, error: errorText(error) };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
}

export async function notifyRemoteAdmins(
  client: RpcClient | null | undefined,
  input: { title: string; message?: string | null; type?: string | null },
): Promise<NotifyRemoteAdminsResult> {
  try {
    if (!client || typeof client.rpc !== "function") return { ok: false, error: "No client", count: 0 };
    const title = clip(input.title, TITLE_MAX);
    if (!title) return { ok: false, error: "Empty title", count: 0 };
    const { data, error } = await client.rpc("notify_admins", {
      p_title: title,
      p_message: clip(input.message, MESSAGE_MAX) || null,
      p_type: input.type ?? null,
    });
    if (error) return { ok: false, error: errorText(error), count: 0 };
    return { ok: true, count: typeof data === "number" ? data : 0 };
  } catch (error) {
    return { ok: false, error: errorText(error), count: 0 };
  }
}

/** Runs `fallback` (the old local notifyUser) only when the remote call reports ok:false or rejects. */
export async function deliverOrFallback(
  remote: PromiseLike<{ ok: boolean }>,
  fallback: () => void,
): Promise<void> {
  let delivered = false;
  try {
    delivered = (await remote).ok === true;
  } catch {
    delivered = false;
  }
  if (delivered) return;
  try {
    fallback();
  } catch {
    /* fallback is best-effort */
  }
}
