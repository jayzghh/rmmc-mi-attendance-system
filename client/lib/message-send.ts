/**
 * Remote-first Inbox send orchestration with honest local fallback.
 *
 * - Uses ONLY the authenticated session UUID as `sender_id` (never a fake
 *   `admin:…` / `instructor:…` ID) and ONLY a resolved `public.profiles.id`
 *   UUID as `receiver_id` (see message-recipients.ts). Fake IDs never reach
 *   Supabase.
 * - Inserts with the existing confirmed `public.messages` columns via the
 *   existing adapter (`sender_id`, `receiver_id`, `subject`, `message`).
 *   RLS policies are unchanged and always enforced by Supabase.
 * - Local fallback (`communications.sendMessage`) runs AT MOST ONCE per
 *   invocation and ONLY when the remote attempt fails. Callers must surface
 *   `mode` so the UI never claims Supabase delivery for a local save:
 *     - mode "remote": inserted remotely, no local save (no duplicate).
 *     - mode "local": remote failed, saved locally once with `remoteError`
 *       explaining why (UI must say "saved on this device only").
 *     - mode "blocked": validation failed, nothing saved anywhere.
 * - Duplicate-send guard: one remote attempt + at most one local save per
 *   call. UI-level re-clicks must be blocked with a `sending` flag (see
 *   FloatingInbox) so retries create a new explicit invocation.
 */

import type { DirectoryUser, MessageItem } from "./communications";
import {
  MessageScopeError,
  createSupabaseMessageAdapter,
  type MessageRemoteDeps,
} from "./messages-remote";
import {
  RecipientResolutionError,
  resolveRecipientUuid,
  type RecipientLookupDeps,
} from "./message-recipients";

export type SendRemoteInput = {
  recipient: DirectoryUser;
  subject: string;
  body: string;
  senderName?: string;
};

export type LocalSaveFn = (input: {
  senderId: string;
  senderName: string;
  recipientId: string;
  recipientName: string;
  subject: string;
  body: string;
  parentMessageId?: string | null;
}) => { ok: boolean; message: string; item?: MessageItem };

export type SendWithFallbackResult =
  | { mode: "remote"; remoteOk: true; remoteError: null; localItem: null; receiverUuid: string }
  | { mode: "local"; remoteOk: false; remoteError: string; localItem: MessageItem | null }
  | { mode: "blocked"; remoteOk: false; remoteError: string; localItem: null };

/**
 * Single remote attempt: validate, require session, resolve recipient UUID,
 * insert via the existing adapter. Throws MessageScopeError (auth/self-send),
 * RecipientResolutionError (unresolved), or Error (validation/remote denied).
 * Never writes locally.
 */
export async function sendRemoteMessage(
  messageDeps: MessageRemoteDeps,
  recipientLookup: RecipientLookupDeps,
  input: SendRemoteInput,
): Promise<{ receiverUuid: string; senderUid: string }> {
  const subject = (input.subject || "").trim();
  const body = (input.body || "").trim();
  if (!input.recipient?.id) throw new Error("Select a recipient.");
  if (!subject) throw new Error("Enter a subject.");
  if (!body) throw new Error("Enter a message.");

  // Session fetch and recipient resolution are independent: run them in
  // parallel instead of sequentially so sending does not wait twice.
  const [sessionUid, receiverUuid] = await Promise.all([
    messageDeps.getSessionUserId(),
    resolveRecipientUuid(input.recipient, recipientLookup),
  ]);
  if (!sessionUid) {
    throw new MessageScopeError("Not signed in. Sign in to send messages online.");
  }
  if (receiverUuid === sessionUid) {
    throw new MessageScopeError("You cannot send a message to yourself.");
  }

  const adapter = createSupabaseMessageAdapter(messageDeps);
  await adapter.send({
    id: `pending-${Date.now().toString(36)}`,
    senderId: sessionUid,
    senderName: input.senderName || "",
    recipientId: receiverUuid,
    recipientName: input.recipient.name || "",
    subject,
    body,
    createdAt: new Date().toISOString(),
    isRead: false,
    parentMessageId: null,
  });
  return { receiverUuid, senderUid: sessionUid };
}

/**
 * Remote-first send with exactly-once local fallback. Validation failures
 * return "blocked" without touching remote or local. Remote success returns
 * "remote" without a local save (no duplicate rows). Any remote failure
 * saves locally ONCE and returns "local" with the remote reason preserved
 * so the UI can say "saved on this device only" instead of "sent".
 */
export async function sendWithLocalFallback(
  messageDeps: MessageRemoteDeps,
  recipientLookup: RecipientLookupDeps,
  saveLocal: LocalSaveFn,
  input: SendRemoteInput & { localSenderId: string; localSenderName: string },
): Promise<SendWithFallbackResult> {
  const subject = (input.subject || "").trim();
  const body = (input.body || "").trim();
  if (!input.recipient?.id) return { mode: "blocked", remoteOk: false, remoteError: "Select a recipient.", localItem: null };
  if (!subject) return { mode: "blocked", remoteOk: false, remoteError: "Enter a subject.", localItem: null };
  if (!body) return { mode: "blocked", remoteOk: false, remoteError: "Enter a message.", localItem: null };

  try {
    const { receiverUuid } = await sendRemoteMessage(messageDeps, recipientLookup, {
      recipient: input.recipient,
      subject,
      body,
      senderName: input.senderName,
    });
    return { mode: "remote", remoteOk: true, remoteError: null, localItem: null, receiverUuid };
  } catch (error) {
    const remoteError =
      error instanceof RecipientResolutionError || error instanceof MessageScopeError || error instanceof Error
        ? error.message || "Failed to send message online."
        : "Failed to send message online.";
    // Fallback runs once: preserve the directory (fake) IDs locally exactly
    // as the legacy flow did; the remote insert already never happened.
    let localItem: MessageItem | null = null;
    try {
      const saved = saveLocal({
        senderId: input.localSenderId,
        senderName: input.localSenderName,
        recipientId: input.recipient.id,
        recipientName: input.recipient.name,
        subject,
        body,
        parentMessageId: null,
      });
      localItem = saved.item ?? null;
    } catch {
      localItem = null;
    }
    return { mode: "local", remoteOk: false, remoteError, localItem };
  }
}
