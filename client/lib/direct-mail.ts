/**
 * Send one message to another account's mailbox (public.messages) as the
 * signed-in user. The recipient's app turns it into a bell notification
 * ("You have new mail … open your mail to read it") when it arrives.
 */
import { supabase } from "@/lib/supabase";
import { isUuid } from "@/lib/message-recipients";

export async function sendMail(input: { to: string; subject: string; body: string }): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!isUuid(input.to)) return { ok: false, error: "This person has no account to send mail to." };
    const { data } = await supabase.auth.getUser();
    const me = data.user?.id;
    if (!me) return { ok: false, error: "Please sign in again." };
    if (me === input.to) return { ok: false, error: "You can't mail yourself." };
    const { error } = await supabase.from("messages").insert({
      sender_id: me,
      receiver_id: input.to,
      subject: input.subject.trim().slice(0, 200),
      message: input.body.trim().slice(0, 4000),
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't send the mail." };
  }
}
